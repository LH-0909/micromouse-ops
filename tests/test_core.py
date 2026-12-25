"""Behavioral regression tests: run `py -3 -m unittest discover -s tests -v`."""
import copy
import json
from pathlib import Path
import random
import unittest

from micromouse.core import generate_maze, measure, parse_maze, solve, validate_map


ROOT = Path(__file__).resolve().parents[1]
OPTIMAL = ("bfs", "dijkstra", "manhattan", "euclidean", "jump")
ALL_ALGOS = (*OPTIMAL, "dfs", "cost")


def example(name):
    return parse_maze((ROOT / "examples" / name).read_text(encoding="utf-8"))


class CoreTests(unittest.TestCase):
    def assert_path(self, m, result, weighted=False):
        """Check actual geometry and recompute price independently of the solver."""
        path = result["path"]
        self.assertTrue(path)
        cols = len(m["grid"][0])
        self.assertEqual(path[0], m["start"][0] * cols + m["start"][1])
        self.assertEqual(path[-1], m["goal"][0] * cols + m["goal"][1])
        for node in path:
            self.assertIsInstance(node, int)
            self.assertGreaterEqual(node, 0)
            self.assertLess(node, len(m["grid"]) * cols)
            r, c = divmod(node, cols)
            self.assertEqual(m["grid"][r][c], 0)
        for u, v in zip(path, path[1:]):
            ur, uc = divmod(u, cols)
            vr, vc = divmod(v, cols)
            self.assertEqual(abs(ur-vr) + abs(uc-vc), 1)
        self.assertEqual(result["length"], len(path) - 1)
        price = sum(m.get("costs", [[1] * cols for _ in m["grid"]])[n // cols][n % cols]
                    if weighted else 1 for n in path[1:])
        self.assertAlmostEqual(result["cost"], price)

    def test_course_sample_shortest_is_eleven_edges(self):
        m = example("example_6x7.txt")
        self.assertEqual((m["rows"], m["cols"]), (6, 7))
        for algo in OPTIMAL + ("cost",):
            with self.subTest(algo=algo):
                result = solve(m, algo)
                self.assertEqual(result["length"], 11)
                self.assert_path(m, result)

    def test_depth_first_returns_valid_route(self):
        m = example("example_6x7.txt")
        self.assert_path(m, solve(m, "dfs"))

    def test_unreachable_has_no_path(self):
        m = example("unreachable.txt")
        for algo in ALL_ALGOS:
            with self.subTest(algo=algo):
                self.assertEqual(solve(m, algo)["path"], [])

    def test_start_equals_goal(self):
        m = validate_map({"grid": [[0]], "start": [0, 0], "goal": [0, 0]})
        for algo in ALL_ALGOS:
            with self.subTest(algo=algo):
                r = solve(m, algo)
                self.assertEqual(r["path"], [0])
                self.assertEqual(r["length"], 0)
                self.assertEqual(r["cost"], 0)

    def test_corridor_jump_expands_full_adjacent_path(self):
        m = example("corridor.txt")
        baseline = solve(m, "bfs")
        jump = solve(m, "jump")
        self.assertEqual(jump["length"], 22)
        self.assertEqual(jump["length"], baseline["length"])
        self.assert_path(m, jump)

    def test_random_seed_optimality_and_path_geometry(self):
        for seed in range(16):
            m = generate_maze(9, 11, 0.30, seed, ensure=True)
            reference = solve(m, "bfs")
            self.assert_path(m, reference)
            for algo in OPTIMAL[1:]:
                with self.subTest(seed=seed, algo=algo):
                    r = solve(m, algo)
                    self.assertEqual(r["length"], reference["length"])
                    self.assert_path(m, r)

    def test_weighted_detour_is_cheaper_than_shortest_steps(self):
        m = validate_map(json.loads((ROOT / "examples" / "weighted.json").read_text()))
        shortest = solve(m, "bfs")
        self.assertEqual(shortest["length"], 4)
        for algo in ("dijkstra", "manhattan", "euclidean", "cost"):
            with self.subTest(algo=algo):
                r = solve(m, algo, weighted=True)
                self.assertEqual(r["cost"], 6)
                self.assertEqual(r["length"], 6)
                self.assert_path(m, r, weighted=True)

    def test_random_weighted_astar_matches_dijkstra(self):
        for seed in range(10):
            m = generate_maze(8, 10, 0.28, seed)
            rng = random.Random(seed)
            m["costs"] = [[rng.randint(1, 9) for _ in row] for row in m["grid"]]
            reference = solve(m, "dijkstra", weighted=True)
            for algo in ("manhattan", "euclidean", "cost"):
                with self.subTest(seed=seed, algo=algo):
                    r = solve(m, algo, weighted=True)
                    self.assertEqual(r["cost"], reference["cost"])
                    self.assert_path(m, r, weighted=True)

    def test_trace_toggle_preserves_solution_and_expansion(self):
        m = example("example_6x7.txt")
        for algo in ALL_ALGOS:
            with self.subTest(algo=algo):
                on, off = solve(m, algo, trace=True), solve(m, algo, trace=False)
                for key in ("path", "length", "cost", "expanded"):
                    self.assertEqual(on[key], off[key])
                self.assertTrue(on["events"])
                self.assertEqual(off["events"], [])

    def test_fractional_and_zero_costs_keep_astar_optimal(self):
        for low in (0, 0.25):
            m = validate_map({"grid": [[0]*5 for _ in range(3)],
                              "start": [1, 0], "goal": [1, 4],
                              "costs": [[low]*5, [1, 9, 9, 9, 1], [1]*5]})
            reference = solve(m, "dijkstra", weighted=True)
            self.assertAlmostEqual(reference["cost"], 1 + 5*low)
            for algo in ("manhattan", "euclidean", "cost"):
                with self.subTest(low=low, algo=algo):
                    r = solve(m, algo, weighted=True)
                    self.assertEqual(r["cost"], reference["cost"])
                    self.assert_path(m, r, weighted=True)

    def test_zero_heuristic_weight_matches_dijkstra(self):
        m = example("example_6x7.txt")
        reference = solve(m, "dijkstra")
        for algo in ("manhattan", "euclidean", "cost"):
            self.assertEqual(solve(m, algo, weight=0)["cost"], reference["cost"])

    def test_invalid_options_and_generation_rejected(self):
        m = example("example_6x7.txt")
        for weight in (-1, float("nan"), float("inf")):
            with self.subTest(weight=weight), self.assertRaises(ValueError):
                solve(m, weight=weight)
        for args in ((0, 5, .3, 1), (5, 0, .3, 1), (5, 5, -0.1, 1), (5, 5, 1.1, 1)):
            with self.subTest(args=args), self.assertRaises(ValueError):
                generate_maze(*args)

    def test_measure_matches_solver_and_reports_nonnegative_metrics(self):
        m = example("example_6x7.txt")
        r = measure(m, "manhattan", trace=False)
        self.assert_path(m, r)
        self.assertEqual(r["length"], 11)
        self.assertGreaterEqual(r["ms"], 0)
        self.assertGreaterEqual(r["kb"], 0)

    def test_generation_reproducible_and_does_not_change_global_rng(self):
        state = random.getstate()
        first = generate_maze(12, 13, 0.35, 314)
        self.assertEqual(first, generate_maze(12, 13, 0.35, 314))
        self.assertEqual(random.getstate(), state)
        self.assertNotEqual(first["grid"], generate_maze(12, 13, 0.35, 315)["grid"])

    def test_generation_open_and_corridor(self):
        for kind in ("open", "corridor"):
            with self.subTest(kind=kind):
                m = generate_maze(9, 11, 0.4, 42, kind=kind)
                self.assert_path(m, solve(m, "bfs"))
                if kind == "open":
                    self.assertTrue(all(cell == 0 for row in m["grid"] for cell in row))

    def test_solver_leaves_input_map_unchanged(self):
        m = example("example_6x7.txt")
        original = copy.deepcopy(m)
        for algo in ALL_ALGOS:
            solve(m, algo)
        self.assertEqual(m, original)

    def test_parse_optional_header_and_coordinates(self):
        grid = "0 0 0\n0 1 0\n0 0 0\n"
        for text in ("3 3\n" + grid, "rows cols\n3 3\n" + grid, "rows 3 cols 3\n" + grid):
            with self.subTest(text=text):
                m = parse_maze(text)
                self.assertEqual(m["start"], [0, 0])
                self.assertEqual(m["goal"], [2, 2])
                self.assertEqual(solve(m, "bfs")["length"], 4)
        for text in ("rows cols\n3 3\n" + grid + "0 2\n2 0\n", "3 3\n" + grid + "0 2\n2 0\n"):
            m = parse_maze(text)
            self.assertEqual(m["start"], [0, 2])
            self.assertEqual(m["goal"], [2, 0])

    def test_invalid_maps_raise_value_error(self):
        bad_maps = [
            {"grid": [], "start": [0, 0], "goal": [0, 0]},
            {"grid": [[0, 0], [0]], "start": [0, 0], "goal": [0, 0]},
            {"grid": [[0, 2]], "start": [0, 0], "goal": [0, 0]},
            {"grid": [[0, 1]], "start": [0, 0], "goal": [0, 1]},
            {"grid": [[0]], "start": [-1, 0], "goal": [0, 0]},
            {"grid": [[0]], "start": [0, 0], "goal": [1, 0]},
            {"grid": [[0]], "start": [0.0, 0], "goal": [0, 0]},
            {"grid": [[0]], "start": [0, 0], "goal": [0, 0], "costs": [[-1]]},
            {"grid": [[0]], "start": [0, 0], "goal": [0, 0], "costs": [[float("inf")]]},
            {"grid": [[0]], "start": [0, 0], "goal": [0, 0], "costs": [[1, 1]]},
        ]
        for m in bad_maps:
            with self.subTest(m=m), self.assertRaises(ValueError):
                validate_map(m)

    def test_invalid_text_rejected(self):
        for text in ("", "2 2\n0 0\n0\n", "2 2\n0 0\n0 x\n", "2 2\n0 1\n1 0\n0 1\n1 1\n"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse_maze(text)

    def test_unsupported_algorithms_are_explicit(self):
        m = example("example_6x7.txt")
        for algo in ("jps", "theta", "unknown"):
            with self.subTest(algo=algo), self.assertRaises(ValueError):
                solve(m, algo)


if __name__ == "__main__":
    unittest.main()
