# 本地 Python API

运行 `python launch.py --port 4192` 启动本机服务，省略端口时使用 4190。所有 POST 使用 JSON 对象，参数错误返回 HTTP 400 和 `{ "error": "..." }`。

## 设备与三维规划

| 服务 | 功能 | 接口说明 |
|---|---|---|
| 主站 /api/device/ | 串口、Wi-Fi、模拟设备、任务控制及轨迹 | [迷宫鼠接入](DEVICES.md) |
| 主站 POST /api/drone/plan | 九种三维搜索、校区与自建场景 | [请求示例与坐标](PLAN_API.md) |
| 8766 /telemetry、/mission/ | 遥测、预览、可选任务控制与回执 | [只读](DRONE-SITL.md) · [任务桥](FLIGHT_LINK.md) |

## 迷宫求解

| 请求 | 输入 | 输出 |
|---|---|---|
| GET /api/health | 无 | engine=python-live、可用算法列表 |
| POST /api/parse | text：课程文本或 JSON 字符串 | 标准化 map |
| POST /api/validate | map | 标准化 map 或校验错误 |
| POST /api/generate | rows,cols,density,seed,kind,ensure | map |
| POST /api/solve-next | map,algo,weight,weighted | 实时求解与独立时间/内存测量、回放事件 |
| POST /api/race | map | BFS、两种 A*、Dijkstra 四条实测结果 |
| POST /api/trial | size,density,seed,n,algos,scenario,ensure,map（editor时） | config,runs,summary,environment,measurement |

map 为 grid（二维0/1）、rows、cols、start/goal（零基行列）及可选 costs。algo 支持 bfs、dfs、dijkstra、manhattan、euclidean、jump、cost。Python jump 明确是普通曼哈顿 A* 等价策略，并非跳点实现。JPS/Theta* 保留在浏览器求解模块，批量 Python 实验选择框禁用这两项。

示例（PowerShell）：

```powershell
Invoke-RestMethod http://127.0.0.1:4190/api/health
$body = @{text = Get-Content examples/example_6x7.txt -Raw} | ConvertTo-Json
$maze = Invoke-RestMethod http://127.0.0.1:4190/api/parse -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body))
$body = @{map=$maze;algo='manhattan'} | ConvertTo-Json -Depth 20
Invoke-RestMethod http://127.0.0.1:4190/api/solve-next -Method Post -ContentType 'application/json' -Body $body
```

结果 ms 不含地图生成、轨迹采集、JSON传输及浏览器渲染；kb 为另一轮 tracemalloc 的峰值 Python 分配，不是操作系统进程总内存。测量接口串行执行，避免进程级 tracemalloc 被并发请求干扰。大图可能采样事件，trace_sampled、trace_stride 会标识；expanded 与完整最终路径仍为实际结果。

核心 Python 支持 1–500 行/列。浏览器可视化下大图单格很小，建议在性能对比页观察指标，使用命令行导出完整路径。高级动态、多车等模块继续使用浏览器计算，其数据与Python核心实测分开显示。
