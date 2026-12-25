# 无人机任务桥

巡检工作台默认[只读连接](DRONE-SITL.md)。任务桥与它共用本机 HTTP 端口 8766，切换模式前请先退出上一份桥接进程。以下命令在 `micromouse-delta-world` 目录执行。先在当前 PowerShell 窗口选定 Python 3.10 或更高版本。项目旁的虚拟环境在本机可用，迁移后可改用其他解释器的完整路径。

```powershell
$FlightPython = '..\.venv-micromouse-sitl\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $FlightPython)) { $FlightPython = 'python' }
& $FlightPython --version
```

## 无设备时体验完整流程

```powershell
& $FlightPython -B sim/drone_bridge.py --demo --enable-control
```

另开 PowerShell 窗口，先查看模式，再提交一条从 25 米爬升到 35 米、经过障碍后降回 25 米的示例路径。此段只在演示模式下执行。

```powershell
$bridge = 'http://127.0.0.1:8766'
$status = Invoke-RestMethod "$bridge/mission/status"
if ($status.mode -ne 'demo' -or -not $status.connected) { throw '请先启动可控演示桥' }

function Send-DemoMissionRequest($action, $body) {
    Invoke-RestMethod -Uri "$bridge/mission/$action" -Method Post -ContentType 'application/json' -Body $body
}
$task = Send-DemoMissionRequest 'upload' '{"frame":"world","path":[[0,25,0],[40,35,-10],[120,35,-10],[170,25,0]]}'
$ref = @{mission_id=$task.mission_id} | ConvertTo-Json
Send-DemoMissionRequest 'start' $ref
Start-Sleep -Seconds 1
Send-DemoMissionRequest 'pause' $ref
Invoke-RestMethod "$bridge/telemetry" | Select-Object source, position, velocity
Send-DemoMissionRequest 'resume' $ref
Start-Sleep -Seconds 1
Send-DemoMissionRequest 'abort' $ref
Invoke-RestMethod "$bridge/mission/status"
```

可省略最后的中止请求，等待 `state=completed`。演示服务每 0.1 秒按航段长度插值更新位置。总时长限制在 8–60 秒，适合检查界面、进度和中止交互。它只在本机生成遥测，不连接设备，也不模拟气动、避障或飞控动力学。传入项目三维规划器的结果时选用经检查的飞行折线，仍需自行核对场景。

## 启用独立的 MAVLink 链路

1. 先按[原接入指南](DRONE-SITL.md)确认仿真器单独运行，使用专属本机 UDP/TCP 通道。核对实际系统 ID、固件、坐标和设备状态。不要同时让其他地面站改写任务。
2. 关闭只读桥，在选定的 Python 环境中安装可选依赖。本机项目旁的虚拟环境已安装所需依赖。
3. 设置仅在当前会话使用的令牌。可在受信任的本机终端用 `$env:MICROMOUSE_FLIGHT_TOKEN` 查看并填入控制端。令牌至少 16 个可见 ASCII 字符，不含空格。不要放入 URL、截图或日志。

```powershell
& $FlightPython -m pip install -r sim/requirements.txt
$env:MICROMOUSE_FLIGHT_TOKEN = & $FlightPython -c "import secrets; print(secrets.token_urlsafe(32))"
& $FlightPython -B sim/drone_bridge.py --connection udpin:127.0.0.1:14550 --system-id 1 --enable-control
```

ArduPilot 使用独立输出时，按实际端口改为 `udpin:127.0.0.1:14552`。本机回环只限制连接范围，不能鉴别另一端是模拟器还是真实设备。

如果使用直连串口，先用 `& $FlightPython -B sim/drone_bridge.py --serial COM5 --baud 57600 --system-id 1` 只读核对设备。串口号、波特率和 ID 以设备为准。完成独立的 SITL、台架、坐标和接管验证后，才考虑在已设置令牌的终端追加 `--enable-control`。桥不会自行打开其他串口。未在实机或完整 PX4、ArduPilot 仿真进程上完成验证。

### 任务载荷与坐标

两种模式都只接受 2–512 个点，相邻点不能重合。演示使用 `frame=world` 和 `path`，坐标为模型中的东、上、南三轴米数，水平每轴限制 ±20,000 米，高度 0–120 米。

MAVLink 模式只接受显式的 WGS84 经纬度与相对 HOME 高度。例如以下 JSON 仅用于说明格式，坐标未按你的设备或校园校准。

```json
{
  "frame": "WGS84_RELATIVE_ALT",
  "waypoints": [
    {"lat_deg": 47.397742, "lon_deg": 8.545594, "alt_rel_m": 25},
    {"lat_deg": 47.397800, "lon_deg": 8.545650, "alt_rel_m": 22}
  ]
}
```

- `lat_deg` 为纬度，`lon_deg` 为经度，单位为度。经纬度同时为 0 的哨兵值不可用。`alt_rel_m` 单位为米，以飞控 HOME 为高程基准。不能直接使用海拔、地面净空或画面里的 Y 值。
- 桥会拒绝本地坐标和标记为 GCJ-02 的数据。它无法识别被错误标成 WGS84 的高德坐标。使用前须对坐标来源、水平位置和高程做独立校核。
- 当前工程限制相对高度 2–120 米，所有航点距当前飞控报告位置不超过 5 公里。这些仅是本项目的输入范围，不能替代空域审批、障碍检查、地理围栏或飞行保障。

## 接口与确认规则

使用 `http://127.0.0.1:8766`。POST 请求体使用 `application/json`，上限 1,000,000 字节。MAVLink 控制请求还需 `Authorization: Bearer <令牌>`。只读模式保留预览，并对上传和控制路径返回 404。

| 接口 | 请求与含义 | 需要看到的状态 |
| --- | --- | --- |
| GET /health、/telemetry | 心跳、本地位置、姿态、电量、经纬度、解锁与空中状态 | `connected=true` 表明心跳和本地位置均新鲜 |
| GET /mission/status | 当前模式、任务 ID、状态、航点进度、回执和错误 | `mode` 为 readonly、demo 或 mavlink |
| POST /mission/preview | `{"path":[[0,25,0],[10,25,-5]]}`，校验本地坐标格式 | `preview-only`，不写入任务 |
| POST /mission/upload | 上文对应模式的完整路径，仅提交，不启动 | `uploading → ready` |
| POST /mission/start | `{"mission_id":"上传返回的编号"}` | `starting → running` |
| POST /mission/pause | 同一任务编号，请求保持位置 | `pausing → paused` |
| POST /mission/resume | 同一任务编号，请求重返任务模式 | `resuming → running` |
| POST /mission/abort | 同一任务编号，中止当前任务 | `aborting → aborted` 或本地取消 |

HTTP 200 表明请求已被桥接服务接收。请继续轮询 `/mission/status` 并检查相同 `mission_id` 的 `state`、`ack` 和 `error`。演示模式会直接返回目标状态。MAVLink 下 `uploaded_count` 仅统计已发送的用户航点，最终以 `MISSION_ACK` 为准。`current_seq` 为正在前往的航点，`reached_seq` 为最近到达的航点，均从 0 开始，未知为 null。接收末点到达消息后标记 `completed`，不表示飞行器已经降落。

### 飞控侧行为

- 只接受指定系统 ID 1–254、组件 1 的多旋翼。地面站使用系统 255、组件 190。上传前要求未解锁，且收到有效的 `GLOBAL_POSITION_INT`。启动和继续要求操作员已独立完成起飞，飞控已解锁并通过 `EXTENDED_SYS_STATE` 报告在空中。遥测有效期 3 秒。桥不发送解锁、起飞、降落、返航、断电或清空任务指令。
- 上传遵循 [MAVLink 任务协议](https://mavlink.io/en/services/mission.html)，接收 `MISSION_REQUEST_INT` 或旧式 `MISSION_REQUEST`，使用 `MISSION_ITEM_INT` 和相对高度的全局坐标帧。按 ArduPilot 的 HOME 占位规则将首个用户航点映射到序号 1。计数消息和航点的重试间隔分别为 1.5 秒和 0.25 秒，最多重试五次。支持飞控计划 ID 的链路还会核对计划是否被替换。
- 控制使用 [MAVLink 命令协议](https://mavlink.io/en/services/command.html) 的 `MAV_CMD_DO_SET_MODE`。启动和继续切入 [PX4 AUTO.MISSION](https://github.com/PX4/PX4-Autopilot/blob/main/src/modules/commander/px4_custom_mode.h) 或 [ArduCopter AUTO](https://ardupilot.org/dev/docs/mavlink-get-set-flightmode.html)，暂停和执行中止请求对应的 LOITER。只有同时收到成功回执和随后采集到的目标模式心跳才更新状态。继续时从哪一航点重启由飞控设置决定。
- 上传中或已就绪时中止，仅取消本地传输与后续执行。飞控端可能保留原任务或部分新任务，必须重新核查。执行中止确认后，本桥不再允许该任务继续。中止不等于降落，模式回执也不能证实飞行器已经静止。
- 请求体无效、令牌错误、非本机来源、时序冲突和媒体类型错误分别返回 400、401、403、409、415。回执拒绝、5 秒内未确认模式、遥测失效或多 UDP 对端会使任务进入 `error`。若 `execution_uncertain=true`，请由独立地面站或遥控器确认飞行器状态。断开页面或停止桥接服务不会停止飞行器。

## 自动验证

```powershell
& $FlightPython -B -m unittest discover -s tests -p test_drone_bridge.py -v
& $FlightPython -B -m unittest discover -s tests -p test_flight_link.py -v
```

安装可选依赖后，测试使用独立回环端口和合成 MAVLink 1、2 报文往返校验。包括任务上传、错误目标过滤、拒绝和超时处理、模式确认、进度及中止。测试不打开真实串口，也不向已运行的飞控发送指令。
