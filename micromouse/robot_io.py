"""Bounded newline JSON transports. No connection is opened on import."""
import ipaddress
import json
import queue
import socket
import time

DIRECTIONS = {"N": (-1, 0), "E": (0, 1), "S": (1, 0), "W": (0, -1)}
TCP_PORT = 9412


def ports():
    try:
        from serial.tools import list_ports
    except ImportError:
        return {"serial_available": False, "ports": []}
    return {"serial_available": True, "ports": [
        {"port": p.device, "description": p.description} for p in list_ports.comports()
    ]}


def open_link(data):
    mode = data.get("mode")
    if mode == "demo":
        return Bench()
    if mode == "serial":
        available = ports()
        if not available["serial_available"]:
            raise RuntimeError("当前 Python 未安装 pyserial，请使用项目虚拟环境或安装 sim/requirements.txt。")
        if data.get("port") not in [p["port"] for p in available["ports"]]:
            raise ValueError("请选择枚举列表中的本机串口。")
        import serial
        return LineLink(serial.Serial(data["port"], 115200, timeout=.08, write_timeout=.35))
    if mode == "tcp":
        host = data.get("host")
        if not isinstance(host, str):
            raise ValueError("请输入开发板的局域网 IPv4 地址。")
        ip = ipaddress.IPv4Address(host)
        if not any(ip in ipaddress.ip_network(net) for net in
                   ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.1/32")):
            raise ValueError("仅支持隔离实验网的私有 IPv4 地址或本机回环地址。")
        sock = socket.create_connection((str(ip), TCP_PORT), timeout=2)
        sock.settimeout(.12)
        return LineLink(sock, tcp=True)
    raise ValueError("连接模式应为 demo、serial 或 tcp。")


class LineLink:
    def __init__(self, stream, tcp=False):
        self.stream, self.tcp = stream, tcp
        self.buffer = bytearray()

    def send(self, packet):
        line = json.dumps(packet, separators=(",", ":"), allow_nan=False).encode() + b"\n"
        if self.tcp:
            self.stream.sendall(line)
        elif self.stream.write(line) != len(line):
            raise OSError("串口写入不完整。")

    def read(self):
        if b"\n" not in self.buffer:
            if self.tcp:
                try:
                    chunk = self.stream.recv(4096)
                except socket.timeout:
                    return
                if not chunk:
                    raise OSError("设备关闭了 TCP 连接。")
            else:
                chunk = self.stream.read(max(1, min(self.stream.in_waiting, 4096)))
            self.buffer.extend(chunk)
        end = self.buffer.find(b"\n")
        if end > 4096 or end < 0 and len(self.buffer) > 4096:
            raise OSError("设备数据帧超过 4096 字节。")
        if end < 0:
            return
        line = self.buffer[:end]
        del self.buffer[:end + 1]
        try:
            return json.loads(line)
        except (ValueError, RecursionError):
            # Serial adapters can emit boot logs during reset.
            return

    def close(self):
        self.stream.close()


class Bench:
    """In-process protocol peer with explicitly synthetic sensor readings."""
    def __init__(self):
        self.inbox = queue.Queue()
        self.state, self.session = "idle", None
        self.mission = self.step = 0
        self.position = [0, 0]
        self.moves = ""
        self.tick = self.report = 0

    def send(self, packet):
        if packet["cmd"] != "ping":
            self.inbox.put(packet)

    def read(self):
        try:
            packet = self.inbox.get(timeout=.04)
        except queue.Empty:
            packet = None
        now = time.monotonic()
        if packet:
            cmd = packet["cmd"]
            if cmd == "hello":
                self.session = packet["session"]
            elif cmd == "upload":
                self.position = packet["start"][:]
                self.moves = packet["moves"]
                self.mission, self.step = packet["id"], 0
            self.state = {"hello": "idle", "upload": "ready", "start": "running", "pause": "paused",
                          "resume": "running", "stop": "stopped"}[cmd]
            self.tick, self.report = now, 0
            return {"type": "ack", "session": self.session, "id": packet["id"], "ok": True,
                    "device": "本机协议模拟器", "simulated": True}
        if self.state == "running" and now - self.tick >= .32:
            dr, dc = DIRECTIONS[self.moves[self.step]]
            self.position = [self.position[0]+dr, self.position[1]+dc]
            self.step += 1
            self.tick, self.report = now, 0
            if self.step == len(self.moves):
                self.state = "completed"
        if self.session and now - self.report > .2:
            self.report = now
            heading = self.moves[self.step-1] if self.step else "N"
            return {"type": "telemetry", "session": self.session, "state": self.state,
                    "mission": self.mission, "step": self.step, "position": self.position[:],
                    "encoders": [self.step*360]*2, "imu": [0, 0, 90*"NESW".index(heading)],
                    "ranges_mm": [82, 300, 84], "battery_v": 4.1}

    def close(self):
        pass
