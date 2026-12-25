# 校园路网与测试数据来源

## 大连海洋大学与赫尔辛基

[黑石礁路网](../world/geo/dalian.json)和[南港路网](../world/helsinki/roads.json)依据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 的数据加工，两个道路数据库均依 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。保留署名与本说明。

- 大连通过 [OSM API](https://api.openstreetmap.org/api/0.6/map.json?bbox=121.5405,38.862,121.563,38.878) 取得 2026 年 12 月 15 日的快照，选取 1,157 个节点、1,219 条机动车道路段和 539 组建筑轮廓。只按地图标签筛选，保留单向约束，校内门禁与交通标志不一定收录。10 个地点吸附到附近相互可达的道路节点，偏差约 5–68 米。局部坐标从 121.551°E、38.869°N 向东、向南以米计，地面设为零。高德显示采用项目原有的近似坐标换算，可能存在偏移。
- 赫尔辛基仅作为路径算法测试数据，使用市政府三维模型所在街区的 OSM 路网，裁切到模型内部并细分，依据网格估算路面高度。模型是历史航测重建，路网与模型采集时间不同。见 [Helsinki 3D](HELSINKI.md)。

- [因特拉肯路网](../world/geo/interlaken-roads.json)用于路网回归测试。地形数据来源为 © [swisstopo](https://www.swisstopo.admin.ch/en/faq-free-geodata)。
- [高德地图接入说明](AMAP.md)介绍底图、路线服务和使用范围。
