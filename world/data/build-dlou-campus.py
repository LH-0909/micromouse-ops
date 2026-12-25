"""Build a real Dalian Ocean University (Heishijiao) campus road graph from OpenStreetMap.

Source: openstreetmap.org API map bbox 121.540,38.860,121.560,38.876 (WGS84).
Coordinates are converted WGS84 -> GCJ-02 for AMap alignment. Distances use WGS84.
Output graph conforms to micromouse.roads schema, plus `places` and provenance.
"""
import json, math, xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / 'osm-campus.xml'
OUT = HERE / 'dlou-campus.json'
BOX = (121.5455, 38.8650, 121.5548, 38.8708)          # campus core
CLIP = (121.5442, 38.8638, 121.5562, 38.8722)         # surrounding streets kept for approach
EXCLUDE = {'construction', 'proposed', 'platform', 'bus_stop', 'raceway'}
SPEED = {'footway': 5, 'pedestrian': 5, 'path': 4, 'steps': 2.5, 'service': 15, 'living_street': 10,
         'residential': 20, 'unclassified': 25, 'tertiary': 30, 'secondary': 35, 'secondary_link': 35,
         'trunk': 50, 'trunk_link': 40, 'primary': 40}


def transform_lat(x, y):
    r = -100 + 2*x + 3*y + 0.2*y*y + 0.1*x*y + 0.2*math.sqrt(abs(x))
    r += (20*math.sin(6*x*math.pi) + 20*math.sin(2*x*math.pi))*2/3
    r += (20*math.sin(y*math.pi) + 40*math.sin(y/3*math.pi))*2/3
    r += (160*math.sin(y/12*math.pi) + 320*math.sin(y*math.pi/30))*2/3
    return r


def transform_lng(x, y):
    r = 300 + x + 2*y + 0.1*x*x + 0.1*x*y + 0.1*math.sqrt(abs(x))
    r += (20*math.sin(6*x*math.pi) + 20*math.sin(2*x*math.pi))*2/3
    r += (20*math.sin(x*math.pi) + 40*math.sin(x/3*math.pi))*2/3
    r += (150*math.sin(x/12*math.pi) + 300*math.sin(x/30*math.pi))*2/3
    return r


def wgs2gcj(lng, lat):
    a, ee = 6378245.0, 0.00669342162296594323
    dlat = transform_lat(lng-105, lat-35)
    dlng = transform_lng(lng-105, lat-35)
    radlat = lat/180*math.pi
    magic = 1-ee*math.sin(radlat)**2
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat*180)/((a*(1-ee))/(magic*sqrtmagic)*math.pi)
    dlng = (dlng*180)/(a/sqrtmagic*math.cos(radlat)*math.pi)
    return round(lng+dlng, 7), round(lat+dlat, 7)


def haversine(a, b):
    rad = math.pi/180
    h = math.sin((b[1]-a[1])*rad/2)**2 + math.cos(a[1]*rad)*math.cos(b[1]*rad)*math.sin((b[0]-a[0])*rad/2)**2
    return 12742000*math.asin(min(1, math.sqrt(h)))


def inside(p, box):
    return box[0] <= p[0] <= box[2] and box[1] <= p[1] <= box[3]


def main():
    root = ET.parse(SRC).getroot()
    raw = {n.attrib['id']: (float(n.attrib['lon']), float(n.attrib['lat'])) for n in root.findall('node')}
    ways = []
    for w in root.findall('way'):
        tags = {t.attrib['k']: t.attrib['v'] for t in w.findall('tag')}
        hw = tags.get('highway')
        if not hw or hw in EXCLUDE or tags.get('area') == 'yes':
            continue
        refs = [n.attrib['ref'] for n in w.findall('nd') if n.attrib['ref'] in raw]
        pts = [raw[r] for r in refs]
        if sum(inside(p, BOX) for p in pts) < 1 or sum(inside(p, CLIP) for p in pts) < 2:
            continue
        ways.append((w.attrib['id'], refs, tags, hw))

    coords, edges, used = {}, [], {}
    for wid, refs, tags, hw in ways:
        name = tags.get('name') or {'footway': '校园步道', 'pedestrian': '校园步道', 'steps': '校园阶梯', 'path': '校园小径',
                                    'service': '校园道路', 'living_street': '校园道路'}.get(hw, '城市道路')
        oneway = tags.get('oneway', '').lower()
        if tags.get('junction') == 'roundabout':
            oneway = 'yes'
        speed = SPEED.get(hw, 15)
        seq = []
        for ref in refs:
            p = raw[ref]
            if inside(p, CLIP):
                seq.append(ref)
                if ref not in coords:
                    coords[ref] = (p, wgs2gcj(*p))
                    used[ref] = []
            elif len(seq) >= 2:
                break
        for i in range(len(seq)-1):
            a, b = seq[i], seq[i+1]
            if a == b:
                continue
            pa, pb = raw[a], raw[b]
            from_id, to_id = a, b
            if oneway == '-1':
                from_id, to_id = b, a
            # Distance must be measured in the same GCJ-02 frame the backend validates.
            dist = haversine(coords[a][1], coords[b][1]) + 0.002
            if dist < 0.01:
                continue
            edges.append({'id': f'w{wid}_{i}', 'from': from_id, 'to': to_id, 'distance': round(dist, 3),
                          'seconds': round(dist/(speed/3.6), 3), 'speedKph': speed,
                          'directed': oneway in ('yes', 'true', '1', '-1'), 'highway': hw, 'name': name})
    # Keep only nodes referenced by at least one edge.
    referenced = {e['from'] for e in edges} | {e['to'] for e in edges}
    for ref in referenced:
        used[ref].append(1)
    nodes = []
    for nid, (wgs, gcj) in coords.items():
        if nid in referenced:
            nodes.append({'id': nid, 'lng': gcj[0], 'lat': gcj[1]})

    # Place markers (WGS84 from OSM building names), bound to their nearest campus road vertex.
    POIS = [
        ('大连海洋大学文夫图书馆', 121.54881958, 38.86801257),
        ('第一教学楼', 121.55055585, 38.86713014),
        ('大连海洋大学实验楼', 121.55050793, 38.86861070),
        ('大连海洋大学行政楼', 121.55278458, 38.86665316),
        ('学生食堂', 121.54962499, 38.86854078),
        ('海洋大学运动场', 121.55159162, 38.86912189),
        ('创新创业学院', 121.55083287, 38.86746677),
        ('海养楼', 121.54945799, 38.86617095),
        ('国际教育学院', 121.54772812, 38.86721807),
        ('大连海洋大学公交站', 121.55281710, 38.86926170),
        ('学校浴池', 121.55048176, 38.86916960),
        ('三舍', 121.54877570, 38.86680080),
    ]
    places, seen_nodes = [], set()
    for name, lon, lat in POIS:
        gcj = wgs2gcj(lon, lat)
        # nearest node by GCJ02 planar distance
        best = min(nodes, key=lambda n: (n['lng']-gcj[0])**2 * math.cos(gcj[1]*math.pi/180)**2 + (n['lat']-gcj[1])**2)
        gap = haversine((lon, lat), (best_g := raw[best['id']]))
        if best['id'] in seen_nodes or gap > 180:
            continue
        seen_nodes.add(best['id'])
        places.append({'name': name, 'id': best['id'], 'lng': best['lng'], 'lat': best['lat'], 'matchDistanceM': round(gap, 1)})

    graph = {
        'name': '大连海洋大学（黑石礁校区）校园路网', 'coordinateSystem': 'GCJ-02',
        'provenance': 'OpenStreetMap contributors, ODbL. Real campus roads/paths around Dalian Ocean University, Heishijiao; WGS84 converted to GCJ-02. Static weights, not live traffic.',
        'sourceUrl': 'https://api.openstreetmap.org/api/0.6/map?bbox=121.540,38.860,121.560,38.876',
        'nameEn': 'Dalian Ocean University · Heishijiao Campus',
        'nodes': nodes, 'edges': edges, 'places': places,
        'bounds': {'west': min(n['lng'] for n in nodes), 'east': max(n['lng'] for n in nodes),
                   'south': min(n['lat'] for n in nodes), 'north': max(n['lat'] for n in nodes)},
    }
    OUT.write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding='utf-8')
    print('nodes', len(nodes), 'edges', len(edges), 'places', len(places), 'ways', len(ways))
    print('places:', ', '.join(p['name'] for p in places))


if __name__ == '__main__':
    main()
