# 高德实景导航扩展与校园算法实验

本扩展属于迷宫鼠平台，入口为首页“道路算法扩展”或 `/world/amap.html`。本次验证服务地址：http://127.0.0.1:4192/world/amap.html 。

## 1. 高德实景导航（主扩展，`world/amap.html`）

默认场景：**大连海洋大学 · 黑石礁校区**（GCJ-02 坐标）。需要自己的高德 Web 端（JS API）Key 与安全配置，页面不保存凭据。

主流程全部使用高德真实服务：

- 高德 3D 地图、城市楼块、卫星影像与实时路况图层（每 180 秒刷新）；
- 地点搜索（`AMap.PlaceSearch`，限定城市大连），结果可直接设为起点或终点；
- 路线规划（`AMap.Driving` / `AMap.Riding` / `AMap.Walking`），校园默认步行；驾车支持躲避拥堵、综合推荐、不走高速、少收费策略；
- 多方案切换、距离/时间展示、步骤列表、轨迹压缩回放、速度与进度控制；
- 驾车可用“每 3 分钟重算”自动重新调用高德路线规划；
- **当前位置改道**：将行程回放到途中后，使用当前回放位置作为起点、原终点作为终点，重新调用高德路线规划，然后从当前位置继续播放；
- 返回三维离线实景、校园算法实验或课程主平台。

说明：高德返回的路线、时间与路况属于高德服务结果；回放位置为模拟进度，不是 GPS 定位或真实车辆导航控制。

## 2. 参考的开源项目

- [NavClaw](https://github.com/AI4XE/NavClaw)：通过高德 Web 服务多策略查询、TMC 拥堵段识别与绕行组合，验证了“多策略基线 + 拥堵识别 + 绕行比较”的方案。本扩展借鉴其“高德多策略比较、实时重算”思路，未直接复制代码。
- [map-road-extractor](https://github.com/imcaibaicai/map-road-extractor)：从高德/百度/OSM 校园地图截图提取道路栅格并用于 Dijkstra；其价值是弥补校园内部道路矢量数据缺失，但输出是像素网格、不含实时交通。
- [amap-lbs-skill](https://github.com/amap-web/amap-lbs-skill) 与 [amap-skills routing 文档](https://github.com/amap-web/amap-skills/blob/HEAD/amap-jsapi-skill/references/api/routing.md)：高德路径规划插件用法参考。

## 3. 校园算法实验（静态路网，`world/road-lab.html`）

为避免把静态权重误当成高德实时数据，原 Python 道路算法实验已单独拆出：

- 真实校园路网来自 OpenStreetMap（ODbL），544 节点、582 条边，含步道、服务道路、阶梯、黑石礁街、青年路等；WGS84 已转换 GCJ-02 以对齐高德底图。
- 12 个地点：文夫图书馆、第一教学楼、实验楼、行政楼、学生食堂、运动场、创新创业学院、海养楼、国际教育学院、公交站、学校浴池、三舍。
- 自有 Python BFS、DFS、Dijkstra、A*，支持距离/时间目标、封路、拥堵乘数、四算法对比、从当前位置改道。
- **道路权重是按道路类型设定的静态估计，不是实时交通**。此页仅用于算法教学与对比。

数据文件：`world/data/dlou-campus.json`；来源与脚本：`world/data/osm-campus.xml`、`world/data/build-dlou-campus.py`。

## 4. 验证

- 31 项 Python 测试通过（20 项网格 + 11 项道路）。
- `NODE_PATH=../micromouse-delta-platform/node_modules node tests/amap-ui.mjs` 使用模拟高德 SDK，在 1440、390、812 三种视口下验证地图载入、图层、选点、路线、播放、自动重算与断开恢复。
- 隔离测试无法验证真实高德账号权限、实时路况与真实路线数据；需填入有效高德 Key 后在浏览器中在线验收。
- 本次实现没有在仓库中保存或使用任何高德 Key。
