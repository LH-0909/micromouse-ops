# 迷宫鼠设备接入

打开[设备接入](http://127.0.0.1:4192/devices/)，或在二维地图编辑器、二维路径规划器里点「发送到设备台」。新标签页保存本次地图副本。后续在编辑器改图时，请再发送一次。进入设备台只预览路线，实际运动还需要连接、下发和启动三个操作。

## 本机联调

1. 在项目目录运行 `python launch.py --port 4192`，或双击「启动平台.cmd」。如使用其他端口，替换下方示例中的端口。不要使用仅提供静态文件的演示服务器。
2. 选择「本机模拟器」，点击「连接设备」。课程地图为 6 × 7、起点 [0,0]、终点 [5,6]，A* 曼哈顿规划 11 步，按每格 180 mm 计算为 1.98 m。
3. 核对格距与朝向，点「下发路线」。出现「已就绪」且收到首帧遥测后方可启动。虚线是规划，橙线是设备报告的离散格点。暂停后可继续，急停后必须复位并重新下发。
4. 点「导出记录」保存任务、最后一帧传感器数据和格点轨迹。网关只保留最近一次任务，下次连接或进程退出会清空记录。模拟器与 ESP32Bench 的读数均为合成数据。

## 连接开发板

- USB 串口使用 pyserial，在运行平台的同一 Python 环境执行 `python -m pip install pyserial==3.5`。本机 Windows 启动器优先选用项目旁已安装该依赖的 `.venv-micromouse-sitl`。串口选择以枚举出的真实端口为准，不能从端口名称推断设备型号。
- Wi-Fi 使用电脑主动连接实验网内开发板的 TCP 9412 端口。仅允许私有 IPv4 或 127.0.0.1。局域网协议为明文，无身份认证，仅适用于隔离实验网。无需将主站对外开放。
- [ESP32 参考程序](../hardware/README.md)提供握手、路线解析、指令回执和失联停机逻辑，不配置电机引脚。接真实底盘前需要对接电机驱动器、轮径与编码器标定、转向闭环、传感器及独立急停。
- 关闭浏览器或切换标签不会终止服务进程中的任务。结束时先停止并核对设备，再断开。若回执超时或链路断开，网关会尝试发送 stop 并关闭链路，不能据此判定设备已经停止。实体设备必须自行实现失联制动，网页急停依赖通信链路。

## HTTP 接口

主站只监听本机。浏览器必须同源调用，POST 使用 `Content-Type: application/json`。参数非法、来源不符、状态冲突、媒体类型不匹配和通信失败分别对应 400、403、409、415 和 503。客户端应检查响应码和任务编号。

| 请求路径，前缀 /api/device/ | 输入与行为 |
|---|---|
| GET ports | 返回 serial_available 和可用串口，不打开串口 |
| POST connect | `{"mode":"demo"}`、`{"mode":"serial","port":"COM5"}` 或 `{"mode":"tcp","host":"192.168.4.20"}`，等待握手 |
| POST preview | 仅校验或规划，返回 map、path、moves、start、goal、cell_mm、heading |
| POST upload | 同 preview 的请求格式。收到设备确认后返回 mission_id，不自动启动 |
| POST start、pause、resume | `{"mission_id":"本次下发返回的值"}`，服务拒绝旧编号及越序指令 |
| POST stop | `{}`，当前连接的紧急停止优先于等待中的一般指令 |
| POST disconnect | `{}`，必要时先发 stop，关闭连接 |
| GET status | 状态、最新回执 ack、pending、mission_id、最新 telemetry、age_s、error |
| GET telemetry、mission | 在 status 基础上返回 plan 与 trajectory，按步数记录设备上报的格点 |

`map` 格式见[求解接口](API.md)。可同时指定 `algo`、`weight`、`weighted`，或提供明确的 `path`。显式路径优先，支持零基行主序索引或 [行, 列]。每一步必须在界内且可通行，上下左右移动一格，长度 1–2048 步。含对角、跨格或连续重复点的 JPS、Theta* 等路径会被拒绝，可切换到四邻域算法重新规划。格距 cell_mm 是 20–1000 的整数，默认 180。heading 为起始朝向 N/E/S/W，默认 E。moves 是绝对方向序列，N 减行，E 增列。

### 仅使用模拟设备的 PowerShell 示例

```powershell
$root = 'http://127.0.0.1:4192/api/device'
function Send-MouseDemoRequest($action, $data) {
    $json = ConvertTo-Json -InputObject $data -Depth 20 -Compress
    Invoke-RestMethod -Uri "$root/$action" -Method Post -ContentType 'application/json' -Body $json
}
$demo = Send-MouseDemoRequest 'connect' @{mode='demo'}
if ($demo.mode -ne 'demo' -or -not $demo.connected) { throw '模拟器未连接' }
$grid = @{grid=@(@(0,0,0),@(0,1,0),@(0,0,0));start=@(0,0);goal=@(2,2)}
$mission = Send-MouseDemoRequest 'upload' @{map=$grid;algo='manhattan';cell_mm=180;heading='E'}
Start-Sleep -Milliseconds 300
Send-MouseDemoRequest 'start' @{mission_id=$mission.mission_id}
Start-Sleep -Seconds 2
Invoke-RestMethod "$root/telemetry" | ConvertTo-Json -Depth 10
Send-MouseDemoRequest 'disconnect' @{}
```

## 下位机协议

USB 使用 115200 8N1，TCP 使用相同帧格式。每行一个 UTF-8 JSON 对象，以 LF 结束。主机每次连接产生 16 个十六进制字符的 session，id 随指令递增。USB 复位期间可能重复发送同一个 hello。握手必须清空前次任务，停车并确认。设备对 ping 无需回复，对其他命令回相同 session 与 id 的 ack。上报的 mission 为本次 upload 的数字 id，未下发为 0。

```json
{"cmd":"hello","session":"0123456789abcdef","id":1}
{"type":"ack","session":"0123456789abcdef","id":1,"ok":true,"device":"ESP32 bench","simulated":true}
{"cmd":"upload","session":"0123456789abcdef","id":2,"start":[0,0],"moves":"EESS","cell_mm":180,"heading":"E"}
{"type":"ack","session":"0123456789abcdef","id":2,"ok":true}
{"type":"telemetry","session":"0123456789abcdef","mission":2,"state":"ready","step":0,"position":[0,0],"encoders":[0,0],"imu":[0,0,90],"ranges_mm":[90,350,90],"battery_v":4.1}
```

- 拒绝时回 `ok:false` 并附 error。普通命令回执时限 1.6 秒，串口握手时限 4.5 秒。除握手外不重发运动指令。
- 主机约每 0.4 秒发送 ping。板端应在 1.5 秒无有效主机消息时制动并作废会话。握手后即使空闲也要持续上报，推荐 5 Hz。网关连续约 2 秒未收到有效遥测时关闭链路。
- 状态为 idle、ready、running、paused、stopped、completed 或 error。step 为已完成的步数，position 为最后到达的 [行,列]。每次变更先发 ACK，再发布状态。位置偏离计划、进度倒退或过早报告完成会触发异常，最后一帧有效数据会保留。
- encoders 为左右轮累计计数，imu 为横滚、俯仰和航向角度，ranges_mm 为左前右距离，battery_v 为电池电压。未接入的传感器可省略，界面显示空值。每帧最多 4096 字节。

## 回归检查

在项目目录运行 `python -B -m unittest discover -s tests -p test_devices.py`。安装 Playwright 后，先断开实体设备并使用任务演示桥，再运行 `npm run verify:devices`。界面测试会使用本机模拟器，覆盖两种设备的任务状态变化、工作台传递与手机布局。
