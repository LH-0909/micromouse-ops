import json, sys
sys.path.insert(0, r'D:\LH\micromouse-delta-world')
from micromouse.roads import solve_road_graph, compare_road_graph
g = json.load(open(r'D:\LH\micromouse-delta-world\world\data\dlou-campus.json', encoding='utf-8'))
places = g['places']
lines = []
for metric in ['distance', 'time']:
    for i in range(1, len(places)):
        r = solve_road_graph({'graph': g, 'start': places[0]['id'], 'goal': places[i]['id'], 'algorithm': 'astar', 'metric': metric})
        lines.append(f"{metric} {places[0]['name']} -> {places[i]['name']}: found={r['found']} dist={r['distance']:.0f}m sec={r['seconds']:.0f}s expanded={r['expanded']} pts={len(r['coordinates'])}")
for metric in ['distance', 'time']:
    c = compare_road_graph({'graph': g, 'start': places[0]['id'], 'goal': places[3]['id'], 'metric': metric})
    lines.append(f"compare {metric}: " + ' | '.join(f"{x['algorithm']} found={x['found']} cost={x['cost']} obj={x['objective']}" for x in c['results']))
open(r'D:\LH\micromouse-delta-world\world\data\campus-routes-check.txt', 'w', encoding='utf-8').write('\n'.join(lines))
print(len(lines))
