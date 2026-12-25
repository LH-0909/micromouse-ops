"""Serve a short synthetic MAVLink test stream to an ephemeral local receiver."""
import json
import sys
import threading
import time
import socket
from pathlib import Path
from http.server import ThreadingHTTPServer

from pymavlink import mavutil
from pymavlink.dialects.v10 import common as v1
from pymavlink.dialects.v20 import common as v2

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sim.drone_bridge import TelemetryStore, _mavlink_worker, make_handler


def fixture(firmware):
    dialect, code = (v2, 12) if firmware == 'PX4' else (v1, 3)
    link = mavutil.mavlink_connection('udpin:127.0.0.1:0', robust_parsing=True)
    address = link.port.getsockname()
    store = TelemetryStore('udp-test')
    stop = threading.Event()
    sender = dialect.MAVLink(None, srcSystem=19, srcComponent=1)
    with ThreadingHTTPServer(('127.0.0.1', 0), make_handler(store)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        threading.Thread(target=_mavlink_worker, args=(link, store, stop), daemon=True).start()
        print(json.dumps({'port': server.server_port}), flush=True)
        finish = threading.Event()
        threading.Thread(target=lambda: (sys.stdin.readline(), finish.set()), daemon=True).start()
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as tx:
            for n in range(200):
                if finish.is_set():
                    break
                for msg in [sender.heartbeat_encode(2, code, 0, 0, 3),
                            sender.local_position_ned_encode(n * 100, 4, 1, -8.5, 3, 4, 0),
                            sender.attitude_encode(n * 100, 0., 0., 1.5707963, 0., 0., 0.)]:
                    tx.sendto(msg.pack(sender), address)
                time.sleep(.1)
        time.sleep(6)
        stop.set()
        server.shutdown()


if __name__ == '__main__':
    fixture(sys.argv[1])
