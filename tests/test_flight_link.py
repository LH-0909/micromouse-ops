"""Synthetic, loopback-only mission tests. No real flight controllers or serial devices."""
import argparse
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import importlib.util
import json
import socket
import threading
import time
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from sim.drone_bridge import TelemetryStore, _demo_worker, _mavlink_worker, make_handler, serial_device
from sim.flight_link import Conflict, FlightLink, GCS_SYSTEM, GCS_COMPONENT

TOKEN = "local-flight-test-only"
LOCAL = {"frame": "world", "path": [[0, 10, 0], [5, 12, 0], [5, 12, 10]]}
GLOBAL = {"frame": "WGS84_RELATIVE_ALT", "waypoints": [
    {"lat_deg": 47.397742, "lon_deg": 8.545594, "alt_rel_m": 25},
    {"lat_deg": 47.3978, "lon_deg": 8.54565, "alt_rel_m": 22},
]}


def vehicle():
    store = TelemetryStore("test")
    store.update(position=[0, 0, 0], system_id=19, component_id=1, vehicle_type=2,
                 firmware="PX4", armed=False, custom_mode=0, in_air=False,
                 global_position={"lat_deg": 47.3977, "lon_deg": 8.5455, "alt_m": 400})
    return store, FlightLink(store, demo=False, token=TOKEN)


def message(kind, system=19, **attrs):
    return SimpleNamespace(get_type=lambda: kind, get_srcSystem=lambda: system,
                           get_srcComponent=lambda: 1, **attrs)


class MissionTests(unittest.TestCase):
    def test_device_and_token_validation(self):
        for name in ("COM5", "/dev/ttyUSB0", "/dev/ttyACM1", "/dev/cu.usbmodem123"):
            self.assertEqual(serial_device(name), name)
        for name in ("COM0", "tcp:example.org:1000", "C:/fake.log", "/dev/ttyUSB0/file"):
            with self.assertRaises(argparse.ArgumentTypeError):
                serial_device(name)
        for token in ("", "tiny", " " * 16):
            with self.assertRaises(ValueError):
                FlightLink(TelemetryStore("test"), demo=False, token=token)

    def test_demo_progress_freezes_and_completes(self):
        store = TelemetryStore("demo")
        control = FlightLink(store, demo=True)
        with patch("sim.flight_link.time.monotonic") as clock:
            clock.return_value = 1.0
            store.update(position=[0, 0, 0], firmware="Demo")
            task = {"mission_id": control.submit("upload", LOCAL)["mission_id"]}
            control.submit("start", task)
            clock.return_value += 2
            sample = control.demo_sample()
            self.assertGreater(sample["position"][0], 0)
            self.assertEqual(control.submit("pause", task)["state"], "paused")
            clock.return_value += 60
            self.assertEqual(control.demo_sample()["position"], sample["position"])
            store.update(**sample)
            control.submit("resume", task)
            clock.return_value += 10
            self.assertEqual(control.demo_sample()["position"], LOCAL["path"][-1])
            self.assertEqual(control.snapshot()["state"], "completed")
            self.assertEqual(control.snapshot()["reached_seq"], 2)
            with self.assertRaises(Conflict):
                control.submit("start", task)

    def test_world_and_wgs84_cannot_be_confused(self):
        store, control = vehicle()
        demo = FlightLink(store, demo=True)
        for body in (GLOBAL, {**LOCAL, "frame": "GCJ-02"}, {**LOCAL, "path": [[1, 2, 3]]},
                     {**LOCAL, "path": [[1, 2, 3], [1, float("nan"), 3]]}):
            with self.assertRaises(ValueError):
                demo.submit("upload", body)
        for body in (LOCAL, {**GLOBAL, "frame": "GCJ-02"}, {**GLOBAL, "path": []},
                     {**GLOBAL, "waypoints": [GLOBAL["waypoints"][0], {"x": 1, "y": 2, "z": 3}]},
                     {**GLOBAL, "waypoints": [GLOBAL["waypoints"][0], {**GLOBAL["waypoints"][1], "alt_rel_m": True}]}):
            with self.assertRaises(ValueError):
                control.submit("upload", body)
        store.update(global_position={"lat_deg": 39, "lon_deg": 116})
        with self.assertRaises(Conflict):
            control.submit("upload", GLOBAL)
        store.update(armed=True)
        with self.assertRaises(Conflict):
            control.submit("upload", GLOBAL)

    def test_missing_and_wrong_ack_rejection(self):
        store, control = vehicle()
        link = SimpleNamespace(mav=Mock())
        task = {"mission_id": control.submit("upload", GLOBAL)["mission_id"]}
        control.service(link, None)
        for msg in (message("MISSION_ACK", type=0), message("MISSION_REQUEST_INT", seq=1),
                    message("MISSION_REQUEST_INT", seq=0, system=22), message("MISSION_ACK", type=1, mission_type=1),
                    message("MISSION_REQUEST_INT", seq=0, target_system=10)):
            control.service(link, msg)
        link.mav.mission_item_int_send.assert_not_called()
        self.assertEqual(control.snapshot()["state"], "uploading")
        control.service(link, message("MISSION_REQUEST_INT", seq=0))
        control.service(link, message("MISSION_REQUEST_INT", seq=0))
        self.assertEqual(control.snapshot()["uploaded_count"], 1)
        self.assertEqual(link.mav.mission_item_int_send.call_count, 2)
        control.service(link, message("MISSION_ACK", type=2))
        self.assertEqual(control.snapshot()["state"], "error")
        with self.assertRaises(Conflict):
            control.submit("start", task)
        control.submit("upload", GLOBAL)
        store._updated_at -= 5
        control.service(link, None)
        self.assertEqual(control.snapshot()["state"], "error")
        link.mav.command_long_send.assert_not_called()

    def test_bounded_retry_and_control_timeouts(self):
        with patch("sim.flight_link.time.monotonic") as clock:
            clock.return_value = 0.0
            store, control = vehicle()
            link = SimpleNamespace(mav=Mock())
            control.submit("upload", GLOBAL)
            for _ in range(8):
                store.update(position=[0, 0, 0])
                control.service(link, None)
                clock.return_value += 1.6
            self.assertEqual(link.mav.mission_count_send.call_count, 6)
            self.assertEqual(control.snapshot()["state"], "error")
            store.update(global_position={"lat_deg": 47.3977, "lon_deg": 8.5455})
            task = {"mission_id": control.submit("upload", GLOBAL)["mission_id"]}
            for msg in (None, message("MISSION_REQUEST_INT", seq=0), message("MISSION_REQUEST_INT", seq=1),
                        message("MISSION_ACK", type=0)):
                control.service(link, msg)
            with self.assertRaises(Conflict):
                control.submit("start", task)
            store.update(armed=True, in_air=True)
            control.submit("start", task)
            control.service(link, None)
            control.service(link, message("COMMAND_ACK", command=176, result=0))
            self.assertEqual(control.snapshot()["state"], "starting")
            clock.return_value += 6
            store.update(position=[0, 0, 10])
            control.service(link, None)
            self.assertTrue(control.snapshot()["execution_uncertain"])
            self.assertEqual(control.submit("abort", task)["state"], "aborting")
            control.service(link, None)
            control.service(link, message("COMMAND_ACK", command=176, result=2))
            self.assertIn("rejected", control.snapshot()["error"])
            self.assertEqual(control.snapshot()["state"], "error")

    def test_changed_external_plan_and_multiple_udp_peers_stop_submission(self):
        store, control = vehicle()
        link = SimpleNamespace(mav=Mock())
        task = {"mission_id": control.submit("upload", GLOBAL)["mission_id"]}
        for msg in (None, message("MISSION_REQUEST_INT", seq=0), message("MISSION_REQUEST_INT", seq=1),
                    message("MISSION_ACK", type=0, opaque_id=5)):
            control.service(link, msg)
        control.service(link, message("MISSION_CURRENT", seq=0, mission_id=5))
        self.assertEqual(control.snapshot()["state"], "ready")
        control.service(link, message("MISSION_CURRENT", seq=0, mission_id=7))
        self.assertEqual(control.snapshot()["state"], "error")
        with self.assertRaises(Conflict):
            control.submit("start", task)
        control.submit("upload", GLOBAL)
        link.clients = {"peer A", "peer B"}
        control.service(link, None)
        self.assertEqual(control.snapshot()["state"], "error")
        self.assertEqual(link.mav.mission_count_send.call_count, 1)
        link.mav.command_long_send.assert_not_called()


class HTTPTests(unittest.TestCase):
    def serve(self, store, control):
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(store, control))
        self.address = server.server_address
        thread = threading.Thread(target=server.serve_forever, args=(.05,), daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join, 1)
        self.addCleanup(server.shutdown)

    def request(self, action, data=None, **headers):
        c = HTTPConnection(*self.address, timeout=2)
        try:
            headers = {"Content-Type": "application/json", **headers}
            c.request("POST" if data is not None else "GET", "/mission/" + action,
                      None if data is None else json.dumps(data), headers)
            response = c.getresponse()
            return response.status, json.loads(response.read())
        finally:
            c.close()

    def test_demo_http_control(self):
        store = TelemetryStore("demo")
        control = FlightLink(store, demo=True)
        stop = threading.Event()
        worker = threading.Thread(target=_demo_worker, args=(store, stop, control), daemon=True)
        worker.start()
        self.addCleanup(worker.join, 1)
        self.addCleanup(stop.set)
        self.serve(store, control)
        self.assertEqual(self.request("status")[1]["mode"], "demo")
        self.assertEqual(self.request("upload", LOCAL, **{"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.request("upload", LOCAL, Origin="http://example.org:4192")[0], 403)
        task = {"mission_id": self.request("upload", LOCAL)[1]["mission_id"]}
        self.assertEqual(self.request("start", {"mission_id": "old"})[0], 409)
        for action, state in [("start", "running"), ("pause", "paused"), ("resume", "running"), ("abort", "aborted")]:
            self.assertEqual(self.request(action, task)[1]["state"], state)
        self.assertEqual(self.request("resume", task)[0], 409)
        self.assertEqual(self.request("status")[1]["state"], "aborted")

    def test_authorization(self):
        store, control = vehicle()
        self.serve(store, control)
        self.assertEqual(self.request("upload", GLOBAL)[0], 401)
        self.assertEqual(self.request("upload", GLOBAL, Authorization="Bearer wrong")[0], 401)
        self.assertEqual(self.request("upload", GLOBAL, Authorization="Bearer " + TOKEN)[0], 200)
        self.assertNotIn(TOKEN, str(self.request("status")))

    @unittest.skipUnless(importlib.util.find_spec("pymavlink"), "install sim/requirements.txt for UDP framing")
    def test_simulated_mavlink_upload_modes_and_progress(self):
        from pymavlink import mavutil
        from pymavlink.dialects.v10 import common as v1
        from pymavlink.dialects.v20 import common as v2
        for dialect, autopilot, offset in ((v1, 3, 1), (v2, 12, 0)):
            with self.subTest(autopilot=autopilot), socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as peer:
                link = mavutil.mavlink_connection("udpin:127.0.0.1:0", source_system=GCS_SYSTEM,
                                                  source_component=GCS_COMPONENT, robust_parsing=True)
                address = link.port.getsockname()
                peer.settimeout(2)
                sender = dialect.MAVLink(None, srcSystem=19, srcComponent=1)
                store = TelemetryStore("loopback")
                control = FlightLink(store, demo=False, token=TOKEN)
                self.serve(store, control)
                stop = threading.Event()
                worker = threading.Thread(target=_mavlink_worker, args=(link, store, stop, 19, control), daemon=True)
                worker.start()

                def tx(packet):
                    peer.sendto(packet.pack(sender), address)

                def rx(kind):
                    packet = sender.parse_char(peer.recv(4096))
                    self.assertEqual(packet.get_type(), kind)
                    self.assertEqual((packet.target_system, packet.target_component), (19, 1))
                    return packet

                def wait_for(check):
                    deadline = time.monotonic() + 2
                    while not check() and time.monotonic() < deadline:
                        time.sleep(.005)
                    self.assertTrue(check(), control.snapshot())

                def pos(armed, mode):
                    tx(sender.heartbeat_encode(2, autopilot, 129 if armed else 1, mode, 4))
                    tx(sender.local_position_ned_encode(5, 1, 2, -10, 0, 0, 0))
                    tx(sender.global_position_int_encode(5, 473977420, 85455940, 450000, 10000, 0, 0, 0, 0))
                    tx(sender.extended_sys_state_encode(0, 2 if armed else 1))

                def post(action, data):
                    code, result = self.request(action, data, Authorization="Bearer " + TOKEN)
                    self.assertEqual(code, 200, result)
                    return result

                try:
                    pos(False, 0)
                    wait_for(lambda: store.snapshot().get("in_air") is False)
                    task = {"mission_id": post("upload", GLOBAL)["mission_id"]}
                    self.assertEqual(rx("MISSION_COUNT").count, 2 + offset)
                    for seq in range(2 + offset):
                        request = sender.mission_request_encode if offset else sender.mission_request_int_encode
                        tx(request(GCS_SYSTEM, GCS_COMPONENT, seq))
                        waypoint = rx("MISSION_ITEM_INT")
                        self.assertEqual((waypoint.seq, waypoint.frame, waypoint.command), (seq, 6, 16))
                        if seq >= offset:
                            row = GLOBAL["waypoints"][seq - offset]
                            self.assertEqual((waypoint.x, waypoint.y, waypoint.z),
                                             (round(row["lat_deg"]*1e7), round(row["lon_deg"]*1e7), row["alt_rel_m"]))
                    tx(sender.mission_ack_encode(GCS_SYSTEM, GCS_COMPONENT, 0))
                    wait_for(lambda: control.snapshot()["state"] == "ready")
                    pos(True, 0)
                    wait_for(lambda: control.snapshot().get("in_air") is True)
                    actions = [("start", "running"), ("pause", "paused"), ("resume", "running")]
                    if offset:
                        actions.append(("abort", "aborted"))
                    for action, expected in actions:
                        post(action, task)
                        command = rx("COMMAND_LONG")
                        self.assertEqual(command.command, 176)
                        auto = expected == "running"
                        params = (1, 3 if auto else 5, 0) if offset else (29, 4, 4 if auto else 3)
                        self.assertEqual((command.param1, command.param2, command.param3), params)
                        mode = params[1] if offset else (params[1] << 16 | params[2] << 24)
                        tx(sender.command_ack_encode(176, 0))
                        pos(True, mode)
                        wait_for(lambda: control.snapshot()["state"] == expected)
                        if action == "start":
                            tx(sender.mission_current_encode(offset))
                            tx(sender.mission_item_reached_encode(offset))
                            wait_for(lambda: control.snapshot()["reached_seq"] == 0)
                            self.assertEqual(control.snapshot()["current_seq"], 0)
                    if not offset:
                        tx(sender.mission_item_reached_encode(1))
                        wait_for(lambda: control.snapshot()["state"] == "completed")
                    self.assertFalse(control.snapshot()["execution_uncertain"])
                finally:
                    stop.set()
                    worker.join(timeout=1)
                    self.assertFalse(worker.is_alive())


if __name__ == "__main__":
    unittest.main()
