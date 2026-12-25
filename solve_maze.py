"""CLI solver with optional ASCII path animation."""
import argparse
import json
import time
from pathlib import Path
from micromouse.core import parse_maze, measure


def picture(m, path, current=None):
    rows = []
    cols = m['cols']
    path = set(path)
    for r, cells in enumerate(m['grid']):
        line = ''
        for c, wall in enumerate(cells):
            i = r*cols+c
            line += 'M' if i == current else 'S' if [r,c] == m['start'] else 'G' if [r,c] == m['goal'] else '#' if wall else '*' if i in path else '.'
        rows.append(line)
    return '\n'.join(rows)


def main():
    p = argparse.ArgumentParser(description='Micromouse Python graph search')
    p.add_argument('maze', help='Text or JSON maze file')
    p.add_argument('--algorithm', choices=['bfs','dfs','dijkstra','manhattan','euclidean','jump','cost'], default='manhattan')
    p.add_argument('--weighted', action='store_true')
    p.add_argument('--weight', type=float, default=1)
    p.add_argument('--animate', action='store_true')
    p.add_argument('--output', help='Write result JSON')
    a = p.parse_args()
    m = parse_maze(Path(a.maze).read_text(encoding='utf-8-sig'))
    result = measure(m, a.algorithm, a.weight, a.weighted)
    if a.output:
        Path(a.output).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    if a.animate and m['rows'] <= 40 and m['cols'] <= 80:
        for index, current in enumerate(result['path']):
            print('\033[2J\033[H' + picture(m, result['path'][:index+1], current), flush=True)
            time.sleep(.06)
    elif m['rows'] <= 40 and m['cols'] <= 80:
        print(picture(m, result['path']))
    for name in ['algo','found','length','cost','expanded','ms','kb']:
        print(f'{name}: {result.get(name)}')
    print('Time excludes trace and memory instrumentation; kb is a separate tracemalloc peak.')


if __name__ == '__main__':
    main()
