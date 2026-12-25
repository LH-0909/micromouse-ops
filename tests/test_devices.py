"""Robot gateway tests. All transports are in-process fakes or loopback sockets."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import json
import queue
import socket
import threading
import time
import unittest
from unittest.mock import Mock, patch

from micromouse import robot_io, service
from micromouse.devices import Conflict, Gateway, prepare_route


MAZE = {"grid": [[0, 0, 0], [0, 1, 0], [0, 0, 0]], "start": [0, 0], "goal": [2, 2]}
ROUTE = {"map": MAZE, "path": [0, 1, 2, 5, 8], "heading": "N", "cell_mm": 135}


def wait_for(predicate, timeout=2):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(.01)
    raise AssertionError("Timed out waiting for gateway state")


class RouteTests(unittest.TestCase):
    def test_preview_preserves_coordinates_and_uses_absolute_directions(self):
        route = prepare_route(ROUTE)
        self.assertEqual(route["path"], [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]])
        self.assertEqual(route["moves"], "EESS")
        back = {"map": dict(MAZE, start=[2, 2], goal=[0, 0]), "path": route["path"][::-1]}
        self.assertEqual(prepare_route(back)["moves"], "NNWW")
        computed = prepare_route({"map": MAZE, "algo": "bfs"})
        self.assertEqual((computed["source"], len(computed["moves"])), ("bfs", 4))
        self.assertEqual((computed["cell_mm"], computed["heading"]), (180, "E"))

    def test_invalid_or_unreachable_paths_are_rejected_before_upload(self):
        for extra in ({"heading": "X"}, {"cell_mm": True}, {"cell_mm": 19}, {"cell_mm": 1001},
                      {"path": [0, 1, 4, 5, 8]}, {"path": [0, 2, 5, 8]}, {"path": [0, 1, 2, 8]},
                      {"path": [0, 1, 2, 5]}, {"path": [0, 1, 2, 5, 9]}, {"path": [False, 1, 2, 5, 8]},
                      {"path": [0, 1] * 1025}, {"path": []}):
            with self.subTest(field=next(iter(extra))), self.assertRaises(ValueError):
                prepare_route(dict(ROUTE, **extra))
        with self.assertRaises(ValueError):
            prepare_route({"map": {"grid": [[0, 1, 0]]}})


class FakeBoard:
    """Record wire commands. Tests decide when telemetry or delayed ACKs arrive."""
    def __init__(self):
        self.inbox = queue.Queue()
        self.sent = []
        self.hold = set()
        self.reject = set()
        self.closed = False

    def send(self, packet):
        self.sent.append(packet)
        cmd = packet["cmd"]
        if cmd != "ping" and cmd not in self.hold:
            self.ack(packet, ok=cmd not in self.reject)

    def ack(self, packet, **changes):
        reply = {"type": "ack", "session": packet["session"], "id": packet["id"],
                 "ok": True, "error": "refused by board", "device": "test board", "simulated": True}
        self.inbox.put(dict(reply, **changes))

    def command(self, cmd):
        return next((p for p in reversed(self.sent) if p["cmd"] == cmd), None)

    def sample(self, **changes):
        upload = self.command("upload")
        frame = {"type": "telemetry", "session": self.sent[0]["session"],
                 "mission": upload["id"] if upload else 0, "step": 0, "state": "ready",
                 "position": [0, 0], "encoders": [1, 2], "imu": [0, 1, 90],
                 "ranges_mm": [90, 350, 90], "battery_v": 4.1}
        self.inbox.put(dict(frame, **changes))

    def read(self):
        try:
            return self.inbox.get(timeout=.02)
        except queue.Empty:
            return None

    def close(self):
        self.closed = True


class GatewayTests(unittest.TestCase):
    def setUp(self):
        self.board = FakeBoard()
        self.gateway = Gateway(lambda data: self.board)
        self.addCleanup(self.gateway.shutdown)

    def upload(self, ready=True):
        self.gateway.handle("connect", {"mode": "tcp"})
        result = self.gateway.handle("upload", ROUTE)
        wire = self.board.command("upload")
        self.assertEqual((wire["start"], wire["heading"], wire["cell_mm"], wire["moves"]),
                         ([0, 0], "N", 135, "EESS"))
        self.assertNotIn("map", wire)
        if ready:
            self.board.sample()
            wait_for(lambda: self.gateway.snapshot()["telemetry"])
        return {"mission_id": result["mission_id"]}

    def test_upload_waits_for_current_telemetry_and_matching_task_id(self):
        mission = self.upload(False)
        self.board.sample(session="other-session", state="error")
        self.board.sample(mission=0, state="error")
        with self.assertRaises(Conflict):
            self.gateway.handle("start", mission)
        self.board.sample()
        wait_for(lambda: self.gateway.snapshot()["telemetry"])
        with self.assertRaises(Conflict):
            self.gateway.handle("start", {"mission_id": "stale"})
        self.assertIsNone(self.board.command("start"))
        self.assertEqual(self.gateway.handle("start", mission)["state"], "running")
        self.board.sample(state="running", step=1, position=[0, 1])
        self.board.sample(state="running", step=1, position=[0, 1], battery_v=4.0)
        wait_for(lambda: self.gateway.snapshot()["telemetry"]["battery_v"] == 4.0)
        detail = self.gateway.handle("telemetry", {})
        self.assertEqual(detail["trajectory"], [{"step": 0, "position": [0, 0]},
                                                {"step": 1, "position": [0, 1]}])
        self.assertEqual(detail["telemetry"]["imu"], [0, 1, 90])
        self.assertTrue(detail["simulated"])
        self.assertEqual(self.gateway.handle("disconnect", {})["state"], "offline")
        self.assertIsNotNone(self.board.command("stop"))

    def test_rejected_upload_does_not_replace_previous_mission(self):
        mission = self.upload()
        self.board.reject.add("upload")
        with self.assertRaisesRegex(Conflict, "refused by board"):
            self.gateway.handle("upload", {"map": MAZE, "path": [0, 3, 6, 7, 8]})
        detail = self.gateway.snapshot(True)
        self.assertEqual(detail["mission_id"], mission["mission_id"])
        self.assertEqual(detail["plan"]["moves"], "EESS")
        self.assertFalse(detail["ack"]["ok"])

    def test_wrong_session_and_wrong_id_do_not_complete_handshake(self):
        self.board.hold.add("hello")
        with ThreadPoolExecutor(1) as pool:
            result = pool.submit(self.gateway.connect, {"mode": "tcp"})
            hello = wait_for(lambda: self.board.command("hello"))
            self.board.ack(hello, session="stale", ok=False)
            self.board.ack(hello, id=hello["id"] + 1, ok=False)
            self.board.ack(hello)
            self.assertEqual(result.result(timeout=2)["state"], "idle")

    def test_stop_preempts_unacknowledged_start_and_ignores_late_ack(self):
        mission = self.upload()
        self.board.hold.update({"start", "stop"})
        with ThreadPoolExecutor(2) as pool:
            start = pool.submit(self.gateway.handle, "start", mission)
            old = wait_for(lambda: self.board.command("start"))
            stop = pool.submit(self.gateway.handle, "stop", {})
            current = wait_for(lambda: self.board.command("stop"))
            self.board.ack(old)
            self.board.ack(current)
            self.assertEqual(stop.result(timeout=2)["state"], "stopped")
            with self.assertRaises(RuntimeError):
                start.result(timeout=2)
        self.assertEqual(self.gateway.snapshot()["ack"]["cmd"], "stop")
        with self.assertRaises(Conflict):
            self.gateway.handle("resume", mission)

    def test_stop_during_planning_discards_late_route(self):
        self.gateway.connect({"mode": "tcp"})
        planning, release = threading.Event(), threading.Event()

        def delayed_route(data):
            planning.set()
            self.assertTrue(release.wait(2))
            return prepare_route(data)

        with patch("micromouse.devices.prepare_route", delayed_route), ThreadPoolExecutor(1) as pool:
            result = pool.submit(self.gateway.handle, "upload", ROUTE)
            self.assertTrue(planning.wait(1))
            self.assertEqual(self.gateway.handle("stop", {})["state"], "stopped")
            release.set()
            with self.assertRaises(Conflict):
                result.result(timeout=2)
        self.assertIsNone(self.board.command("upload"))

    def test_stop_rejection_does_not_report_success(self):
        self.upload()
        self.board.reject.add("stop")
        with self.assertRaises(Conflict):
            self.gateway.handle("stop", {})
        self.assertEqual(self.gateway.snapshot()["state"], "error")
        self.assertFalse(self.gateway.snapshot()["connected"])

    def test_serial_handshake_may_retry_with_the_same_id(self):
        self.board.hold.add("hello")
        with ThreadPoolExecutor(1) as pool:
            result = pool.submit(self.gateway.connect, {"mode": "serial"})
            wait_for(lambda: len(self.board.sent) >= 2)
            self.assertEqual(self.board.sent[0], self.board.sent[1])
            self.board.ack(self.board.sent[1])
            self.assertEqual(result.result(timeout=2)["state"], "idle")

    def test_no_motion_retry_on_timeout(self):
        mission = self.upload()
        self.board.hold.add("start")
        self.gateway.ACK_TIMEOUT = .1
        with self.assertRaises(RuntimeError):
            self.gateway.handle("start", mission)
        self.assertEqual(sum(p["cmd"] == "start" for p in self.board.sent), 1)
        self.assertEqual(self.board.sent[-1]["cmd"], "stop")
        self.assertTrue(self.board.closed)
        self.assertEqual(self.gateway.snapshot()["state"], "error")

    def test_stale_stream_stops_and_closes(self):
        self.gateway.STALE = .15
        self.gateway.connect({"mode": "tcp"})
        wait_for(lambda: self.board.closed)
        self.assertFalse(self.gateway.snapshot()["connected"])
        self.assertIsNotNone(self.board.command("stop"))

    def test_wrong_position_invalid_sensor_or_premature_completion_stops(self):
        for bad in ({"position": [0, 2]}, {"battery_v": float("nan")}, {"encoders": [2]},
                    {"step": 5}, {"state": "completed"}, {"state": "running"},
                    {"state": "ready", "step": 1, "position": [0, 1]}):
            with self.subTest(bad=bad):
                self.board = FakeBoard()
                self.upload()
                previous = self.gateway.snapshot(True)
                self.board.sample(**bad)
                wait_for(lambda: self.board.closed)
                current = self.gateway.snapshot(True)
                self.assertEqual(current["state"], "error")
                self.assertEqual(current["trajectory"], previous["trajectory"])
                self.assertEqual(current["telemetry"], previous["telemetry"])
                self.assertIsNotNone(self.board.command("stop"))

    def test_step_cannot_go_back_or_pollute_the_recorded_track(self):
        mission = self.upload()
        self.gateway.handle("start", mission)
        self.board.sample(state="running", step=1, position=[0, 1])
        wait_for(lambda: self.gateway.snapshot()["telemetry"]["step"] == 1)
        self.board.sample(state="running", step=0, position=[0, 0])
        wait_for(lambda: self.board.closed, timeout=1)
        detail = self.gateway.snapshot(True)
        self.assertEqual(detail["state"], "error")
        self.assertEqual(detail["telemetry"]["step"], 1)
        self.assertEqual([p["step"] for p in detail["trajectory"]], [0, 1])
        self.assertIsNotNone(self.board.command("stop"))


class TransportTests(unittest.TestCase):
    def test_non_private_or_non_literal_addresses_do_not_open_socket(self):
        with patch.object(socket, "create_connection") as connect:
            for host in ("example.org", "192.0.2.2", "::1", "0.0.0.0", None):
                with self.subTest(host=host), self.assertRaises(ValueError):
                    robot_io.open_link({"mode": "tcp", "host": host})
            connect.assert_not_called()

    def test_serial_requires_enumerated_port_and_detects_partial_write(self):
        with patch.object(robot_io, "ports", return_value={"serial_available": True, "ports": []}):
            with self.assertRaises(ValueError):
                robot_io.open_link({"mode": "serial", "port": "COM42"})
        stream = Mock(in_waiting=32)
        stream.read.return_value = b'\xff boot log\n{"type":"ack"}\n'
        link = robot_io.LineLink(stream)
        self.assertIsNone(link.read())
        self.assertEqual(link.read(), {"type": "ack"})
        stream.write.return_value = 1
        with self.assertRaises(OSError):
            link.send({"cmd": "hello"})

    def test_tcp_split_and_coalesced_frames_then_disconnect(self):
        with socket.socket() as server:
            server.bind(("127.0.0.1", 0))
            server.listen(1)
            server.settimeout(2)
            with patch.object(robot_io, "TCP_PORT", server.getsockname()[1]):
                link = robot_io.open_link({"mode": "tcp", "host": "127.0.0.1"})
            self.addCleanup(link.close)
            peer, _ = server.accept()
            with peer, peer.makefile("rb") as wire:
                peer.settimeout(2)
                link.send({"cmd": "stop", "id": 3})
                self.assertEqual(json.loads(wire.readline()), {"cmd": "stop", "id": 3})
                peer.sendall(b'{"type":"ac')
                self.assertIsNone(link.read())
                peer.sendall(b'k"}\n{"id":2}\n')
                self.assertEqual(wait_for(link.read), {"type": "ack"})
                self.assertEqual(wait_for(link.read), {"id": 2})
            with self.assertRaises(OSError):
                wait_for(link.read)

    def test_tcp_loss_after_handshake_is_reported_to_gateway(self):
        gateway = Gateway()
        self.addCleanup(gateway.shutdown)
        with socket.socket() as server, ThreadPoolExecutor(1) as pool:
            server.bind(("127.0.0.1", 0))
            server.listen(1)
            server.settimeout(2)
            with patch.object(robot_io, "TCP_PORT", server.getsockname()[1]):
                result = pool.submit(gateway.connect, {"mode": "tcp", "host": "127.0.0.1"})
                peer, _ = server.accept()
            with peer, peer.makefile("rb") as wire:
                peer.settimeout(2)
                hello = json.loads(wire.readline())
                self.assertEqual(hello["cmd"], "hello")
                ack = {"type": "ack", "id": hello["id"], "session": hello["session"], "ok": True}
                peer.sendall(json.dumps(ack).encode() + b"\n")
                self.assertTrue(result.result(timeout=2)["connected"])
            wait_for(lambda: not gateway.snapshot()["connected"])
            self.assertEqual(gateway.snapshot()["state"], "error")
            self.assertTrue(gateway.snapshot()["error"])

    def test_oversize_unterminated_frame_is_rejected(self):
        stream = Mock()
        stream.recv.side_effect = [b"x" * 4096, b"y"]
        link = robot_io.LineLink(stream, tcp=True)
        self.assertIsNone(link.read())
        with self.assertRaises(OSError):
            link.read()


class DeviceHTTPTests(unittest.TestCase):
    def setUp(self):
        class QuietHandler(service.Handler):
            def log_message(self, fmt, *args):
                pass

        self.device = Gateway()
        isolated = patch.object(service, "DEVICE", self.device)
        isolated.start()
        self.addCleanup(isolated.stop)
        self.addCleanup(self.device.shutdown)
        server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.port = server.server_port
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, args=(.02,), daemon=True).start()
        self.addCleanup(server.shutdown)

    def call(self, action, payload=None, expected=200, **headers):
        request = HTTPConnection("127.0.0.1", self.port, timeout=3)
        method = "GET" if payload is None else "POST"
        body = None if payload is None else json.dumps(payload).encode()
        headers.setdefault("Content-Type", "application/json")
        try:
            request.request(method, "/api/device/" + action, body, headers)
            response = request.getresponse()
            result = json.loads(response.read())
            self.assertEqual(response.status, expected, result)
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            if expected != 200:
                self.assertIn("error", result)
            return result
        finally:
            request.close()

    def test_local_only_json_methods_and_error_codes(self):
        self.call("status", expected=403, Origin="http://example.org")
        self.call("connect", {"mode": "demo"}, 403, Host="example.org")
        self.call("connect", {"mode": "demo"}, 403, **{"Sec-Fetch-Site": "cross-site"})
        self.call("connect", {"mode": "demo"}, 415, **{"Content-Type": "text/plain"})
        self.call("connect", expected=405)
        self.call("status", {}, 405)
        self.call("connect", [], 400)
        self.call("preview", {"map": MAZE, "path": [0, 8]}, 400)
        self.call("start", {}, 409)
        self.device.factory = Mock(side_effect=OSError("no link"))
        self.call("connect", {"mode": "tcp"}, 503)
        self.assertFalse(self.call("status")["connected"])

    def test_demo_lifecycle_over_http(self):
        with patch("micromouse.devices.ports", return_value={"serial_available": False, "ports": []}):
            self.assertEqual(self.call("ports")["ports"], [])
        self.assertEqual(self.call("preview", ROUTE)["moves"], "EESS")
        self.assertTrue(self.call("connect", {"mode": "demo"})["simulated"])
        self.call("connect", {"mode": "demo"}, 409)
        plan = self.call("upload", ROUTE)
        mission = {"mission_id": plan["mission_id"]}
        wait_for(lambda: self.call("status")["telemetry"])
        self.assertEqual(self.call("start", mission)["state"], "running")
        self.assertEqual(self.call("pause", mission)["state"], "paused")
        self.call("upload", ROUTE, 409)
        self.assertEqual(self.call("resume", mission)["state"], "running")
        wait_for(lambda: self.call("status")["state"] == "completed", timeout=4)
        result = self.call("telemetry")
        self.assertEqual(result["telemetry"]["step"], 4)
        self.assertEqual(result["trajectory"][-1]["position"], [2, 2])
        self.assertEqual(self.call("mission")["plan"]["moves"], "EESS")
        self.call("upload", ROUTE)
        self.call("start", mission, 409)
        self.assertEqual(self.call("stop", {})["state"], "stopped")
        self.assertFalse(self.call("disconnect", {})["connected"])


if __name__ == "__main__":
    unittest.main()
