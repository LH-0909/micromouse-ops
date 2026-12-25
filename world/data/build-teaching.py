"""Generate an explicitly synthetic teaching graph, not a real city road dataset."""
import json, math
from pathlib import Path
nodes = [{'id': f'n{r}_{c}', 'lng': round(121.495+c*.002,6), 'lat': round(31.232+r*.0016,6), 'name': f'教学路口 {r+1}-{c+1}'} for r in range(7) for c in range(9)]
by_id={n['id']:n for n in nodes}
def distance(a,b):
    rad=math.pi/180
    h=math.sin((b['lat']-a['lat'])*rad/2)**2+math.cos(a['lat']*rad)*math.cos(b['lat']*rad)*math.sin((b['lng']-a['lng'])*rad/2)**2
    return 12742000*math.asin(math.sqrt(h))
edges=[]
for r in range(7):
    for c in range(9):
        for dr,dc in [(0,1),(1,0)]:
            nr,nc=r+dr,c+dc
            if nr>=7 or nc>=9:continue
            if r==3 and dc==1 and c in [2,3,5]:continue
            a,b=f'n{r}_{c}',f'n{nr}_{nc}'
            edges.append({'id':f'e{len(edges)}','from':a,'to':b,'distance':round(distance(by_id[a],by_id[b])*1.04,3),'speedKph':25 if (r+c)%3==0 else 45,'directed':False,'name':'教学道路'})
graph={'name':'陆家嘴坐标示意教学路网','coordinateSystem':'GCJ-02','provenance':'Synthetic teaching graph. Not real city topology; no live traffic.','nodes':nodes,'edges':edges}
Path(__file__).with_name('teaching-road.json').write_text(json.dumps(graph,ensure_ascii=False,indent=2),encoding='utf-8')
