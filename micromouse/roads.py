"""Validated, directed GCJ-02 road routing using only the standard library.

Distances are metres, times are seconds, and missing speeds default to 50 km/h.
Explicit seconds take precedence over speed; congestion multiplies travel time
only, with request-level values overriding the corresponding edge value.
"""

from collections import deque
import heapq
import math
from time import perf_counter_ns
import tracemalloc

from .core import _MEASURE_LOCK

__all__ = ["solve_road_graph", "compare_road_graph"]
_ALGORITHMS = ("bfs", "dfs", "dijkstra", "astar")
_SOURCE = "python-road-live"


def _number(value, name, positive=True):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(name + " must be a finite number")
    try:
        value = float(value)
    except (OverflowError, ValueError) as exc:
        raise ValueError(name + " must be finite") from exc
    if not math.isfinite(value) or (positive and value <= 0):
        raise ValueError(name + " must be finite" + (" and positive" if positive else ""))
    return value


def _identifier(value, name):
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise ValueError(name + " must be a string or integer")
    if value == "":
        raise ValueError(name + " must not be empty")
    return value


def _coordinate(value, name):
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise ValueError(name + " must be [longitude, latitude]")
    lng, lat = (_number(v, name, False) for v in value)
    if not -180 <= lng <= 180 or not -90 <= lat <= 90:
        raise ValueError(name + " longitude/latitude out of range")
    return (lng, lat)


def _haversine(a, b):
    lng1, lat1, lng2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2
    h += math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 12_742_000 * math.asin(math.sqrt(min(1.0, max(0.0, h))))


def _prepare(data):
    if not isinstance(data, dict) or not isinstance(data.get("graph"), dict):
        raise ValueError("data.graph must be an object")
    graph = data["graph"]
    if graph.get("coordinateSystem") != "GCJ-02":
        raise ValueError("graph.coordinateSystem must be GCJ-02")
    raw_nodes, raw_edges = graph.get("nodes"), graph.get("edges")
    if not isinstance(raw_nodes, list) or not 1 <= len(raw_nodes) <= 20_000:
        raise ValueError("graph.nodes must contain 1..20000 nodes")
    if not isinstance(raw_edges, list) or len(raw_edges) > 80_000:
        raise ValueError("graph.edges must contain at most 80000 edges")
    nodes = {}
    for item in raw_nodes:
        if not isinstance(item, dict):
            raise ValueError("node must be an object")
        node = _identifier(item.get("id"), "node.id")
        if node in nodes:
            raise ValueError("duplicate node id: " + str(node))
        nodes[node] = _coordinate([item.get("lng"), item.get("lat")], "node")
    algorithm, metric = data.get("algorithm", "astar"), data.get("metric", "distance")
    if algorithm not in _ALGORITHMS:
        raise ValueError("algorithm must be bfs, dfs, dijkstra or astar")
    if metric not in ("distance", "time"):
        raise ValueError("metric must be distance or time")
    blocked = data.get("blocked", [])
    if not isinstance(blocked, list):
        raise ValueError("blocked must be an array of edge ids")
    blocked = {_identifier(edge, "blocked edge id") for edge in blocked}
    congestion = data.get("congestion", {})
    if not isinstance(congestion, dict):
        raise ValueError("congestion must be an object")
    for key, multiplier in congestion.items():
        _identifier(key, "congestion edge id")
        if _number(multiplier, "congestion") < 1:
            raise ValueError("congestion must be at least 1")
    adjacency = {node: [] for node in nodes}
    edges = {}
    minimum_ratio = math.inf
    for item in raw_edges:
        if not isinstance(item, dict):
            raise ValueError("edge must be an object")
        edge_id = _identifier(item.get("id"), "edge.id")
        if edge_id in edges:
            raise ValueError("duplicate edge id: " + str(edge_id))
        u = _identifier(item.get("from"), "edge.from")
        v = _identifier(item.get("to"), "edge.to")
        if u not in nodes or v not in nodes:
            raise ValueError("edge endpoint does not exist")
        directed = item.get("directed", True)
        if not isinstance(directed, bool):
            raise ValueError("edge.directed must be boolean")
        distance = _number(item.get("distance"), "edge.distance")
        geodesic = _haversine(nodes[u], nodes[v])
        if distance < geodesic:
            raise ValueError("edge.distance must be at least its haversine distance")
        speed = _number(item.get("speedKph", 50), "edge.speedKph")
        seconds = (_number(item["seconds"], "edge.seconds") if "seconds" in item
                   else _number(distance / speed * 3.6, "computed seconds"))
        edge_congestion = _number(item.get("congestion", 1), "edge.congestion")
        if edge_congestion < 1:
            raise ValueError("edge.congestion must be at least 1")
        # JSON object keys are strings, including when an edge id is numeric.
        multiplier = congestion.get(edge_id, congestion.get(str(edge_id), edge_congestion))
        seconds = _number(seconds * multiplier, "congested seconds")
        edges[edge_id] = (distance, seconds)
        if edge_id not in blocked:
            adjacency[u].append((v, edge_id))
            if not directed:
                adjacency[v].append((u, edge_id))
            if geodesic > 0:
                minimum_ratio = min(minimum_ratio, seconds / geodesic)
    if blocked - edges.keys():
        raise ValueError("blocked contains an unknown edge id")
    string_edge_ids = {str(edge_id) for edge_id in edges}
    if any(key not in edges and str(key) not in string_edge_ids for key in congestion):
        raise ValueError("congestion contains an unknown edge id")
    endpoints, snap = {}, {}
    for name in ("start", "goal"):
        endpoint = data.get(name)
        if isinstance(endpoint, (list, tuple)):
            coord = _coordinate(endpoint, name)
            node = min(nodes, key=lambda n: _haversine(coord, nodes[n]))
            snap[name] = _haversine(coord, nodes[node])
            if snap[name] > 1500:
                raise ValueError(name + " is more than 1500 metres from the road graph")
        else:
            node = _identifier(endpoint, name)
            if node not in nodes:
                raise ValueError(name + " node does not exist")
            snap[name] = 0.0
        endpoints[name] = node
    ratio = minimum_ratio if math.isfinite(minimum_ratio) else 0.0
    return nodes, edges, adjacency, endpoints, snap, algorithm, metric, ratio


def _search(prepared):
    nodes, edges, adjacency, endpoints, snap, algorithm, metric, ratio = prepared
    start, goal = endpoints["start"], endpoints["goal"]
    parents = {start: None}
    visited = []
    expanded = 0
    found = False
    cost_index = 0 if metric == "distance" else 1

    def heuristic(node):
        return _haversine(nodes[node], nodes[goal]) * (1 if metric == "distance" else ratio)

    if algorithm in ("bfs", "dfs"):
        frontier = deque([start])
        while frontier:
            node = frontier.popleft() if algorithm == "bfs" else frontier.pop()
            expanded += 1
            if len(visited) < 3000:
                visited.append(list(nodes[node]))
            if node == goal:
                found = True
                break
            neighbors = adjacency[node] if algorithm == "bfs" else reversed(adjacency[node])
            for neighbor, edge_id in neighbors:
                if neighbor not in parents:
                    parents[neighbor] = (node, edge_id)
                    frontier.append(neighbor)
    else:
        costs = {start: 0.0}
        serial = 0
        frontier = [(heuristic(start) if algorithm == "astar" else 0.0, serial, 0.0, start)]
        while frontier:
            _, _, cost, node = heapq.heappop(frontier)
            if cost != costs[node]:
                continue
            expanded += 1
            if len(visited) < 3000:
                visited.append(list(nodes[node]))
            if node == goal:
                found = True
                break
            for neighbor, edge_id in adjacency[node]:
                candidate = cost + edges[edge_id][cost_index]
                if not math.isfinite(candidate):
                    raise ValueError("path cost exceeds finite numeric range")
                if candidate < costs.get(neighbor, math.inf):
                    costs[neighbor] = candidate
                    parents[neighbor] = (node, edge_id)
                    serial += 1
                    priority = candidate + (heuristic(neighbor) if algorithm == "astar" else 0)
                    if not math.isfinite(priority):
                        raise ValueError("A* priority exceeds finite numeric range")
                    heapq.heappush(frontier, (priority, serial, candidate, neighbor))
    path, edge_ids = [], []
    if found:
        node = goal
        while node != start:
            path.append(node)
            node, edge_id = parents[node]
            edge_ids.append(edge_id)
        path.append(start)
        path.reverse()
        edge_ids.reverse()
    distance = sum(edges[e][0] for e in edge_ids)
    seconds = sum(edges[e][1] for e in edge_ids)
    if not math.isfinite(distance) or not math.isfinite(seconds):
        raise ValueError("route totals exceed finite numeric range")
    return {"found": found, "path": path, "edge_ids": edge_ids,
            "coordinates": [list(nodes[n]) for n in path],
            "distance": distance, "seconds": seconds,
            "cost": (distance if metric == "distance" else seconds) if found else None,
            "expanded": expanded, "algorithm": algorithm, "metric": metric,
            "objective": {"bfs": "edge-count", "dfs": "feasible"}.get(algorithm, metric),
            "weighted_optimal": algorithm in ("dijkstra", "astar"),
            "source": _SOURCE, "snap": dict(snap), "visited_coordinates": visited,
            "heuristic": {"type": ("haversine" if metric == "distance" else "haversine-time-lower-bound")
                          if algorithm == "astar" else "none",
                          "seconds_per_meter": ratio if metric == "time" else None,
                          "description": ("Great-circle distance in metres; validated edge distances dominate it."
                                          if metric == "distance" else
                                          "Great-circle distance times the minimum usable edge seconds/geodesic ratio; "
                                          "explicit seconds and congestion are included.")}}


def solve_road_graph(data):
    """Validate first, then measure separate timing and allocation search runs.

    Invalid input raises ValueError. An unreachable goal has empty paths,
    zero route totals and null cost. Validation and snapping are not timed.
    """
    prepared = _prepare(data)
    with _MEASURE_LOCK:
        started = perf_counter_ns()
        result = _search(prepared)
        result["ms"] = (perf_counter_ns() - started) / 1_000_000
        owns_trace = not tracemalloc.is_tracing()
        if owns_trace:
            tracemalloc.start()
        baseline, _ = tracemalloc.get_traced_memory()
        tracemalloc.reset_peak()
        try:
            _search(prepared)
            _, peak = tracemalloc.get_traced_memory()
            result["kb"] = max(0, peak - baseline) / 1024
        finally:
            if owns_trace:
                tracemalloc.stop()
    return result


def compare_road_graph(data):
    """Run the four algorithms independently on the same immutable input."""
    if not isinstance(data, dict):
        raise ValueError("data must be an object")
    return {"results": [solve_road_graph(dict(data, algorithm=algorithm))
                        for algorithm in _ALGORITHMS], "source": _SOURCE}
