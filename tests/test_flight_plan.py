"""Exercise the real JavaScript planner through the local Python boundary."""
import json
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import math
import shutil
import subprocess
import threading
import unittest
from unittest.mock import patch

from micromouse import flight_plan
from micromouse.flight_plan import plan_drone


def scene():
    return {
        "name": "答辩测试街区", "source": "blank", "width": 180, "depth": 140,
        "algorithm": "euclidean", "cruiseAltitude": 25, "clearance": 2,
        "buildings": [{"x": 0, "z": 0, "w": 16, "d": 140, "h": 28}],
        "points": [[-75, 17, 0], [-40, 25, 0], [75, 22, 0]],
    }


@unittest.skipUnless(shutil.which('node'), 'Node.js is optional for the Python maze engine')
class FlightPlanTests(unittest.TestCase):
    def test_http_endpoint(self):
        from micromouse.service import Handler
        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True)
            thread.start()

            def post(data, **headers):
                connection = HTTPConnection(*server.server_address, timeout=16)
                try:
                    body = json.dumps(data) if data is not None else None
                    connection.request('POST', '/api/drone/plan', body,
                                       {'Content-Type': 'application/json', **headers})
                    response = connection.getresponse()
                    return response.status, json.loads(response.read())
                finally:
                    connection.close()

            try:
                status, result = post({'model': scene()})
                self.assertEqual(status, 200)
                self.assertTrue(result['found'])
                self.assertEqual(post({'algorithm': 'unknown'})[0], 400)
                self.assertEqual(post(None, Origin='https://example.org')[0], 403)
                self.assertEqual(post(None, **{'Content-Type': 'text/plain'})[0], 415)
                with patch.object(shutil, 'which', return_value=None):
                    self.assertEqual(post({})[0], 503)
            finally:
                server.shutdown()
                thread.join()

    def test_campus_avoidance_climbs_returns_and_detours(self):
        result = plan_drone({})
        self.assertEqual((result['scene'], result['frame']), ('avoidance', 'EUS'))
        self.assertEqual(result['cruiseAltitude'], 25)
        path = result['path']
        self.assertEqual(path[0], [-430, 25, 190])
        self.assertEqual(path[-1], [-430, 25, -230])
        self.assertGreater(max(p[1] for p in path), 25)
        self.assertLess(max(p[1] for p in path), 120)
        self.assertTrue(any(p[0] != -430 for p in path))
        self.assertTrue({'climb', 'descend', 'bypass'} <= set(result['maneuvers']))

    def test_nine_algorithms_preserve_metrics(self):
        for algorithm in ('manhattan', 'euclidean', 'bfs', 'dijkstra', 'cost',
                          'jump', 'jps', 'theta', 'dfs'):
            with self.subTest(algorithm=algorithm):
                r = plan_drone({'preset': 'avoidance', 'algorithm': algorithm})
                self.assertEqual(r['algorithm'], algorithm)
                self.assertTrue(r['found'], r['reason'])
                self.assertEqual(len(r['maneuvers']), len(r['path']) - 1)
                self.assertAlmostEqual(r['length'], sum(
                    math.dist(a, b) for a, b in zip(r['path'], r['path'][1:])))
                self.assertGreaterEqual(r['minClearance'], r['clearance'])
                self.assertGreater(r['expanded'], 0)
                json.dumps(r, allow_nan=False)

    def test_presets_and_ordered_endpoints(self):
        for preset in ('campus', 'core', 'direct', 'city'):
            with self.subTest(preset=preset):
                r = plan_drone({'preset': preset})
                self.assertEqual(r['scene'], preset)
                self.assertTrue(r['found'])
                self.assertEqual(len(r['legs']), 4 if preset in ('campus', 'core') else 1)
        points = [[-430, 25, -230], [-430, 25, 190]]
        result = plan_drone({'points': points, 'cruiseAltitude': 32})
        self.assertEqual(result['cruiseAltitude'], 32)
        self.assertEqual([result['path'][0], result['path'][-1]], points)

    def test_exported_scene_ignores_stale_path_and_applies_overrides(self):
        model = scene()
        r = plan_drone({'format': 'micromouse-scene/1', 'model': model,
                        'lastPlan': {'path': [[999, 999, 999]]},
                        'algorithm': 'manhattan', 'clearance': 4})
        self.assertTrue(r['found'])
        self.assertEqual((r['algorithm'], r['scene']), ('manhattan', 'studio'))
        self.assertEqual(r['path'][0], model['points'][0])
        self.assertEqual([leg['to'] for leg in r['legs']], model['points'][1:])
        self.assertGreater(max(p[1] for p in r['path']), 28 + 4)
        self.assertGreaterEqual(r['minClearance'], 4)
        self.assertEqual(model['clearance'], 2)

    def test_no_partial_path_with_blocked_last_leg(self):
        r = plan_drone({'model': scene(), 'obstacles': [
            {'min': [-5, 0, -70], 'max': [5, 120, 70]}]})
        self.assertFalse(r['found'])
        self.assertEqual(r['reason'], 'no_path')
        for key in ('legs', 'path', 'maneuvers'):
            self.assertEqual(r[key], [])
        self.assertEqual(r['length'], 0)
        self.assertIsNone(r['minClearance'])

    def test_reject_unsafe_or_ambiguous_inputs(self):
        for data in [
            {'preset': '__proto__'}, {'algorithm': 'toString'}, {'cruiseAltitude': None},
            {'clearance': 3}, {'maxNodes': 9_999_999}, {'preset': 'core', 'model': scene()},
            {'model': dict(scene(), buildings=[{'x': 0, 'z': 0, 'w': 0, 'h': 1, 'd': 3}])},
            {'model': scene(), 'points': [[0, 25, 0], [20, 25, 0]]},
            {'points': [[0, 25, 0]] * 2}, {'points': [[0, 25, 0]] * 15},
            {'points': [[610, 25, 0], [0, 25, 0]]}, {'cruiseAltitude': float('nan')},
            {'obstacles': [{'min': [0, 1, 0], 'max': [0, 10, 20]}]},
            {'obstacles': [{'min': [-450, 0, 145], 'max': [-400, 30, 200]}]},
        ]:
            with self.subTest(data=data), self.assertRaises(ValueError):
                plan_drone(data)


class FlightPlanRuntimeTests(unittest.TestCase):
    def test_missing_node_does_not_break_import(self):
        with patch.object(shutil, 'which', return_value=None):
            with self.assertRaisesRegex(RuntimeError, 'Node.js'):
                plan_drone({})

    def test_concurrency_timeout_and_recovery(self):
        slots = threading.BoundedSemaphore(2)
        with patch.object(flight_plan, '_SLOTS', slots), patch.object(shutil, 'which', return_value='node'):
            with slots, slots, self.assertRaisesRegex(RuntimeError, '其他任务'):
                plan_drone({})
            with patch.object(subprocess, 'run', side_effect=subprocess.TimeoutExpired('node', 12)):
                with self.assertRaisesRegex(RuntimeError, '超时'):
                    plan_drone({})
            # Both slots must be free even after a timeout.
            with slots, patch.object(subprocess, 'run') as run:
                run.return_value.stdout = b'{"found":true}'
                self.assertTrue(plan_drone({})['found'])
                self.assertEqual(run.call_args.kwargs['timeout'], 12)


if __name__ == '__main__':
    unittest.main()
