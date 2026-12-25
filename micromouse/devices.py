"""One exclusive robot session per platform, with correlated command acknowledgments."""
from collections import deque
import math
import secrets
from threading import Condition, Thread
from time import monotonic

from .core import solve, validate_map
from .robot_io import DIRECTIONS, open_link, ports


class Conflict(Exception):
    """A command does not match the state of the connected board."""


def prepare_route(data):
    maze = validate_map(data["map"])
    cols = maze["cols"]
    cell, heading = data.get("cell_mm", 180), data.get("heading", "E")
    if type(cell) is not int or not 20 <= cell <= 1000 or heading not in DIRECTIONS:
        raise ValueError("格距应为 20–1000 毫米的整数，起始朝向为 N / E / S / W。")
    if "path" in data:
        path, source = data["path"], "provided"
    else:
        result = solve(maze, data.get("algo", "manhattan"), data.get("weight", 1),
                       data.get("weighted", False), trace=False)
        if not result["found"]:
            raise ValueError("起点与终点不连通，无法下发路线。")
        path, source = result["path"], result["algo"]
    if not isinstance(path, list) or not 2 <= len(path) <= 2049:
        raise ValueError("机器人任务仅接受 1–2048 步的连续路线。")
    positions, moves = [], []
    direction = {v: k for k, v in DIRECTIONS.items()}
    for point in path:
        if type(point) is int:
            r, c = divmod(point, cols)
        elif isinstance(point, list) and len(point) == 2 and all(type(i) is int for i in point):
            r, c = point
        else:
            raise ValueError("路径节点应为整数索引或 [行, 列]。")
        if not (0 <= r < maze["rows"] and 0 <= c < cols) or maze["grid"][r][c]:
            raise ValueError("路线穿墙或超出地图边界。")
        if positions:
            delta = r - positions[-1][0], c - positions[-1][1]
            if delta not in direction:
                raise ValueError("底盘协议仅支持四邻格移动。请使用四邻域算法重算路线。")
            moves.append(direction[delta])
        positions.append([r, c])
    if positions[0] != maze["start"] or positions[-1] != maze["goal"]:
        raise ValueError("路径起终点与地图不一致。")
    return {"start": positions[0], "goal": positions[-1], "heading": heading,
            "cell_mm": cell, "moves": "".join(moves), "path": positions,
            "source": source, "map": {k: maze[k] for k in ("grid", "rows", "cols", "start", "goal")}}


def reading(frame, name, size):
    values = frame.get(name)
    if values is None:
        return None
    if not isinstance(values, list) or len(values) != size or not all(
            type(x) in (float, int) and math.isfinite(x) for x in values):
        raise ValueError("无效传感器字段 " + name)
    return values


class Gateway:
    ACK_TIMEOUT = 1.6
    STALE = 2.0
    AFTER = {"hello": "idle", "upload": "ready", "start": "running",
             "pause": "paused", "resume": "running", "stop": "stopped"}
    BEFORE = {"upload": {"idle", "ready", "completed", "stopped"},
              "start": {"ready"}, "pause": {"running"}, "resume": {"paused"}}

    def __init__(self, factory=open_link):
        self.factory = factory
        self.lock = Condition()
        self.link = self.pending = None
        self.state, self.mode = "offline", None
        self.session, self.device = None, None
        self.seq = self.mission = self.revision = 0
        self.last_frame = self.ack = self.telemetry = self.plan = self.error = None
        self.simulated = False
        self.track = deque(maxlen=4096)

    def _mission_id(self):
        return f"{self.session}-{self.mission}" if self.mission else None

    def snapshot(self, detail=False):
        with self.lock:
            age = None if self.last_frame is None else round(monotonic()-self.last_frame, 3)
            result = {"connected": self.link is not None and self.state != "connecting",
                      "mode": self.mode, "device": self.device, "simulated": self.simulated,
                      "state": self.state, "pending": self.pending and self.pending["cmd"],
                      "mission_id": self._mission_id(), "steps": len(self.plan["moves"]) if self.plan else 0,
                      "age_s": age, "ack": self.ack, "telemetry": self.telemetry, "error": self.error}
            if detail:
                result.update(plan=self.plan, trajectory=list(self.track))
            return result

    def connect(self, data):
        with self.lock:
            if self.link:
                raise Conflict("已有设备连接，请先停止任务并断开。")
            try:
                link = self.factory(data)
            except OSError as exc:
                raise RuntimeError("设备连接失败：" + str(exc)) from exc
            self.link, self.session = link, secrets.token_hex(8)
            self.mode, self.state = data["mode"], "connecting"
            self.seq = self.mission = 0
            self.device = self.error = self.ack = self.telemetry = self.plan = self.last_frame = None
            self.simulated = self.mode == "demo"
            self.track.clear()
            Thread(target=self._read, args=(link,), daemon=True).start()
            return self._command("hello")

    def _write(self, cmd, **fields):
        self.seq += 1
        packet = dict(cmd=cmd, id=self.seq, session=self.session, **fields)
        self.link.send(packet)
        return packet

    def _close(self, reason=None):
        if self.link:
            try:
                if reason:
                    self._write("stop")
            except OSError:
                pass
            try:
                self.link.close()
            except OSError:
                pass
        self.link = self.pending = None
        self.state = "error" if reason else "offline"
        self.error = reason
        self.lock.notify_all()

    def shutdown(self):
        with self.lock:
            self._close("平台已关闭，停止回执未确认。")

    def _command(self, cmd, plan=None):
        self.revision += 1
        fields = {k: plan[k] for k in ("start", "moves", "cell_mm", "heading")} if plan else {}
        try:
            packet = self._write(cmd, **fields)
            pending = self.pending = dict(cmd=cmd, id=packet["id"], plan=plan)
            # A USB reset can discard the initial handshake. Never retry motion commands.
            hello_usb = cmd == "hello" and self.mode == "serial"
            deadline = monotonic() + (4.5 if hello_usb else self.ACK_TIMEOUT)
            while self.pending is pending:
                left = deadline - monotonic()
                if left <= 0:
                    self._close(f"{cmd} 回执超时，已尝试停车，设备状态未知。")
                    break
                self.lock.wait(min(left, .65) if hello_usb else left)
                if self.pending is pending and hello_usb:
                    self.link.send(packet)
        except OSError as exc:
            self._close(f"发送失败，设备状态未知：{exc}")
            raise RuntimeError(self.error) from exc
        if pending.get("rejected"):
            raise Conflict(pending["rejected"])
        if not pending.get("accepted"):
            raise RuntimeError(self.error or "操作被停止或断开打断，请重新查询设备状态。")
        return self.snapshot()

    def handle(self, action, data):
        if action == "ports":
            return ports()
        if action in ("status", "telemetry", "mission"):
            return self.snapshot(action != "status")
        if action == "connect":
            return self.connect(data)
        if action == "preview":
            return prepare_route(data)
        if action not in (*self.BEFORE, "disconnect", "stop"):
            raise ValueError("未知设备操作。")
        with self.lock:
            if action == "disconnect":
                if self.link and (self.state not in ("idle", "stopped", "completed") or self.pending):
                    self._command("stop")
                self._close()
                return self.snapshot()
            if not self.link:
                raise Conflict("设备尚未连接。")
            if action == "stop":
                return self._command(action)
            if self.pending or self.state not in self.BEFORE[action]:
                raise Conflict(f"设备状态 {self.state} 不允许执行 {action}。")
            if action == "upload":
                # Do not hold the I/O lock during expensive map validation and search.
                session, revision = self.session, self.revision
            else:
                if not self.mission or data.get("mission_id") != self._mission_id():
                    raise Conflict("任务编号已失效，请核对设备中的路线。")
                if action in ("start", "resume") and not self.telemetry:
                    raise Conflict("请等待设备返回当前任务的第一帧遥测。")
                return self._command(action)
        plan = prepare_route(data)
        with self.lock:
            if not self.link or self.session != session or self.pending or self.revision != revision:
                raise Conflict("规划期间设备状态发生变化，请重新下发。")
            return self._command("upload", plan)

    def _accept_ack(self, frame):
        p = self.pending
        if not p or type(frame.get("id")) is not int or frame["id"] != p["id"]:
            return
        cmd = p["cmd"]
        self.pending = None
        ok = frame.get("ok") is True
        self.ack = {"id": p["id"], "cmd": cmd, "ok": ok}
        if not ok:
            p["rejected"] = str(frame.get("error") or "设备拒绝操作。")[:160]
            self.error = p["rejected"]
            if cmd in ("hello", "stop"):
                self._close(self.error + " 设备状态未知。")
        else:
            if cmd == "hello":
                self.device = str(frame.get("device") or "MicroMouse")[:64]
                self.simulated = self.mode == "demo" or frame.get("simulated") is True
                self.last_frame = monotonic()
            if cmd == "upload":
                self.mission, self.plan = p["id"], p["plan"]
                self.telemetry = self.last_frame = None
                self.track.clear()
            self.state, self.error = self.AFTER[cmd], None
            p["accepted"] = True
        self.lock.notify_all()

    def _accept_sample(self, f):
        if type(f.get("mission")) is not int or f["mission"] != self.mission:
            return
        state = f.get("state")
        if state not in ("idle", "ready", "running", "paused", "stopped", "completed", "error"):
            raise ValueError("未知设备状态。")
        step = f.get("step")
        count = len(self.plan["moves"]) if self.plan else 0
        if type(step) is not int or not 0 <= step <= count:
            raise ValueError("回传进度越界。")
        position = reading(f, "position", 2)
        sample = {name: reading(f, name, n) for name, n in
                  (("encoders", 2), ("imu", 3), ("ranges_mm", 3))}
        if f.get("battery_v") is not None:
            reading({"v": [f["battery_v"]]}, "v", 1)
        sample.update(step=step, position=position, battery_v=f.get("battery_v"), state=state)
        if (state == "ready" and step != 0) or (self.telemetry and step < self.telemetry["step"]):
            raise ValueError("设备回传进度异常。")
        if self.plan and (not position or any(type(x) is not int for x in position)
                          or position != self.plan["path"][step]):
            raise ValueError("设备回传位置与已下发路径不符。")
        if state == "error":
            raise ValueError(str(f.get("error") or "设备故障。")[:160])
        if state == "completed" and (not count or step != count):
            raise ValueError("设备提前报告完成。")
        if not self.pending:
            if state == "running" and self.state != "running":
                raise ValueError("检测到意外运动。")
            if state != self.state and not (state == "stopped" or
                                           self.state == "running" and state in ("paused", "completed")):
                raise ValueError("设备状态不一致，请检查底盘。")
            self.state = state
        self.telemetry, self.last_frame = sample, monotonic()
        if self.plan and (not self.track or self.track[-1]["step"] != step):
            self.track.append({"step": step, "position": position})

    def _read(self, link):
        ping = last = monotonic()
        try:
            while True:
                frame = link.read()
                with self.lock:
                    if link is not self.link:
                        return
                    now = monotonic()
                    if isinstance(frame, dict) and frame.get("session") == self.session:
                        if frame.get("type") == "ack":
                            self._accept_ack(frame)
                        elif frame.get("type") == "telemetry" and self.state != "connecting":
                            self._accept_sample(frame)
                            if self.last_frame:
                                last = self.last_frame
                    if link is not self.link:
                        return
                    if self.state == "connecting":
                        last = now
                        continue
                    if now - last > self.STALE:
                        raise OSError("遥测中断。")
                    if now - ping >= .4:
                        self._write("ping")
                        ping = now
        except Exception as exc:
            with self.lock:
                if link is self.link:
                    self._close(f"{exc} 已尝试停车，设备状态未知。")
