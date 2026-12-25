"""Explicitly enabled mission bridge. Only the receiver thread touches the wire."""
from __future__ import annotations

import math
import secrets
import threading
import time
from typing import Any

CONTROL_ACTIONS = {"upload", "start", "pause", "resume", "abort"}
IN_FLIGHT = {"starting", "running", "pausing", "paused", "resuming", "aborting"}
PENDING = {"starting": "running", "pausing": "paused", "resuming": "running", "aborting": "aborted"}
GCS_SYSTEM, GCS_COMPONENT = 255, 190
# Common dialect enums, kept here so the demo does not require pymavlink.
MAV_CMD_DO_SET_MODE = 176
MAV_CMD_NAV_WAYPOINT = 16
MAV_FRAME_GLOBAL_RELATIVE_ALT_INT = 6
MULTICOPTERS = {2, 13, 14, 15, 29}  # quad, hexa, octo, tri, dodeca


class Conflict(Exception):
    """Request is well formed, but the mission or live vehicle is not in the required state."""


def _number(n: Any, lo: float, hi: float) -> bool:
    return type(n) in (int, float) and lo <= n <= hi


def _points(body: dict, demo: bool) -> list[tuple]:
    if demo:
        if set(body) != {"frame", "path"} or body["frame"] != "world":
            raise ValueError("demo requires frame=world and path in metres [east, up, south]")
        rows = body["path"]
    else:
        if set(body) != {"frame", "waypoints"} or body["frame"] != "WGS84_RELATIVE_ALT":
            raise ValueError("MAVLink requires WGS84_RELATIVE_ALT waypoints, never local or GCJ-02 coordinates")
        rows = body["waypoints"]
    if not isinstance(rows, list) or not 2 <= len(rows) <= 512:
        raise ValueError("supply 2..512 waypoints")
    points = []
    for i, row in enumerate(rows):
        if demo:
            if not (isinstance(row, list) and len(row) == 3 and _number(row[0], -20000, 20000)
                    and _number(row[1], 0, 120) and _number(row[2], -20000, 20000)):
                raise ValueError(f"invalid world waypoint {i}, expected [east, up (0..120 m), south]")
            point = tuple(row)
        else:
            if not isinstance(row, dict) or set(row) != {"lat_deg", "lon_deg", "alt_rel_m"}:
                raise ValueError(f"waypoint {i} needs lat_deg, lon_deg, alt_rel_m")
            lat, lon, alt = row["lat_deg"], row["lon_deg"], row["alt_rel_m"]
            if not (_number(lat, -90, 90) and _number(lon, -180, 180) and _number(alt, 2, 120)):
                raise ValueError(f"invalid WGS84 waypoint {i} or relative altitude outside 2..120 m")
            point = (round(lat * 1e7), round(lon * 1e7), alt)
            if point[:2] == (0, 0):
                raise ValueError("cannot use (0,0) waypoint sentinel")
        if points and point == points[-1]:
            raise ValueError(f"duplicate consecutive waypoint {i}")
        points.append(point)
    return points


def _check_area(points: list[tuple], position: dict | None) -> None:
    if not position or (position["lat_deg"], position["lon_deg"]) == (0, 0):
        raise Conflict("fresh GLOBAL_POSITION_INT required")
    lat, lon = map(math.radians, (position["lat_deg"], position["lon_deg"]))
    for i, (x, y, _) in enumerate(points):
        a, b = math.radians(x / 1e7), math.radians(y / 1e7)
        h = math.sin((a - lat) / 2) ** 2 + math.cos(a) * math.cos(lat) * math.sin((b - lon) / 2) ** 2
        if h > math.sin(5000 / (2 * 6371000)) ** 2:
            raise Conflict(f"waypoint {i} is outside the 5 km local test area")


def status(store, control=None) -> dict:
    if control:
        return control.snapshot()
    return {"enabled": False, "mode": "readonly", "connected": store.snapshot()["connected"],
            "state": "idle", "mission_id": None, "waypoint_count": 0, "current_seq": None,
            "reached_seq": None, "error": None, "ack": None}


class FlightLink:
    """HTTP submission and status are synchronized with asynchronous flight-controller replies."""

    def __init__(self, store, *, demo: bool, token: str = ""):
        if not demo and (len(token) < 16 or not token.isascii() or not token.isprintable() or " " in token):
            raise ValueError("set MICROMOUSE_FLIGHT_TOKEN to at least 16 visible ASCII characters without spaces")
        self.store = store
        self.demo = demo
        self._token = token
        self._lock = threading.Lock()
        self.state = "idle"
        self.mission_id = self.ack = self.error = None
        self.points: list[tuple] = []
        self.target = None
        self.current = self.reached = None
        self._elapsed = 0.0
        self._tick = 0.0
        self._offset = self._sent = 0
        self._plan_id = 0
        self._deadline = None
        self._command_ok = self._mode_ok = False
        self._uncertain = False

    def authorized(self, header: str) -> bool:
        return self.demo or (header.isascii() and secrets.compare_digest(header, "Bearer " + self._token))

    def _snapshot(self) -> dict:
        data = self.store.snapshot()
        return {"enabled": True, "mode": "demo" if self.demo else "mavlink",
                "connected": data["connected"], "state": self.state, "mission_id": self.mission_id,
                "waypoint_count": len(self.points), "current_seq": self.current, "reached_seq": self.reached,
                "uploaded_count": max(0, self._sent - self._offset), "error": self.error, "ack": self.ack,
                "armed": data.get("armed"), "in_air": data.get("in_air"), "firmware": data.get("firmware"),
                "system_id": data.get("system_id"), "execution_uncertain": self._uncertain}

    def snapshot(self) -> dict:
        with self._lock:
            return self._snapshot()

    def _fail(self, message: str) -> None:
        self._uncertain |= self.state in IN_FLIGHT
        self.state, self.error = "error", message
        self._deadline = None

    def failed_link(self) -> None:
        with self._lock:
            if self.state in IN_FLIGHT | {"ready", "uploading"}:
                self._fail("MAVLink disconnected. Check vehicle status independently.")

    def _require_airborne(self, data: dict) -> None:
        if not data.get("armed") or not data.get("in_air"):
            raise Conflict("requires an already airborne vehicle and fresh EXTENDED_SYS_STATE")
        _check_area(self.points, data["global_position"])

    def submit(self, action: str, body: dict) -> dict:
        if not isinstance(body, dict) or action not in CONTROL_ACTIONS:
            raise ValueError("invalid mission request")
        points = _points(body, self.demo) if action == "upload" else None
        with self._lock:
            data = self.store.snapshot()
            if not data["connected"]:
                raise Conflict("live heartbeat and local position required")
            if action == "upload":
                if self.state in IN_FLIGHT | {"uploading"}:
                    raise Conflict("mission in progress")
                if not self.demo:
                    if data.get("vehicle_type") not in MULTICOPTERS or data.get("component_id") != 1:
                        raise Conflict("requires the selected multirotor autopilot on component 1")
                    if data.get("armed") is not False:
                        raise Conflict("upload only while disarmed")
                    _check_area(points, data["global_position"])
                    self.target = (data["system_id"], data["component_id"])
                self.points = points
                self._offset = int(data["firmware"] == "ArduPilot")
                self._plan_id = 0
                self._sent = len(points) if self.demo else 0
                self.current = self.reached = None
                self.mission_id = secrets.token_hex(12)
                self._elapsed = 0.0
                self.state = "ready" if self.demo else "uploading"
                self._uncertain = False
            else:
                if set(body) != {"mission_id"} or not self.mission_id or body["mission_id"] != self.mission_id:
                    raise Conflict("missing or stale mission_id")
                transitions = {"start": ("ready", "starting"), "pause": ("running", "pausing"),
                               "resume": ("paused", "resuming")}
                if action == "abort":
                    if self.state in ("ready", "uploading"):
                        # Cancel local execution. No vehicle motion or mission-clear command.
                        self.state = "aborted"
                    elif self.state in IN_FLIGHT or self._uncertain:
                        self.state = "aborting"
                    else:
                        raise Conflict("no active mission")
                else:
                    prior, after = transitions[action]
                    if self.state != prior:
                        raise Conflict(f"{action} requires {prior}")
                    if not self.demo and action in {"start", "resume"}:
                        self._require_airborne(data)
                    self.state = after
                if self.demo:
                    self.state = PENDING.get(self.state, self.state)
                    self._tick = time.monotonic()
            self._deadline = None
            self._command_ok = self._mode_ok = False
            self.error = None
            self.ack = f"DEMO {action}" if self.demo else ("local cancellation" if self.state == "aborted" else None)
            return self._snapshot()

    def demo_sample(self) -> dict | None:
        """Advance in the telemetry thread only. Polling status never advances a mission."""
        with self._lock:
            if not self.points:
                return None
            now = time.monotonic()
            if self.state == "running":
                self._elapsed += max(0, now - self._tick)
            self._tick = now
            lengths = [math.dist(a, b) for a, b in zip(self.points, self.points[1:])]
            distance = sum(lengths)
            speed = distance / min(60, max(8, distance / 12))
            travelled = self._elapsed * speed
            index = 0
            while index < len(lengths) and travelled >= lengths[index]:
                travelled -= lengths[index]
                index += 1
            position, velocity = list(self.points[index]), [0, 0, 0]
            if self.state == "running":
                self.current, self.reached = min(len(lengths), index + 1), index
                if index == len(lengths):
                    self.state, self.ack = "completed", "DEMO completed"
            if index < len(lengths):
                unit = [(b - a) / lengths[index] for a, b in zip(position, self.points[index + 1])]
                position = [a + travelled * u for a, u in zip(position, unit)]
                if self.state == "running":
                    velocity = [speed * u for u in unit]
            yaw = math.atan2(velocity[0], -velocity[2]) if any(velocity) else 0.0
            return {"position": position, "velocity": velocity, "attitude": {"roll": 0, "pitch": 0, "yaw": yaw}}

    def _accept_upload(self, mav, msg, now: float) -> None:
        kind = msg.get_type()
        count = len(self.points) + self._offset
        if kind == "MISSION_ACK":
            if msg.type != 0:
                self._fail(f"MISSION_ACK rejected, result={msg.type}")
            elif self._sent == count:
                self._plan_id = getattr(msg, "opaque_id", 0)
                self.state, self.ack = "ready", "MISSION_ACK accepted"
            return
        if kind not in ("MISSION_REQUEST", "MISSION_REQUEST_INT"):
            return
        seq = msg.seq
        if seq < max(0, self._sent - 1) or seq > self._sent or seq >= count:
            return
        if seq == self._sent:
            self._sent += 1
            self._retries = 0
        else:
            self._retries += 1
            if self._retries > 5:
                self._fail("repeated waypoint request without progress")
                return
        self._send_upload(mav, now)

    def _send_upload(self, mav, now: float) -> None:
        if not self._sent:
            mav.mission_count_send(*self.target, len(self.points) + self._offset)
            self._deadline = now + 1.5
            return
        seq = self._sent - 1
        # ArduPilot reserves seq=0 for HOME and ignores this slot on upload.
        # Keep it separate so the first real waypoint always survives.
        point = self.points[seq - self._offset] if seq >= self._offset else (0, 0, 0)
        mav.mission_item_int_send(*self.target, seq, MAV_FRAME_GLOBAL_RELATIVE_ALT_INT, MAV_CMD_NAV_WAYPOINT,
                                  int(seq == self._offset), 1, 0, 0, 0, math.nan, *point)
        self._deadline = now + 0.25

    @staticmethod
    def _mode_command(firmware: str, follow: bool) -> tuple:
        if firmware == "PX4":
            # AUTO.MISSION / AUTO.LOITER
            submode = 4 if follow else 3
            return (29, 4, submode), (4 << 16) | (submode << 24)
        mode = 3 if follow else 5  # ArduCopter AUTO / LOITER
        return (1, mode, 0), mode

    def _command(self, mav, msg, now: float, data: dict) -> None:
        follow = self.state in ("starting", "resuming")
        params, mode = self._mode_command(data["firmware"], follow)
        if not data.get("armed"):
            self._fail("vehicle is disarmed, check vehicle status independently")
            return
        if self._deadline is None:
            if follow:
                try:
                    self._require_airborne(data)
                except Conflict as exc:
                    self._fail(str(exc))
                    return
            mav.command_long_send(*self.target, MAV_CMD_DO_SET_MODE, 0, *params, 0, 0, 0, 0)
            self._deadline = now + 5
            return
        if msg is not None and msg.get_type() == "COMMAND_ACK" and msg.command == MAV_CMD_DO_SET_MODE:
            if msg.result == 0:
                self._command_ok = True
                self.ack = "COMMAND_ACK accepted, waiting for mode"
            elif msg.result != 5:  # IN_PROGRESS does not constitute completion
                self._fail(f"COMMAND_ACK rejected, result={msg.result}")
                return
        if msg is not None and msg.get_type() == "HEARTBEAT":
            self._mode_ok = data.get("custom_mode") == mode
        if self._command_ok and self._mode_ok:
            self.state, self.ack = PENDING[self.state], "COMMAND_ACK + mode confirmed"
            self._uncertain = False
        elif now > self._deadline:
            self._fail("mode or COMMAND_ACK timeout, check vehicle mode independently")

    def service(self, link, msg) -> None:
        """Called on every receive and idle timeout, on the one thread that owns pymavlink."""
        with self._lock:
            if self.state not in IN_FLIGHT | {"ready", "uploading"}:
                return
            data = self.store.snapshot()
            if (not data["connected"] or (data["system_id"], data["component_id"]) != self.target
                    or len(getattr(link, "clients", ())) > 1):
                self._fail("stale telemetry or ambiguous MAVLink peer, check vehicle status independently")
                return
            if msg is not None and (
                (msg.get_srcSystem(), msg.get_srcComponent()) != self.target
                or getattr(msg, "target_system", 0) not in (0, GCS_SYSTEM)
                or getattr(msg, "target_component", 0) not in (0, GCS_COMPONENT)
                or getattr(msg, "mission_type", 0) != 0
            ):
                msg = None
            now = time.monotonic()
            if self.state == "uploading":
                if data["armed"]:
                    self._fail("upload interrupted, vehicle armed")
                elif self._deadline is None:
                    self._retries = 0
                    self._send_upload(link.mav, now)
                else:
                    if msg is not None:
                        self._accept_upload(link.mav, msg, now)
                    if self.state == "uploading" and now >= self._deadline:
                        if self._retries >= 5:
                            self._fail("mission upload timed out, check vehicle plan before retry")
                        else:
                            self._retries += 1
                            self._send_upload(link.mav, now)
                return
            if (msg is not None and msg.get_type() == "MISSION_CURRENT"
                    and self.state not in ("aborting", "pausing")):
                plan_id = getattr(msg, "mission_id", 0)
                if (self._plan_id and plan_id and self._plan_id != plan_id
                        or getattr(msg, "total", 0) == 65535):
                    self._fail("onboard mission changed or cleared, verify it independently")
                    return
            if self.state in PENDING:
                self._command(link.mav, msg, now, data)
            if self.state in ("running", "paused") and msg is not None and msg.get_type() == "HEARTBEAT":
                _, expected = self._mode_command(data["firmware"], self.state == "running")
                if not data.get("armed") or data.get("custom_mode") != expected:
                    self._fail("vehicle left requested mode, check vehicle status independently")
            if self.state != "running" or msg is None:
                return
            if msg.get_type() in ("MISSION_CURRENT", "MISSION_ITEM_REACHED"):
                index = msg.seq - self._offset
                if 0 <= index < len(self.points):
                    if msg.get_type() == "MISSION_CURRENT":
                        self.current = index
                    else:
                        self.reached = index
                        if index == len(self.points) - 1:
                            self.state, self.ack = "completed", "MISSION_ITEM_REACHED final waypoint"

