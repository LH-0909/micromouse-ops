# 因特拉肯三维实景路网

**© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)**。本项目提供的 [因特拉肯道路与地标数据库](../world/geo/interlaken-roads.json) 由 OpenStreetMap 数据加工而来，按 [Open Data Commons Open Database License 1.0（ODbL）](https://opendatacommons.org/licenses/odbl/1-0/) 共享。该 JSON 可直接下载、查阅和再加工。复制或展示路网时请保留来源和许可说明。此说明适用于道路与地标数据库，地形、影像和项目代码分别采用其各自的授权。

## 数据范围

项目通过 [Overpass API](https://overpass-api.de/api/interpreter) 提取了一份[瑞士因特拉肯一带的 OpenStreetMap 数据](https://www.openstreetmap.org/#map=14/46.6885/7.8583)。原始响应的数据库时间为 2026-12-15 07:13:58 UTC。查询范围按南、西、北、东顺序为 46.666、7.811、46.711、7.906 度。

| 项目 | 数据 |
| --- | --- |
| 坐标单位 | 瑞士 LV95，EPSG:2056，米 |
| 东坐标 x | 2,628,600 至 2,635,600 |
| 北坐标 y | 1,168,600 至 1,173,200 |
| 节点与路段 | 4,850 个节点，5,068 个路段，其中 717 个为单行 |
| 地标 | 12 处，全部可在示例路网上相互抵达 |

## 道路与地标的处理方法

1. 按 [swisstopo 的 WGS84 转 LV95 近似公式](https://www.swisstopo.admin.ch/dam/de/sd-web/KLRCX9XIdXDu/ch1903wgs84-DE.pdf#page=3) 将经纬度换算为东坐标和北坐标。JSON 保留两位小数，实际位置精度受原始数据和近似换算影响。高程由场景另行赋值。
2. 保留查询区域内的机动车道路，覆盖高速公路、干道、匝道、居住区道路、一般道路与部分有名称的服务道路和小巷。按 motorcar、motor_vehicle、vehicle 和 access 的优先顺序筛选机动车通行权限。排除明确限制通行的道路、停车场内部通道、私人车道和明显的阻断点。边界处截到范围内最后一个原始节点。
3. 保留节点数最多的弱连通分量。以原始道路端点和交叉口切分折线，采用 Douglas–Peucker 方法简化中间形状点，垂距阈值为 0.8 米。在长直段有可用中间点时额外分段，便于贴合地形。重叠的道路通过 OSM 节点 ID 区分，平面投影相交不会自动生成路口。
4. 节点 id 沿用 OSM 节点编号。路段 id 由原始 way 编号和片段序号组成。根据 [oneway 标签](https://wiki.openstreetmap.org/wiki/Key:oneway) 确定方向，值为 -1 时先颠倒节点顺序。未明确标注方向的环岛和 motorway 默认为单向。JSON 中 oneway 为 true 的路段仅允许从 a 驶向 b，其余为双向。道路名称优先取 name，其次取道路编号或隧道名，缺失时使用类别名称。
5. speed 以 km/h 为单位，优先采用 OSM 的数值 maxspeed。缺失时以教学模型补齐，高速公路 90、快速干道 70、一级和二级公路 50、三级公路及匝道 40、一般道路及住宅街道 30、生活街道 20、服务道路 15。估计时间按路长和通行速度计算，未计信号灯等待、转向限制、临时管制与实时车流。
6. 地标取自 OSM 车站、渡口、酒店、医院和公园的点或外接矩形中心，并吸附至中心路网强连通分量中的最近保留节点。车辆抵达的是附近道路位置，距地标参考点约 15 至 181 米。

| 场景名称 | OSM 地标名称 | 对应道路 |
| --- | --- | --- |
| 因特拉肯医院 | Regionalspital Interlaken | Gurbenstrasse |
| 因特拉肯东站 | Interlaken Ost | Untere Bönigstrasse |
| 因特拉肯西站 | Interlaken West | Bahnhofstrasse |
| 维多利亚少女峰酒店 | VICTORIA-JUNGFRAU | Viktoriastrasse |
| 荷黑马特草地 | Höhematte | Strandbadstrasse |
| 城堡公园 | Schlosspark | Klosterstrasse |
| 英式花园 | Englischer Garten | Höheweg |
| 伯尼根码头 | Bönigen | Am Quai |
| 诺伊豪斯码头 | Neuhaus (Unterseen) (See) | Seestrasse |
| 戈尔茨维尔码头 | Goldswil (See) | Eyenweg |
| 林根贝格站 | Ringgenberg | Bahnhofstrasse |
| 日本庭园 | Japanischer Garten | Schlossstrasse |

## 复核示例

运行 `node --test tests/world-planner.mjs`。为单独检查路网，测试统一令高程为零。医院到东站的时间优先路线约 3.27 公里，距离优先路线约 3.14 公里。模拟途中发现 General-Guisan-Strasse 的 `308645219-1` 路段封闭后，车辆绕行至终点，全程约 4.29 公里。场景加载地形后结果可能略有变化。

该数据适用于课堂探索和算法演示。桥梁、隧道与地表高程可能存在偏差，裁剪区域外的绕行路线也不在模型中。实际出行请以当地交通标志及最新导航信息为准。
