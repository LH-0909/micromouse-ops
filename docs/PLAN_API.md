# 三维航线规划接口

在项目根目录运行 `py -3 -B launch.py --port 4192`，向 [POST /api/drone/plan](http://127.0.0.1:4192/api/drone/plan) 发送 UTF-8 JSON 对象。若平台使用其他端口，请替换示例中的 4192。主服务进程需能在 PATH 中找到 Node.js 18 或更新版本。此接口只用 Node 内置模块和项目源文件，免装 npm 依赖。缺少 Node 时，其他 Python 迷宫接口仍可独立运行。

本接口调用校园与三维建模页面共用的 `planMission`。它只计算本地场景中的航线，不连接飞控，不启动任务。所有 `[x,y,z]` 均为相对场景原点的 **[东向、向上、南向] 米**。高德模型中的 GCJ-02 锚点只供地图对照。返回的局部航点不具备 GPS 经纬度或飞控坐标原点信息。

## 直接试算校区低空避障

```powershell
$url = 'http://127.0.0.1:4192/api/drone/plan'
$body = @{preset='avoidance'; algorithm='euclidean'; cruiseAltitude=25; clearance=2} | ConvertTo-Json
$result = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $body
if (-not $result.found) { throw $result.reason }
$result | Select-Object scene, algorithm, length, minClearance, expanded, ms
$result.path | ConvertTo-Json
$result.maneuvers
```

该预设从西区南路到科研园北路。使用当前校区模型和上述参数，规划器给出 8 个航点，全长约 449.75 米，模型内最小净空 3 米。航线从 25 米爬升到 35 米，回落到 25 米后侧绕。此例是静态几何仿真，结果仅适用于当前障碍模型。

## 复用自己建好的场景

在[三维环境建模](http://127.0.0.1:4192/#studio)页面点「导出」。可将导出的 `micromouse-scene.json` 原文作为请求体。接口重新计算 `model` 的整条路线，忽略文件中上一次的 `lastPlan`。

```powershell
$doc = Get-Content -LiteralPath '.\micromouse-scene.json' -Encoding UTF8 -Raw
$result = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($doc))
if (-not $result.found) { throw $result.reason }
$result.legs | Format-Table index, from, to, length, expanded
```

也可直接构造模型。下面将三个航点按顺序连接，第二段需要通过一道 28 米高的障碍。

```json
{
  "model": {
    "name": "测试街区",
    "source": "blank",
    "width": 180,
    "depth": 140,
    "algorithm": "euclidean",
    "cruiseAltitude": 25,
    "clearance": 2,
    "buildings": [{"x":0,"z":0,"w":16,"d":140,"h":28}],
    "points": [[-75,17,0],[-40,25,0],[75,22,0]]
  }
}
```

## 请求字段

| 字段 | 规则 |
| --- | --- |
| `preset` | `avoidance` 西区低空避障（默认）、`campus` 全校巡检、`core` 中央区巡检、`direct` 东西区直达、`city` 滨海街区。与 `model` 二选一。 |
| `model` | Studio 场景，遵循[建模页规范](STUDIO.md)。场景宽和深各 120–20,000 米，最多 1,200 个楼体。楼体以中心 x、z 以及宽 w、深 d、高 h 表示，底部为地面。 |
| `points` | 2–14 个航点。依次为起点、最多 12 个途经点和终点。相邻点距离至少 0.01 米。校园 X 在 ±600 米内，Z 在 ±400 米内。自定义场景按宽深的一半检查坐标。各点高度 2–120 米且需满足净空。 |
| `algorithm` | `euclidean`（预设默认）、`manhattan`、`bfs`、`dijkstra`、`cost`、`jump`、`jps`、`theta`、`dfs`。 |
| `cruiseAltitude` | 10–120 米的整数，预设默认 25。规划器保留航点的指定高度，允许在途中爬升、下降与侧绕。 |
| `clearance` | 2、4 或 6 米。预设默认 2。模型中的障碍按各轴扩展净空，接触扩展边界视为受阻。 |
| `obstacles` | 最多 128 个临时长方体，例如 `[{"min":[-5,0,-70],"max":[5,120,70]}]`。每个轴的最小值必须小于最大值。只追加障碍，不替换原有建筑。 |

顶层 `points`、`algorithm`、`cruiseAltitude`、`clearance` 优先于场景内的同名设置。请求不会写回原场景。若在上例的顶层加入表中的临时障碍，通道从地面到高度上限全部阻断，返回 `found:false`。

## 读取结果

先判断 `found`。若为 `false`，应查看 `reason` 并调整模型或任务。本次规划返回的 `path`、`legs` 和 `maneuvers` 均为空，之前成功的分段不会作为完整路径返回。

| 字段 | 含义 |
| --- | --- |
| `scene`、`frame`、`cell` | 预设标识或 `studio`、局部坐标系 `EUS`、搜索网格边长（米）。 |
| `path`、`maneuvers` | 经过几何检查的折线点列。`maneuvers[i]` 对应第 i 点至 i+1 点，包括巡航、爬升、越障、下降、侧绕和连接航点。 |
| `legs` | 按任务点分段，每段包括序号、起止点、长度和扩展节点数。 |
| `length`、`searchLength`、`minClearance` | 规划折线长度、原始搜索链长度、相对场景障碍和地面的最小几何距离，单位为米。 |
| `expanded`、`ms` | 扩展节点数和算法耗时。耗时不含启动 Node、网络传输与页面渲染。 |
| `reason` | 成功为 `ok`。常见失败包括 `no_path` 无通路、`node_budget` 搜索预算耗尽、`cruise_transition_blocked` 无法衔接参考高度。 |

固定使用本机地址和 `Content-Type: application/json`。浏览器需从平台同源页面调用。HTTP 200 表示完成求解，是否存在可行航线以 `found` 为准。以下错误返回 JSON 字段 `error`。

| HTTP 状态码 | 处理方法 |
| --- | --- |
| 400 | 核对请求格式、航点净空、场景边界及数据量。请求按去除多余空白后的 UTF-8 JSON 计最多 2,000,000 字节，响应航线最多 20,000 个点。 |
| 403 / 405 / 415 | 检查访问来源、POST 方法和 JSON 请求头。 |
| 503 | 检查 Node 环境。每个 Python 服务进程同时最多运行两个三维规划任务，每个子进程限时 12 秒。过载时稍后重试，超时可减少途经点或简化障碍。 |

在项目根目录执行 `py -3 -B -m unittest discover -s tests -p test_flight_plan.py -v`，可验证九种算法、校区预设、导出文件重算、封路失败、输入校验和并发限制。
