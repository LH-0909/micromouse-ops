"""Standard-library HTTP API and static frontend hosting."""
from __future__ import annotations
import argparse
import json
import mimetypes
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from .core import validate_map, parse_maze, generate_maze, measure
from .experiments import run_trial
from .roads import solve_road_graph, compare_road_graph
from .devices import Conflict, Gateway
from .flight_plan import plan_drone

ROOT = Path(__file__).resolve().parents[1]
CORE_ALGOS = {'bfs', 'dfs', 'dijkstra', 'manhattan', 'euclidean', 'jump', 'cost'}
# tracemalloc is process-global, so serialize measured requests.
MEASUREMENT_LOCK = threading.Lock()
DEVICE = Gateway()
DEVICE_READ = {'device/ports', 'device/status', 'device/telemetry', 'device/mission'}

def dispatch(route, data):
    if route.startswith('device/'):
        return DEVICE.handle(route.removeprefix('device/'), data)
    if route == 'drone/plan':
        return plan_drone(data)
    if route == 'road/solve':
        with MEASUREMENT_LOCK:
            return solve_road_graph(data)
    if route == 'road/compare':
        with MEASUREMENT_LOCK:
            return compare_road_graph(data)
    if route == 'health':
        return {'status': 'ok', 'engine': 'python-live', 'edition': 'delta-world',
                'version': 1, 'algorithms': sorted(CORE_ALGOS),
                'interfaces': ['device', 'drone/plan']}
    if route == 'parse':
        return parse_maze(data['text'])
    if route == 'validate':
        return validate_map(data['map'])
    if route == 'generate':
        return generate_maze(data.get('rows', 20), data.get('cols', 30), data.get('density', .2), data.get('seed', 42), data.get('kind', 'random'), data.get('ensure', True))
    if route in {'solve', 'solve-next'}:
        with MEASUREMENT_LOCK:
            return measure(data['map'], data.get('algo', 'manhattan'), data.get('weight', 1), data.get('weighted', False), True)
    if route == 'race':
        with MEASUREMENT_LOCK:
            return [measure(data['map'], a) for a in ['bfs', 'manhattan', 'euclidean', 'dijkstra']]
    if route in {'trial', 'benchmark'}:
        with MEASUREMENT_LOCK:
            return run_trial(data)
    raise ValueError('Unknown API operation: ' + route)

class PlatformServer(ThreadingHTTPServer):
    # Keep short control requests responsive during bursts of local font and model loads.
    request_queue_size = 128


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_header(self, keyword, value):
        if keyword.lower() == 'content-type' and 'charset=' not in value.lower():
            mime = value.split(';', 1)[0].lower()
            if mime.startswith('text/') or mime in {'application/javascript', 'application/json'}:
                value += '; charset=utf-8'
        super().send_header(keyword, value)

    def end_headers(self):
        # Revalidate UI files when a deployed classroom bundle is updated.
        if not self.path.startswith('/api/') and self.path.split('?')[0].endswith(('/', '.html', '.js', '.css')):
            self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
        super().end_headers()

    def send_json(self, value, status=200):
        body = json.dumps(value, ensure_ascii=False, allow_nan=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def _local_request(self):
        # Reject rebinding hosts, foreign origins and opaque cross-site browser requests.
        host = self.headers.get('Host', '').lower()
        allowed = {f'{name}:{self.server.server_port}' for name in ('127.0.0.1', 'localhost')}
        if self.server.server_port == 80:
            allowed.update(('localhost', '127.0.0.1'))
        return (host in allowed and self.headers.get('Origin', 'http://' + host) == 'http://' + host
                and self.headers.get('Sec-Fetch-Site') not in ('cross-site', 'same-site'))

    def do_GET(self):
        route = self.path.split('?')[0].removeprefix('/api/')
        if route in DEVICE_READ and not self._local_request():
            self.send_json({'error': 'Local origin required'}, 403)
        elif route == 'health' or route in DEVICE_READ:
            self.send_json(dispatch(route, {}))
        elif route.startswith('device/') or route == 'drone/plan':
            self.send_json({'error': 'POST required'}, 405)
        else:
            super().do_GET()

    def do_POST(self):
        try:
            if not self.path.startswith('/api/'):
                return self.send_json({'error': 'Unknown endpoint'}, 404)
            route = self.path.split('?')[0].removeprefix('/api/')
            length = int(self.headers.get('Content-Length', 0))
            if length < 0 or length > 12_000_000:
                raise ValueError('Request body must be 1..12,000,000 bytes')
            body = self.rfile.read(length)
            if route.startswith('device/') or route == 'drone/plan':
                if not self._local_request():
                    return self.send_json({'error': 'Local origin required'}, 403)
                if self.headers.get_content_type() != 'application/json':
                    return self.send_json({'error': 'Use application/json'}, 415)
                if route in DEVICE_READ:
                    return self.send_json({'error': 'GET required'}, 405)
            if not body or len(body) != length:
                raise ValueError('Request body must be 1..12,000,000 bytes')
            data = json.loads(body)
            if not isinstance(data, dict):
                raise ValueError('JSON body must be an object')
            result = dispatch(route, data)
            self.send_json(result)
        except Conflict as exc:
            self.send_json({'error': str(exc)}, 409)
        except RuntimeError as exc:
            self.send_json({'error': str(exc)}, 503)
        except (ValueError, KeyError, TypeError, OverflowError, RecursionError) as exc:
            self.send_json({'error': str(exc)}, 400)
        except Exception as exc:
            import traceback
            traceback.print_exc()
            self.send_json({'error': 'Python engine error: ' + str(exc)}, 500)

    def log_message(self, fmt, *args):
        if self.path.split('?')[0] in ('/api/device/status', '/api/device/telemetry'):
            return
        print('[HTTP] ' + fmt % args, flush=True)


def main():
    parser = argparse.ArgumentParser(description='Micromouse Delta World')
    parser.add_argument('--port', type=int, default=4190)
    parser.add_argument('--open', action='store_true', help='Open the experiment platform in your browser')
    args = parser.parse_args()
    mimetypes.add_type('text/javascript', '.js')
    mimetypes.add_type('text/javascript', '.mjs')
    server = PlatformServer(('127.0.0.1', args.port), Handler)
    url = f'http://127.0.0.1:{server.server_port}/index.html'
    print(f'Micromouse Delta World: {url}', flush=True)
    if args.open:
        threading.Timer(.5, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        DEVICE.shutdown()
        server.server_close()
