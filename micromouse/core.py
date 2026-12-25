"""Four-neighbour maze algorithms and independently measured live metrics.

Costs are paid on entering a cell (the start is free). ``jump`` is explicitly
an equivalent ordinary Manhattan A*, not JPS. ``cost`` enables cell-cost A*.
``jps`` and ``theta`` are deliberately unsupported by this backend.
"""

from collections import deque
import heapq
import json
import math
import random
import re
import threading
from time import perf_counter_ns
import tracemalloc


_MEASURE_LOCK = threading.Lock()


def _dimension(value, name):
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 500:
        raise ValueError(name + " must be an integer in 1..500")
    return value


def _number(value, name, minimum=0):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(name + " must be a finite nonnegative number")
    if not math.isfinite(value) or value < minimum:
        raise ValueError(name + " must be a finite nonnegative number")
    return value


def validate_map(m):
    """Return a copied, normalized map; reject malformed grids and endpoints."""
    if not isinstance(m, dict):
        raise ValueError("map must be an object")
    grid = m.get("grid")
    if not isinstance(grid, (list, tuple)):
        raise ValueError("grid must be a rectangular array")
    rows = _dimension(len(grid), "rows")
    if not isinstance(grid[0], (list, tuple)):
        raise ValueError("grid rows must be arrays")
    cols = _dimension(len(grid[0]), "cols")
    normalized = []
    for row in grid:
        if not isinstance(row, (list, tuple)) or len(row) != cols:
            raise ValueError("grid must be rectangular")
        if any(type(x) is not int or x not in (0, 1) for x in row):
            raise ValueError("grid cells must be integer 0 or 1")
        normalized.append(list(row))
    for key, expected in (("rows", rows), ("cols", cols)):
        if key in m and (type(m[key]) is not int or m[key] != expected):
            raise ValueError(key + " does not match grid")
    result = dict(m, grid=normalized, rows=rows, cols=cols)
    for key, default in (("start", [0, 0]), ("goal", [rows - 1, cols - 1])):
        p = m.get(key, default)
        if (not isinstance(p, (list, tuple)) or len(p) != 2
                or any(type(x) is not int for x in p)):
            raise ValueError(key + " must be [row, col] integers")
        r, c = p
        if not (0 <= r < rows and 0 <= c < cols) or normalized[r][c]:
            raise ValueError(key + " must be inside a traversable cell")
        result[key] = list(p)
    if "costs" in m:
        costs = m["costs"]
        if not isinstance(costs, (list, tuple)) or len(costs) != rows:
            raise ValueError("costs must have the same shape as grid")
        copied = []
        for row in costs:
            if not isinstance(row, (list, tuple)) or len(row) != cols:
                raise ValueError("costs must have the same shape as grid")
            copied.append([_number(x, "cell cost") for x in row])
        result["costs"] = copied
    return result


def parse_maze(text):
    """Parse JSON or rows/cols text, with optional header and endpoint lines.

    Text accepts ``3 4``, ``rows cols`` followed by ``3 4``, or
    ``rows 3 cols 4``. Blank lines and # comments are ignored. Exactly zero
    or two endpoint lines follow the grid; coordinates are zero based.
    """
    if not isinstance(text, str) or not text.strip():
        raise ValueError("maze text is empty")
    text = text.lstrip("\ufeff").strip()
    if text.startswith(("{", "[")):
        try:
            obj = json.loads(text)
        except (ValueError, TypeError) as exc:
            raise ValueError("invalid maze JSON: " + str(exc)) from exc
        return validate_map({"grid": obj} if isinstance(obj, list) else obj)
    lines = [x.split("#", 1)[0].strip() for x in text.splitlines()]
    lines = [x for x in lines if x]
    if re.fullmatch(r"rows\s+cols", lines[0], re.I):
        lines.pop(0)
    if not lines:
        raise ValueError("missing dimensions")
    header = re.sub(r"\b(rows|cols)\b\s*[:=]?", "", lines.pop(0), flags=re.I)
    try:
        dimensions = [int(x) for x in re.split(r"[\s,]+", header.strip())]
        if len(dimensions) != 2:
            raise ValueError()
        rows, cols = dimensions
        _dimension(rows, "rows")
        _dimension(cols, "cols")
        if len(lines) not in (rows, rows + 2):
            raise ValueError("expected grid and optionally two endpoint lines")
        grid = []
        for line in lines[:rows]:
            tokens = re.split(r"[\s,]+", line)
            if len(tokens) == 1 and cols > 1 and len(tokens[0]) == cols:
                tokens = list(tokens[0])
            row = [int(x) for x in tokens]
            if len(row) != cols:
                raise ValueError("grid width does not match cols")
            grid.append(row)
        m = {"grid": grid, "rows": rows, "cols": cols}
        if len(lines) == rows + 2:
            for key, line in zip(("start", "goal"), lines[rows:]):
                line = re.sub(r"^(start|goal)\s*[:=]?\s*", "", line, flags=re.I)
                m[key] = [int(x) for x in re.split(r"[\s,]+", line)]
        return validate_map(m)
    except (ValueError, OverflowError) as exc:
        raise ValueError("invalid maze text: " + str(exc)) from exc


def generate_maze(rows, cols, density, seed, kind="random", ensure=True):
    """Generate a deterministic seeded map in dimensions 1..500."""
    rows, cols = _dimension(rows, "rows"), _dimension(cols, "cols")
    density = _number(density, "density")
    if density > 1:
        raise ValueError("density must be in 0..1")
    kind = {"随机": "random", "长廊": "corridor"}.get(kind, kind)
    if kind not in ("random", "corridor", "open", "arena"):
        raise ValueError("unknown maze kind: " + str(kind))
    try:
        rng = random.Random(seed)
    except TypeError as exc:
        raise ValueError("unsupported random seed") from exc
    grid = [[0] * cols for _ in range(rows)]
    goal = [rows - 1, cols - 1]
    if kind == "corridor":
        grid = [[1] * cols for _ in range(rows)]
        for r in range(0, rows, 2):
            grid[r] = [0] * cols
            end = cols - 1 if (r // 2) % 2 == 0 else 0
            goal = [r, end]
            if r + 1 < rows:
                grid[r + 1][end] = 0
    elif kind != "open":
        grid = [[int(rng.random() < density) for _ in range(cols)] for _ in range(rows)]
        if kind == "arena":
            for r in range(3, rows - 1, 4):
                for c in range(cols):
                    if c % 5 != 1 and c not in (0, cols - 1):
                        grid[r][c] = 1
        if ensure:
            r = c = 0
            while True:
                grid[r][c] = 0
                if (r, c) == (rows - 1, cols - 1):
                    break
                if r == rows - 1 or (c < cols - 1 and rng.random() < .5):
                    c += 1
                else:
                    r += 1
    grid[0][0] = grid[goal[0]][goal[1]] = 0
    return {"rows": rows, "cols": cols, "grid": grid, "start": [0, 0], "goal": goal}


def _options(algo, weight, weighted, trace_max):
    aliases = {"astar": "manhattan", "a*": "manhattan", "a_star": "manhattan"}
    algo = aliases.get(algo, algo)
    if algo not in ("bfs", "dfs", "dijkstra", "manhattan", "euclidean", "jump", "cost"):
        raise ValueError("unsupported Python algorithm: " + str(algo))
    weight = _number(weight, "weight")
    if weighted and algo in ("bfs", "dfs", "jump"):
        raise ValueError("weighted cells require dijkstra, manhattan, euclidean or cost")
    if type(trace_max) is not int or trace_max < 1:
        raise ValueError("trace_max must be a positive integer")
    return algo, weight, bool(weighted or algo == "cost"), trace_max


def _search(m, algo, weight, weighted, trace, trace_max):
    rows, cols, grid = m["rows"], m["cols"], m["grid"]
    n = rows * cols
    start = m["start"][0] * cols + m["start"][1]
    goal = m["goal"][0] * cols + m["goal"][1]
    costs = m.get("costs") if weighted else None
    scale = min((costs[r][c] for r in range(rows) for c in range(cols) if not grid[r][c]), default=1) if costs else 1
    gr, gc = divmod(goal, cols)

    def heuristic(u):
        if algo in ("bfs", "dfs", "dijkstra"):
            return 0
        r, c = divmod(u, cols)
        return (math.hypot(gr - r, gc - c) if algo == "euclidean" else abs(gr - r) + abs(gc - c)) * scale

    dist = [math.inf] * n
    parents = [-1] * n
    dist[start] = 0
    fringe = deque([start])
    hs = heuristic(start)
    heap = [(weight * hs, hs, 0, start, 0)]
    seq = expanded = 0
    found = False
    events, visited = [], []
    # Adaptive thinning stays bounded even if reopening produces more than n pops.
    stride = 1
    simple = algo in ("bfs", "dfs")
    while fringe if simple else heap:
        if simple:
            u = fringe.pop() if algo == "dfs" else fringe.popleft()
            gu = dist[u]
        else:
            _, _, _, u, gu = heapq.heappop(heap)
            if gu != dist[u]:
                continue
        expanded += 1
        capture = trace and (expanded - 1) % stride == 0
        if capture and len(events) >= trace_max:
            stride *= 2
            events = events[::2]
            visited = visited[::2]
            capture = (expanded - 1) % stride == 0 and len(events) < trace_max
        delta = [] if capture else None
        if u != goal:
            r, c = divmod(u, cols)
            for rr, cc in ((r - 1, c), (r, c + 1), (r + 1, c), (r, c - 1)):
                if not (0 <= rr < rows and 0 <= cc < cols) or grid[rr][cc]:
                    continue
                v = rr * cols + cc
                nd = gu + (costs[rr][cc] if costs else 1)
                if (simple and dist[v] != math.inf) or nd >= dist[v]:
                    continue
                dist[v], parents[v] = nd, u
                hv = heuristic(v)
                if simple:
                    fringe.append(v)
                else:
                    seq += 1
                    heapq.heappush(heap, (nd + weight * hv, hv, seq, v, nd))
                if capture:
                    delta.extend((v, nd, hv))
        if capture:
            events.append([u, gu, heuristic(u), delta])
            visited.append(u)
        if u == goal:
            found = True
            break
    path = []
    if found:
        u = goal
        while u != -1:
            path.append(u)
            u = parents[u]
        path.reverse()
    optimal = algo != "dfs" and (algo in ("bfs", "dijkstra") or weight <= 1)
    return {"algo": algo, "found": found, "path": path,
            "length": len(path) - 1 if found else None,
            "cost": dist[goal] if found else None,
            "geometry": len(path) - 1 if found else None,
            "expanded": expanded, "total_expanded": expanded,
            "events": events, "visited": visited, "weight": weight,
            "weighted": weighted, "optimal": optimal,
            "strategy": "equivalent-manhattan-astar" if algo == "jump" else "cell-cost-astar" if algo == "cost" else algo,
            "trace_stride": stride if trace else 0,
            "trace_sampled": bool(trace and expanded > len(events)),
            "trace_enabled": bool(trace), "trace_max": trace_max,
            "source": "python-live", "ms": None, "kb": None}


def solve(m, algo="manhattan", weight=1, weighted=False, trace=True, *, trace_max=12000):
    """Solve a validated copy; ms measures this search, kb is unmeasured (None).

    Use measure() for independent trace-free timing and memory measurements.
    Optimal is a guarantee for the selected objective, never for DFS or A* w>1.
    """
    m = validate_map(m)
    algo, weight, weighted, trace_max = _options(algo, weight, weighted, trace_max)
    begin = perf_counter_ns()
    result = _search(m, algo, weight, weighted, trace, trace_max)
    result["ms"] = (perf_counter_ns() - begin) / 1_000_000
    result["timing_trace"] = bool(trace)
    return result


def measure(m, algo="manhattan", weight=1, weighted=False, trace=True, *, trace_max=12000):
    """Independently run trace-free time, trace-free peak memory, then trace.

    Validation precedes metrics. tracemalloc is process-wide; internal calls are
    serialized and an already active external tracer is rejected explicitly.
    """
    m = validate_map(m)
    algo, weight, weighted, trace_max = _options(algo, weight, weighted, trace_max)
    with _MEASURE_LOCK:
        if tracemalloc.is_tracing():
            raise RuntimeError("measure requires exclusive tracemalloc ownership")
        begin = perf_counter_ns()
        timed = _search(m, algo, weight, weighted, False, trace_max)
        ms = (perf_counter_ns() - begin) / 1_000_000
        tracemalloc.start()
        try:
            memory_result = _search(m, algo, weight, weighted, False, trace_max)
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        del memory_result
        result = _search(m, algo, weight, weighted, True, trace_max) if trace else timed
    result.update(ms=ms, kb=peak / 1024, source="python-live", timing_trace=False,
                  memory_trace=False, timing_method="perf_counter_ns",
                  memory_method="tracemalloc-peak", measurement_runs=3 if trace else 2)
    return result
