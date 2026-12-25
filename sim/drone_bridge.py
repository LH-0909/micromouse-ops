"""Loopback-only telemetry and optional mission bridge for PX4/ArduPilot."""
from __future__ import annotations

import argparse
from contextlib import closing
import json
import math
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

if __package__:
    from . import flight_link
else:  # python sim/drone_bridge.py
    import flight_link

STALE_AFTER_S = 3.0
HTTP_HOST = "127.0.0.1"
HTTP_PORT = 8766
LOOPBACK = r"(?:localhost|127\.0\.0\.1)"
# Values from the MAVLink minimal dialect. Keep demo/preview free of dependencies.
FIRMWARE = {
    3: ("MAV_AUTOPILOT_ARDUPILOTMEGA", "ArduPilot"),
    12: ("MAV_AUTOPILOT_PX4", "PX4"),
}
MAV_TYPE_GCS = 6


def local_connection(value: str) -> str:
    """Restrict network endpoints to loopback. Serial needs its own explicit option."""
    match = re.fullmatch(rf"(?:(udpin|udp|tcp|tcpin):)?{LOOPBACK}:([0-9]{{1,5}})", value)
    if not match or not 1 <= int(match[2]) <= 65535:
        raise argparse.ArgumentTypeError("use a local SITL endpoint, e.g. udpin:127.0.0.1:14550")
    return f"{match[1] or 'udpin'}:{HTTP_HOST}:{match[2]}"


def serial_device(value: str) -> str:
    if not re.fullmatch(r"(?i:COM[1-9]\d{0,3})|/dev/(?:tty(?:USB|ACM)\d+|cu\.[\w.-]+)", value):
        raise argparse.ArgumentTypeError("expected COM5, /dev/ttyUSB0, /dev/ttyACM0 or /dev/cu.*")
    return value


def ned_to_world(north: float, east: float, down: float) -> list[float]:
    """Convert NED metres into the app's ENU-like x=east,y=up,z=south frame."""
    return [float(east), float(-down), float(-north)]


def finite_triplet(value: Any, label: str) -> list[float]:
    if (not isinstance(value, (list, tuple)) or len(value) != 3
            or any(type(component) not in (int, float) for component in value)):
        raise ValueError(f"{label} must be a three-number array")
    try:
        result = [float(component) for component in value]
    except OverflowError as exc:
        raise ValueError(f"{label} values must be finite") from exc
    if not all(math.isfinite(component) for component in result):
        raise ValueError(f"{label} values must be finite")
    return result


def preview_mission(payload: Any) -> dict[str, Any]:
    """Validate local-world waypoints and return a preview (never uploaded)."""
    if not isinstance(payload, dict) or not isinstance(payload.get("path"), list):
        raise ValueError("JSON body must contain path: [[x, y, z], ...]")
    path = [finite_triplet(point, f"path[{index}]") for index, point in enumerate(payload["path"])]
    if not path:
        raise ValueError("path must contain at least one waypoint")
    return {"mode": "preview-only", "coordinate_frame": "world (x=east,y=up,z=south)",
            "waypoint_count": len(path), "path": path}


class TelemetryStore:
    """Keep freshness per topic. Attitude or battery traffic cannot refresh a position."""

    def __init__(self, source: str):
        self._lock = threading.Lock()
        self._data: dict[str, Any] = {
            "source": source, "error": None,
            "position": None, "velocity": None, "attitude": None,
            "battery": None, "autopilot": None, "firmware": None,
            "system_id": None, "component_id": None, "global_position": None,
        }
        self._heartbeat_at: float | None = None
        self._updated_at: float | None = None
        self._optional_at: dict[str, float] = {}

    def update(self, *, heartbeat: bool = True, **fields: Any) -> None:
        """Publish a complete sample, or a partial MAVLink topic with heartbeat=False."""
        with self._lock:
            now = time.monotonic()
            if heartbeat:
                if self._heartbeat_at is not None and now - self._heartbeat_at > STALE_AFTER_S:
                    self._updated_at = None
                    self._optional_at.clear()
                self._heartbeat_at = now
            elif self._heartbeat_at is None or now - self._heartbeat_at > STALE_AFTER_S:
                return
            if "position" in fields:
                self._updated_at = now
            for topic in ("attitude", "battery", "global_position", "in_air"):
                if topic in fields:
                    self._optional_at[topic] = now
            self._data.update(fields)

    def fail(self, error: str) -> None:
        with self._lock:
            self._data["error"] = error

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            now = time.monotonic()
            data = dict(self._data)
            age = None if self._updated_at is None else now - self._updated_at
            heartbeat = None if self._heartbeat_at is None else now - self._heartbeat_at
            if data["error"]:
                status = "error"
            elif heartbeat is None:
                status = "waiting_heartbeat"
            elif heartbeat > STALE_AFTER_S:
                status = "stale_heartbeat"
            elif age is None:
                status = "waiting_position"
            elif age > STALE_AFTER_S:
                status = "stale_position"
            else:
                status = "live"
            data["status"] = status
            data["age_s"] = None if age is None else round(age, 3)
            data["heartbeat_age_s"] = None if heartbeat is None else round(heartbeat, 3)
            data["connected"] = status == "live"
            if not data["connected"]:
                data["position"] = data["velocity"] = None
            for topic in ("attitude", "battery", "global_position", "in_air"):
                stamp = self._optional_at.get(topic)
                if stamp is None or now - stamp > STALE_AFTER_S or status in ("stale_heartbeat", "error"):
                    data[topic] = None
            if status in ("stale_heartbeat", "error"):
                data["armed"] = data["custom_mode"] = None
            return data


def _demo_worker(store: TelemetryStore, stop: threading.Event, control=None) -> None:
    start = time.monotonic()
    while not stop.is_set():
        t = time.monotonic() - start
        sample = control.demo_sample() if control else None
        if not sample:
            sample = dict(position=[math.sin(t * .2) * 5, 2 + math.sin(t * .4), -math.cos(t * .2) * 5],
                          velocity=[math.cos(t * .2), .4 * math.cos(t * .4), math.sin(t * .2)],
                          attitude={"roll": 0.0, "pitch": 0.05 * math.sin(t),
                                    "yaw": math.atan2(math.cos(t * .2), -math.sin(t * .2))})
        store.update(**sample, battery={"voltage_v": 16.0, "remaining_pct": 92.0},
                     autopilot="demo", firmware="Demo")
        stop.wait(.1)


def _battery(message: Any) -> dict[str, float | None]:
    if message.get_type() == "BATTERY_STATUS":
        cells = [v for v in message.voltages if v != 65535]
        if len(cells) == 10:
            cells.extend(v for v in getattr(message, "voltages_ext", ()) if v not in (0, 65535))
        voltage = sum(cells) / 1000 if cells else None
    else:
        voltage = None if message.voltage_battery == 65535 else message.voltage_battery / 1000
    remaining = message.battery_remaining
    return {"voltage_v": voltage, "remaining_pct": remaining if 0 <= remaining <= 100 else None}


class MavlinkReceiver:
    """Single writer. Lock to one simulator and component to avoid mixing positions."""

    def __init__(self, store: TelemetryStore, system_id: int | None = None):
        self.store = store
        self.system_id = system_id
        self.component_id: int | None = None
        self.autopilot: int | None = None

    def accept(self, message: Any) -> None:
        kind = message.get_type()
        if kind not in ("HEARTBEAT", "LOCAL_POSITION_NED", "ATTITUDE", "SYS_STATUS",
                        "BATTERY_STATUS", "GLOBAL_POSITION_INT", "EXTENDED_SYS_STATE"):
            return
        system, component = message.get_srcSystem(), message.get_srcComponent()
        if not system or self.system_id not in (None, system) or self.component_id not in (None, component):
            return
        if kind == "HEARTBEAT":
            if (message.type == MAV_TYPE_GCS or message.autopilot not in FIRMWARE
                    or self.autopilot not in (None, message.autopilot)):
                return
            self.system_id, self.component_id, self.autopilot = system, component, message.autopilot
            name, firmware = FIRMWARE[message.autopilot]
            self.store.update(autopilot=name, firmware=firmware, system_id=system, component_id=component,
                              armed=bool(getattr(message, "base_mode", 0) & 128),
                              vehicle_type=message.type, custom_mode=getattr(message, "custom_mode", None))
        elif self.autopilot is None:
            return  # No supported heartbeat yet.
        elif kind == "LOCAL_POSITION_NED":
            pos = ned_to_world(message.x, message.y, message.z)
            vel = ned_to_world(message.vx, message.vy, message.vz)
            if all(math.isfinite(n) for n in pos + vel):
                self.store.update(heartbeat=False, position=pos, velocity=vel)
        elif kind == "ATTITUDE":
            attitude = {"roll": message.roll, "pitch": message.pitch, "yaw": message.yaw}
            if all(math.isfinite(n) for n in attitude.values()):
                self.store.update(heartbeat=False, attitude=attitude)
        elif kind == "SYS_STATUS" or (kind == "BATTERY_STATUS" and message.id == 0):
            self.store.update(heartbeat=False, battery=_battery(message))
        elif kind == "EXTENDED_SYS_STATE":
            self.store.update(heartbeat=False, in_air=message.landed_state == 2)
        elif kind == "GLOBAL_POSITION_INT":
            # Never substitute degrees or MSL altitude for local metres.
            if not (-900000000 <= message.lat <= 900000000 and -1800000000 <= message.lon <= 1800000000):
                return
            self.store.update(heartbeat=False, global_position={
                "lat_deg": message.lat / 1e7, "lon_deg": message.lon / 1e7, "alt_m": message.alt / 1000,
            })


def _mavlink_worker(link: Any, store: TelemetryStore, stop: threading.Event,
                    system_id: int | None = None, control=None) -> None:
    receiver = MavlinkReceiver(store, system_id)
    try:
        with closing(link):
            while not stop.is_set():
                message = link.recv_match(blocking=True, timeout=.1 if control else .25)
                if message is not None:
                    receiver.accept(message)
                if control:
                    control.service(link, message)
    except Exception as exc:
        # Surface a failed thread through /health even when the UI is already polling.
        store.fail(f"MAVLink receiver stopped ({type(exc).__name__})")
        if control:
            control.failed_link()
        print(f"MAVLink receiver stopped: {exc}", flush=True)


def allowed_origin(origin: str) -> bool:
    match = re.fullmatch(rf"https?://{LOOPBACK}:([0-9]{{1,5}})", origin)
    return bool(match and 1 <= int(match[1]) <= 65535)


def make_handler(store: TelemetryStore, control: flight_link.FlightLink | None = None):
    class Handler(BaseHTTPRequestHandler):
        server_version = "DroneTelemetryBridge/2.0"
        timeout = 5

        def parse_request(self) -> bool:
            if not super().parse_request():
                return False
            hosts = self.headers.get_all("Host", [])
            origins = self.headers.get_all("Origin", [])
            if (len(hosts) != 1 or not re.fullmatch(rf"{LOOPBACK}(:[0-9]{{1,5}})?", hosts[0])
                    or len(origins) > 1 or (origins and not allowed_origin(origins[0]))):
                self._json(403, {"error": "local requests only"})
                return False
            return True

        def _cors(self) -> None:
            origin = self.headers.get("Origin", "")
            if allowed_origin(origin):
                self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

        def _json(self, status: int, value: Any) -> None:
            body = json.dumps(value, allow_nan=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self._cors()
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self._cors()
            self.end_headers()

        def do_GET(self) -> None:
            path = self.path.partition("?")[0]
            if path in ("/health", "/telemetry"):
                self._json(200, store.snapshot())
            elif path == "/mission/status":
                self._json(200, flight_link.status(store, control))
            else:
                self._json(404, {"error": "not found"})

        def do_POST(self) -> None:
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length < 0 or length > 1_000_000:
                    raise ValueError("body size must be between 1 and 1000000 bytes")
                # Consume a bounded request before closing the socket. On Windows
                # unread data can cause a reset that hides the 404 response.
                body = self.rfile.read(length)
                route = self.path.partition("?")[0]
                action = route.removeprefix("/mission/")
                if route != "/mission/preview" and not (
                        control and route.startswith("/mission/") and action in flight_link.CONTROL_ACTIONS):
                    self._json(404, {"error": "not found"})
                    return
                if not length or len(body) != length:
                    raise ValueError("empty or incomplete mission request")
                if action == "preview":
                    self._json(200, preview_mission(json.loads(body)))
                elif self.headers.get_content_type() != "application/json":
                    self._json(415, {"error": "application/json required"})
                elif not control.authorized(self.headers.get("Authorization", "")):
                    self._json(401, {"error": "flight control token required"})
                else:
                    self._json(200, control.submit(action, json.loads(body)))
            except flight_link.Conflict as exc:
                self._json(409, {"error": str(exc)})
            except (ValueError, TypeError, RecursionError, OverflowError) as exc:
                self._json(400, {"error": str(exc)})

        def log_message(self, fmt: str, *args: Any) -> None:
            # The dashboard polls continuously. Avoid logging request data or flooding the console.
            pass

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--connection", type=local_connection, help="local SITL feed, e.g. udpin:127.0.0.1:14550")
    mode.add_argument("--serial", type=serial_device, help="explicit onboard MAVLink serial link, e.g. COM5")
    mode.add_argument("--demo", action="store_true", help="serve synthetic demo telemetry")
    parser.add_argument("--baud", type=int, default=57600, help="serial baud rate (default 57600)")
    parser.add_argument("--enable-control", action="store_true", help="opt in to the mission API")
    parser.add_argument("--system-id", type=int, help="select one vehicle by MAVLink system ID (1..255)")
    parser.add_argument("--host", default=HTTP_HOST, choices=("127.0.0.1", "localhost"), help="HTTP bind host (loopback only)")
    parser.add_argument("--port", type=int, default=HTTP_PORT)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    endpoint = args.connection or args.serial
    if not 1200 <= args.baud <= 4_000_000:
        parser.error("invalid serial baud rate")
    if args.system_id is not None and (not endpoint or not 1 <= args.system_id <= 255):
        parser.error("--system-id requires --connection or --serial and must be between 1 and 255")
    if args.enable_control and not args.demo and (not args.system_id or args.system_id == flight_link.GCS_SYSTEM):
        parser.error("--enable-control needs --demo or a dedicated MAVLink endpoint and --system-id 1..254")
    source = "demo" if args.demo else (endpoint or "mavlink")
    store = TelemetryStore(source)
    control = None
    if args.enable_control:
        try:
            control = flight_link.FlightLink(store, demo=args.demo, token=os.getenv("MICROMOUSE_FLIGHT_TOKEN", ""))
        except ValueError as exc:
            parser.error(str(exc))
    stop = threading.Event()
    worker = None
    try:
        with ThreadingHTTPServer((args.host, args.port), make_handler(store, control)) as server:
            if args.demo:
                worker = threading.Thread(target=_demo_worker, args=(store, stop, control), daemon=True)
            elif endpoint:
                try:
                    if args.serial:
                        import serial  # noqa: F401 - report the optional dependency before opening the device
                    from pymavlink import mavutil
                except ImportError:
                    parser.error("Install sim/requirements.txt for MAVLink support.")
                link = mavutil.mavlink_connection(endpoint, baud=args.baud, robust_parsing=True,
                                                   source_system=flight_link.GCS_SYSTEM,
                                                   source_component=flight_link.GCS_COMPONENT)
                worker = threading.Thread(target=_mavlink_worker,
                                          args=(link, store, stop, args.system_id, control), daemon=True)
            if worker:
                worker.start()
            access = "mission control enabled" if control else "read-only"
            print(f"Telemetry bridge: http://{args.host}:{args.port} (source={source}, {access})", flush=True)
            try:
                server.serve_forever()
            finally:
                stop.set()
                if worker:
                    worker.join(timeout=1)
    except OSError as exc:
        parser.error(f"could not open a local bridge endpoint: {exc}")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
