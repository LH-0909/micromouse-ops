"""Generate course benchmark evidence. No third-party packages required."""
import csv
import json
import argparse
from pathlib import Path
from micromouse.experiments import run_trial


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--quick', action='store_true', help='Only 20x20 smoke trial')
    parser.add_argument('--output', default='results')
    args = parser.parse_args()
    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    cases = [('small_sparse', 20, .1, 'random', True), ('medium', 100, .2, 'random', True), ('large', 500, .3, 'random', True), ('dense', 100, .45, 'random', True), ('corridor', 100, .5, 'corridor', True), ('unconditioned', 100, .3, 'random', False)]
    if args.quick:
        cases = cases[:1]
    all_results = []
    for name, size, density, scenario, ensure in cases:
        print(f'Running {name}: {size}x{size}', flush=True)
        result = run_trial({'size': size, 'density': density, 'scenario': scenario, 'ensure': ensure, 'seed': 20261213, 'n': 3, 'algos': ['bfs', 'dijkstra', 'manhattan', 'euclidean']})
        result['case'] = name
        (out / (name + '.json')).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        all_results.append(result)
    rows = [dict(case=r['case'], **item) for r in all_results for item in r['runs']]
    with (out / 'raw.csv').open('w', newline='', encoding='utf-8-sig') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    summaries = [dict(case=r['case'], **item) for r in all_results for item in r['summary']]
    with (out / 'summary.csv').open('w', newline='', encoding='utf-8-sig') as f:
        writer = csv.DictWriter(f, fieldnames=list(summaries[0]))
        writer.writeheader()
        writer.writerows(summaries)
    (out / 'all.json').write_text(json.dumps(all_results, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'Completed {len(rows)} measured runs. Results: {out.resolve()}', flush=True)


if __name__ == '__main__':
    main()
