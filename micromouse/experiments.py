"""Reproducible trials: fresh measured solving, no prerecorded result reuse."""
from __future__ import annotations
import hashlib
import json
import platform
import statistics
import sys
from datetime import datetime, timezone
from .core import generate_maze, validate_map, measure

SUPPORTED = {'bfs', 'dfs', 'dijkstra', 'manhattan', 'euclidean', 'jump', 'cost'}

def map_hash(m):
    return hashlib.sha256(json.dumps(m, sort_keys=True, separators=(',', ':')).encode()).hexdigest()

def summarize(runs, algos):
    result = []
    for algo in algos:
        rows = [r for r in runs if r['algo'] == algo]
        success = [r for r in rows if r['found']]
        item = {'algo': algo, 'samples': len(rows), 'found': len(success) / len(rows)}
        for key in ['ms', 'kb', 'expanded']:
            item[key] = statistics.mean(r[key] for r in rows)
        for key in ['length', 'geometry', 'cost']:
            values = [r[key] for r in success if r.get(key) is not None]
            item[key] = statistics.mean(values) if values else None
        times = [r['ms'] for r in rows]
        item.update(median=statistics.median(times), min_ms=min(times), max_ms=max(times), stdev_ms=statistics.stdev(times) if len(times) > 1 else 0)
        result.append(item)
    return result

def run_trial(config):
    size = int(config.get('size', 20))
    n = int(config.get('n', 3))
    density = float(config.get('density', .2))
    seed = int(config.get('seed', 42))
    scenario = config.get('scenario', config.get('kind', 'random'))
    ensure = bool(config.get('ensure', True))
    algos = list(dict.fromkeys(config.get('algos', ['bfs', 'manhattan', 'euclidean', 'dijkstra'])))
    if not 1 <= n <= 10 or not 1 <= size <= 500 or not 0 <= density <= .9:
        raise ValueError('Trials: n=1..10, size=1..500, density=0..0.9')
    if not algos or any(a not in SUPPORTED for a in algos):
        raise ValueError('Python trials support BFS, DFS, Dijkstra, two A*, jump and cost. JPS/Theta* stay in the browser module.')
    if scenario not in {'random', 'editor', 'corridor', 'open', 'arena'}:
        raise ValueError('Unknown trial scenario')
    cfg = {'size': size, 'n': n, 'density': density, 'seed': seed, 'scenario': scenario, 'ensure': ensure, 'algos': algos}
    runs = []
    for i in range(n):
        m = validate_map(config['map']) if scenario == 'editor' else generate_maze(size, size, density, seed+i, scenario, ensure)
        digest = map_hash(m)
        order = algos[i % len(algos):] + algos[:i % len(algos)]
        for position, algo in enumerate(order):
            r = measure(m, algo, trace=False)
            for key in ['path', 'events', 'visited']:
                r.pop(key, None)
            r.update(run=i+1, seed=seed+i if scenario != 'editor' else None, size=f"{m['rows']}x{m['cols']}", rows=m['rows'], cols=m['cols'], requested_density=density, actual_density=sum(map(sum,m['grid']))/(m['rows']*m['cols']), map_sha256=digest, order=position+1)
            runs.append(r)
    return {'config': cfg, 'runs': runs, 'summary': summarize(runs, algos), 'engine': 'python-live', 'environment': {'python': sys.version, 'platform': platform.platform(), 'processor': platform.processor(), 'timestamp_utc': datetime.now(timezone.utc).isoformat()}, 'measurement': {'time': 'perf_counter_ns; solving without trace; excludes generation, transport, rendering', 'memory': 'separate tracemalloc run; peak Python allocations, not total process RSS', 'order': 'algorithm order rotated by map', 'solvability': 'ensure=True carves a monotone path; density is a target, actual density recorded'}}
