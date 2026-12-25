"""Road graph correctness, validation and geodesic heuristic regressions."""
import copy
import json
import math
import random
import unittest

from micromouse.roads import compare_road_graph, solve_road_graph


def fixture(**updates):
    data = {"graph": {"coordinateSystem": "GCJ-02", "nodes": [
        {"id": "a", "lng": 120, "lat": 30},
        {"id": "b", "lng": 120.001, "lat": 30},
        {"id": "c", "lng": 120.002, "lat": 30}], "edges": [
        {"id": "ac", "from": "a", "to": "c", "distance": 500, "seconds": 5},
        {"id": "ab", "from": "a", "to": "b", "distance": 100, "seconds": 10},
        {"id": "bc", "from": "b", "to": "c", "distance": 100, "seconds": 10}]},
        "start": "a", "goal": "c"}
    data.update(updates)
    return data


class RoadTests(unittest.TestCase):
    def test_distance_and_time_optima(self):
        for algorithm in ("dijkstra", "astar"):
            distance = solve_road_graph(fixture(algorithm=algorithm))
            self.assertEqual(distance["path"], ["a", "b", "c"])
            self.assertEqual(distance["edge_ids"], ["ab", "bc"])
            self.assertEqual((distance["distance"], distance["seconds"], distance["cost"]), (200, 20, 200))
            timed = solve_road_graph(fixture(algorithm=algorithm, metric="time"))
            self.assertEqual(timed["edge_ids"], ["ac"])
            self.assertEqual(timed["cost"], 5)
            self.assertGreaterEqual(timed["ms"], 0)
            self.assertGreater(timed["kb"], 0)
            self.assertEqual(timed["source"], "python-road-live")
            json.dumps(timed, allow_nan=False)

    def test_directed_by_default_and_explicit_bidirectional(self):
        data = fixture(start="c", goal="a")
        for algorithm in ("bfs", "dfs", "dijkstra", "astar"):
            self.assertFalse(solve_road_graph(dict(data, algorithm=algorithm))["found"])
        data["graph"]["edges"][0]["directed"] = False
        result = solve_road_graph(data)
        self.assertEqual(result["path"], ["c", "a"])
        self.assertEqual(result["edge_ids"], ["ac"])

    def test_closure_and_congestion(self):
        self.assertEqual(solve_road_graph(fixture(blocked=["ab"]))["edge_ids"], ["ac"])
        self.assertFalse(solve_road_graph(fixture(blocked=["ab", "ac"]))["found"])
        data = fixture(metric="time", congestion={"ac": 10})
        self.assertEqual(solve_road_graph(data)["edge_ids"], ["ab", "bc"])
        data["graph"]["edges"][0]["congestion"] = 2
        data["congestion"]["ac"] = 1
        self.assertEqual(solve_road_graph(data)["seconds"], 5)
        del data["congestion"]["ac"]
        self.assertEqual(solve_road_graph(data)["seconds"], 10)

    def test_start_goal_identical_and_unreachable_are_json(self):
        for algorithm in ("bfs", "dfs", "dijkstra", "astar"):
            result = solve_road_graph(fixture(start="a", goal="a", algorithm=algorithm))
            self.assertTrue(result["found"])
            self.assertEqual(result["path"], ["a"])
            self.assertEqual((result["edge_ids"], result["cost"], result["seconds"]), ([], 0, 0))
            missing = solve_road_graph(fixture(start="c", goal="a", algorithm=algorithm))
            self.assertFalse(missing["found"])
            for key in ("path", "edge_ids", "coordinates"):
                self.assertEqual(missing[key], [])
            self.assertIsNone(missing["cost"])
            json.dumps(missing, allow_nan=False)

    def test_snapping(self):
        result = solve_road_graph(fixture(start=[120, 30.0001], goal=[120.002, 30]))
        self.assertEqual(result["path"], ["a", "b", "c"])
        self.assertAlmostEqual(result["snap"]["start"], 11.1195, places=3)
        self.assertEqual(result["snap"]["goal"], 0)
        with self.assertRaisesRegex(ValueError, "1500"):
            solve_road_graph(fixture(start=[121, 30]))

    def test_compare_objectives_and_no_mutation(self):
        data = fixture()
        original = copy.deepcopy(data)
        compared = compare_road_graph(data)
        results = compared["results"]
        self.assertEqual([r["algorithm"] for r in results], ["bfs", "dfs", "dijkstra", "astar"])
        self.assertEqual(results[0]["objective"], "edge-count")
        self.assertEqual(results[0]["edge_ids"], ["ac"])
        self.assertEqual(results[1]["objective"], "feasible")
        self.assertFalse(results[0]["weighted_optimal"])
        self.assertEqual(compared["source"], "python-road-live")
        self.assertEqual(data, original)

    def test_speed_defaults_explicit_time_and_numeric_ids(self):
        data = {"graph": {"coordinateSystem": "GCJ-02", "nodes": [
            {"id": 0, "lng": 0, "lat": 0}, {"id": 1, "lng": 0.001, "lat": 0}],
            "edges": [{"id": 7, "from": 0, "to": 1, "distance": 150}]},
            "start": 0, "goal": 1, "congestion": {"7": 2}}
        self.assertAlmostEqual(solve_road_graph(data)["seconds"], 21.6)
        data["graph"]["edges"][0]["speedKph"] = 100
        self.assertAlmostEqual(solve_road_graph(data)["seconds"], 10.8)
        data["graph"]["edges"][0]["seconds"] = .001
        self.assertAlmostEqual(solve_road_graph(data)["seconds"], .002)

    def test_invalid_edge_lengths_times_and_speeds(self):
        for key, values in {"distance": [0, -1, 1, math.nan, math.inf, True, "100"],
                            "seconds": [0, -1, math.nan, math.inf, False, "10"],
                            "speedKph": [0, -1, math.nan, math.inf],
                            "congestion": [0, .5, math.inf],
                            "directed": [0, "false", None]}.items():
            for value in values:
                with self.subTest(key=key, value=value):
                    data = fixture()
                    data["graph"]["edges"][0][key] = value
                    with self.assertRaises(ValueError):
                        solve_road_graph(data)

    def test_invalid_graph_and_request(self):
        for update in ({"algorithm": "jps"}, {"metric": "cost"}, {"start": "missing"},
                       {"start": [181, 0]}, {"goal": [0, -91]}, {"start": [0]},
                       {"blocked": "ab"}, {"blocked": ["unknown"]},
                       {"congestion": []}, {"congestion": {"ac": .9}},
                       {"congestion": {"unknown": 1}}):
            with self.subTest(update=update), self.assertRaises(ValueError):
                solve_road_graph(fixture(**update))
        for data in (None, [], {}, {"graph": []}):
            with self.assertRaises(ValueError):
                solve_road_graph(data)
        for field, value in (("coordinateSystem", "WGS84"), ("nodes", []), ("edges", None),
                             ("nodes", [None]), ("edges", [None])):
            data = fixture()
            data["graph"][field] = value
            with self.assertRaises(ValueError):
                solve_road_graph(data)
        for mutate in (lambda d: d["graph"]["nodes"].append(d["graph"]["nodes"][0]),
                       lambda d: d["graph"]["edges"].append(d["graph"]["edges"][0]),
                       lambda d: d["graph"]["edges"][0].update({"to": "missing"}),
                       lambda d: d["graph"]["nodes"][0].update({"lng": math.nan})):
            data = fixture()
            mutate(data)
            with self.assertRaises(ValueError):
                solve_road_graph(data)

    def test_random_graph_astar_matches_dijkstra(self):
        for seed in range(15):
            rng = random.Random(seed)
            nodes = [{"id": i, "lng": 120 + rng.random() * .01,
                      "lat": 30 + rng.random() * .01} for i in range(24)]
            edges = []
            # Every pair is less than 1500 m apart, so these lengths dominate geography.
            for i in range(24):
                for j in range(24):
                    if i != j and (j == i + 1 or rng.random() < .08):
                        edges.append({"id": str(len(edges)), "from": i, "to": j,
                                      "distance": rng.uniform(1600, 5000),
                                      "seconds": rng.uniform(.01, 500),
                                      "congestion": rng.uniform(1, 3),
                                      "directed": rng.random() < .6})
            data = {"graph": {"coordinateSystem": "GCJ-02", "nodes": nodes, "edges": edges},
                    "start": 0, "goal": 23, "blocked": [e["id"] for e in edges if rng.random() < .05]}
            for metric in ("distance", "time"):
                with self.subTest(seed=seed, metric=metric):
                    reference = solve_road_graph(dict(data, metric=metric, algorithm="dijkstra"))
                    actual = solve_road_graph(dict(data, metric=metric, algorithm="astar"))
                    self.assertEqual(reference["found"], actual["found"])
                    self.assertAlmostEqual(reference["cost"], actual["cost"])
                    total = sum(next(e for e in edges if e["id"] == edge)["distance"]
                                for edge in actual["edge_ids"])
                    self.assertAlmostEqual(actual["distance"], total)

    def test_trace_sample_limit_and_limits(self):
        nodes = [{"id": i, "lng": 120, "lat": 30} for i in range(3100)]
        edges = [{"id": i, "from": i, "to": i + 1, "distance": 1} for i in range(3099)]
        data = {"graph": {"coordinateSystem": "GCJ-02", "nodes": nodes, "edges": edges},
                "start": 0, "goal": 3099}
        result = solve_road_graph(data)
        self.assertEqual(result["expanded"], 3100)
        self.assertEqual(len(result["visited_coordinates"]), 3000)
        data["graph"]["nodes"] = nodes[:1] * 20001
        with self.assertRaises(ValueError):
            solve_road_graph(data)
        data["graph"]["nodes"] = nodes
        data["graph"]["edges"] = edges[:1] * 80001
        with self.assertRaises(ValueError):
            solve_road_graph(data)


if __name__ == "__main__":
    unittest.main()
