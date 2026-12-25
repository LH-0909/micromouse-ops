"""Run without a simulator. Installing sim/requirements.txt adds the UDP wire test."""
import argparse
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import importlib.util
import json
import socket
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from sim.drone_bridge import (
    STALE_AFTER_S, MavlinkReceiver, TelemetryStore, _mavlink_worker, local_connection,
    make_handler, ned_to_world, preview_mission,
)


def message(kind, system=5, component=1, **fields):
    return SimpleNamespace(get_type=lambda: kind, get_srcSystem=lambda: system,
                           get_srcComponent=lambda: component, **fields)


def heartbeat(autopilot=12, **kwargs):
    return message("HEARTBEAT", type=2, autopilot=autopilot, **kwargs)


def position(x=10, **kwargs):
    return message("LOCAL_POSITION_NED", x=x, y=-2, z=-5, vx=-1, vy=2, vz=-3, **kwargs)


class DroneBridgeTests(unittest.TestCase):
    def test_ned_converts_to_world_axes(self):
        self.assertEqual(ned_to_world(1.25, -2.5, 3.75), [-2.5, -3.75, -1.25])

    def test_new_real_source_is_disconnected_and_empty(self):
        snapshot = TelemetryStore("mavlink").snapshot()
        self.assertFalse(snapshot["connected"])
        self.assertIsNone(snapshot["age_s"])
        self.assertIsNone(snapshot["position"])

    def test_telemetry_goes_stale_after_timeout(self):
        store = TelemetryStore("test")
        store.update(position=[1, 2, 3])
        self.assertTrue(store.snapshot()["connected"])
        store._updated_at -= STALE_AFTER_S + .1
        self.assertFalse(store.snapshot()["connected"])

    def test_preview_validates_and_returns_only_local_path(self):
        result = preview_mission({"path": [[0, 0, 0], [1, 2, -3]]})
        self.assertEqual(result["mode"], "preview-only")
        self.assertEqual(result["path"][1], [1.0, 2.0, -3.0])
        self.assertEqual(result["waypoint_count"], 2)

    def test_preview_rejects_bad_coordinates(self):
        for payload in ({}, {"path": []}, {"path": [[1, 2]]}, {"path": [[0, float("nan"), 0]]},
                        {"path": [[1, False, 0]]}, {"path": [[1, 10**500, 0]]}, {"path": [[1, "2", 3]]}):
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                preview_mission(payload)

    def test_local_transport_only(self):
        self.assertEqual(local_connection("udpin:localhost:14550"), "udpin:127.0.0.1:14550")
        self.assertEqual(local_connection("tcp:127.0.0.1:5760"), "tcp:127.0.0.1:5760")
        for bad in ("udpin:0.0.0.0:14550", "udp:localhost:65536", "tcp:example.org:1", "COM1"):
            with self.subTest(bad=bad), self.assertRaises(argparse.ArgumentTypeError):
                local_connection(bad)


class ReceiverTests(unittest.TestCase):
    def setUp(self):
        self.store = TelemetryStore("udpin:127.0.0.1:14550")
        self.accept = MavlinkReceiver(self.store).accept

    def test_heartbeat_filters_ground_stations_and_locks_vehicle_and_component(self):
        self.accept(message("HEARTBEAT", type=6, autopilot=3))
        self.accept(heartbeat(8))
        self.accept(position())
        self.assertEqual(self.store.snapshot()["status"], "waiting_heartbeat")
        self.accept(heartbeat())
        self.accept(heartbeat(3, system=3))
        self.accept(position(system=3))
        self.accept(position(component=2))
        self.accept(message("GLOBAL_POSITION_INT", lat=315000000, lon=1270000000, alt=60100))
        data = self.store.snapshot()
        self.assertEqual(data["firmware"], "PX4")
        self.assertEqual(data["status"], "waiting_position")
        self.assertIsNone(data["position"])
        self.assertEqual(data["global_position"], {"lat_deg": 31.5, "lon_deg": 127, "alt_m": 60.1})
        self.accept(position())
        data = self.store.snapshot()
        self.assertTrue(data["connected"])
        self.assertEqual(data["position"], [-2, 5, -10])
        self.assertEqual(data["velocity"], [2, 3, 1])

    def test_ardupilot_system_id_and_unknown_battery_fields(self):
        select = MavlinkReceiver(self.store, system_id=21).accept
        select(heartbeat())
        select(heartbeat(3, system=21))
        select(message("SYS_STATUS", system=21, voltage_battery=65535, battery_remaining=-1))
        data = self.store.snapshot()
        self.assertEqual(data["firmware"], "ArduPilot")
        self.assertEqual(data["system_id"], 21)
        self.assertEqual(data["battery"], {"voltage_v": None, "remaining_pct": None})
        select(message("BATTERY_STATUS", system=21, id=0, voltages=[4200, 4100] + [65535] * 8,
                       battery_remaining=87))
        self.assertEqual(self.store.snapshot()["battery"], {"voltage_v": 8.3, "remaining_pct": 87})

    def test_non_finite_sensor_packets_are_discarded(self):
        self.accept(heartbeat())
        self.accept(position(x=float("nan")))
        self.accept(message("ATTITUDE", roll=0, pitch=0, yaw=float("inf")))
        self.accept(message("BAD_DATA"))
        data = self.store.snapshot()
        self.assertIsNone(data["attitude"])
        self.assertFalse(data["connected"])
        json.dumps(data, allow_nan=False)

    @patch("sim.drone_bridge.time.monotonic")
    def test_fresh_heartbeat_and_attitude_do_not_hide_stale_position(self, clock):
        clock.return_value = 0
        self.accept(heartbeat())
        self.accept(position())
        self.accept(message("SYS_STATUS", voltage_battery=15200, battery_remaining=81))
        clock.return_value = 2
        self.accept(heartbeat())
        clock.return_value = 3.5
        self.accept(message("ATTITUDE", roll=0, pitch=0, yaw=.4))
        data = self.store.snapshot()
        self.assertEqual(data["status"], "stale_position")
        self.assertFalse(data["connected"])
        self.assertEqual(data["heartbeat_age_s"], 1.5)
        self.assertEqual(data["age_s"], 3.5)
        self.assertIsNone(data["battery"])
        self.assertIsNone(data["position"])
        self.accept(position())
        self.assertTrue(self.store.snapshot()["connected"])

    @patch("sim.drone_bridge.time.monotonic")
    def test_heartbeat_timeout_requires_fresh_position_after_reconnect(self, clock):
        clock.return_value = 0
        self.accept(heartbeat(3))
        clock.return_value = 2
        self.accept(position())
        clock.return_value = 3.1
        self.accept(position())
        self.assertEqual(self.store.snapshot()["status"], "stale_heartbeat")
        self.accept(heartbeat(3))
        self.assertEqual(self.store.snapshot()["status"], "waiting_position")
        self.accept(position())
        self.assertEqual(self.store.snapshot()["status"], "live")

    def test_failed_link_is_visible_and_closed(self):
        link = Mock()
        link.recv_match.side_effect = OSError("mock failure")
        with patch("builtins.print"):
            _mavlink_worker(link, self.store, threading.Event())
        link.close.assert_called_once()
        self.assertEqual(self.store.snapshot()["status"], "error")
        self.assertFalse(self.store.snapshot()["connected"])


class HTTPTests(unittest.TestCase):
    def serve(self, store):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(store))
        thread = threading.Thread(target=self.server.serve_forever, args=(.05,), daemon=True)
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(thread.join, 1)
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, headers=None, body=None):
        connection = HTTPConnection(*self.server.server_address, timeout=2)
        try:
            connection.request(method, path, body, headers or {})
            response = connection.getresponse()
            payload = response.read()
            return response.status, response.headers, json.loads(payload) if payload else None
        finally:
            connection.close()

    def test_health_telemetry_and_preflight(self):
        origin = "http://127.0.0.1:4192"
        store = TelemetryStore("demo")
        store.update(position=[0, 1, 2], firmware="Demo")
        self.serve(store)
        for method, path in (("OPTIONS", "/telemetry"), ("GET", "/telemetry"), ("GET", "/health")):
            status, headers, data = self.request(method, path, {"Origin": origin})
            self.assertEqual(headers["Access-Control-Allow-Origin"], origin)
            self.assertEqual(headers["Cache-Control"], "no-store")
            if method == "GET":
                self.assertEqual(status, 200)
                self.assertEqual(data["source"], "demo")
                self.assertTrue(data["connected"])
            else:
                self.assertEqual(status, 204)

    def test_nonlocal_and_malformed_origins_and_bad_host(self):
        self.serve(TelemetryStore("demo"))
        for origin in ("null", "http://localhost:notaport", "http://x@localhost:4192",
                       "http://example.org:4192", "http://localhost:4192/path"):
            status, headers, data = self.request("GET", "/telemetry", {"Origin": origin})
            self.assertEqual(status, 403)
            self.assertNotIn("Access-Control-Allow-Origin", headers)
            self.assertNotIn("position", data)
        self.assertEqual(self.request("GET", "/health", {"Host": "outside.example:80"})[0], 403)

    def test_only_preview_is_accepted(self):
        self.serve(TelemetryStore("demo"))
        headers = {"Content-Type": "application/json"}
        status, _, data = self.request("POST", "/mission/preview", headers, '{"path":[[1,2,3]]}')
        self.assertEqual(status, 200)
        self.assertEqual(data["mode"], "preview-only")
        self.assertEqual(self.request("POST", "/mission/preview", headers, "{broken")[0], 400)
        for body in ("{}", "", "x" * 65536):
            self.assertEqual(self.request("POST", "/mission/upload", headers, body)[0], 404)

    @unittest.skipUnless(importlib.util.find_spec("pymavlink"), "optional sim/requirements.txt")
    def test_mavlink_udp_to_http(self):
        """Use real v1/v2 framing on ephemeral loopback sockets, without a simulator or flight commands."""
        from pymavlink import mavutil
        from pymavlink.dialects.v10 import common as v1
        from pymavlink.dialects.v20 import common as v2
        for dialect, autopilot, firmware in ((v1, 3, "ArduPilot"), (v2, 12, "PX4")):
            with self.subTest(firmware=firmware), socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as tx:
                link = mavutil.mavlink_connection("udpin:127.0.0.1:0", robust_parsing=True)
                dst = link.port.getsockname()
                sender = dialect.MAVLink(None, srcSystem=19, srcComponent=1)
                store = TelemetryStore("udpin:127.0.0.1:" + str(dst[1]))
                self.serve(store)
                stop = threading.Event()
                thread = threading.Thread(target=_mavlink_worker, args=(link, store, stop), daemon=True)
                thread.start()
                try:
                    tx.sendto(sender.heartbeat_encode(2, autopilot, 0, 0, 3).pack(sender), dst)
                    tx.sendto(sender.local_position_ned_encode(101, 15, -3, -7, 1, 2, 3).pack(sender), dst)
                    deadline = time.monotonic() + 3
                    while time.monotonic() < deadline and not store.snapshot()["connected"]:
                        time.sleep(.01)
                    status, _, data = self.request("GET", "/telemetry")
                    self.assertEqual(status, 200)
                    self.assertEqual(data["status"], "live", data)
                    self.assertEqual(data["firmware"], firmware)
                    self.assertEqual(data["system_id"], 19)
                    self.assertEqual(data["position"], [-3, 7, -15])
                    self.assertEqual(data["velocity"], [2, -3, -1])
                finally:
                    stop.set()
                    thread.join(timeout=2)
                    self.assertFalse(thread.is_alive())


if __name__ == "__main__":
    unittest.main()
