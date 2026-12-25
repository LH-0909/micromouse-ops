# 无人机巡检 · 本机 SITL 遥测

巡检工作台可以显示 PX4 或 ArduPilot 软件在环仿真的位置、速度、姿态和电量。浏览器从本机桥接服务读取数据。本文命令使用默认只读模式，桥接服务不会发送任务或控制指令。启动器选项 4 提供本机任务演示，独立控制模式见[无人机任务桥](FLIGHT_LINK.md)。

## 先检查页面与桥接服务

在项目根目录执行命令。需要 Python 3.10 或更高版本。在 Linux 或 WSL 中将 `py -3` 换成 `python3`。如果平台已在 4192 端口运行，跳过第一条命令。

```powershell
py -3 launch.py --port 4192
```

Windows 上也可以双击项目根目录的「启动仿真桥.cmd」，选择 1 接收 PX4（UDP 14550）、2 接收 ArduPilot（UDP 14552）、3 查看演示。启动器优先使用项目上一级的 `.venv-micromouse-sitl\Scripts\python.exe`，找不到该环境时使用 `py -3`。压缩包不含 Python 环境，迁移机器时需要为接收 SITL 报文的解释器安装依赖。启动器只打开桥接服务，仿真器需另行运行。

也可在另一个终端启动演示源。此模式只使用 Python 标准库。

```powershell
py -3 sim/drone_bridge.py --demo
```

1. 打开[巡检工作台](http://127.0.0.1:4192/drone/)，将遥测桥设置为 `http://127.0.0.1:8766` 并连接。地址只填服务根地址。
2. 出现 `BRIDGE DEMO` 说明页面已收到合成数据。可以在[健康检查](http://127.0.0.1:8766/health)中确认 `source` 为 `demo`、`status` 为 `live`。
3. 切换至 SITL 前，先断开页面连接，再在演示源终端按 Ctrl+C 释放端口。演示源只验证界面链路。

## 接入飞控仿真

桥接服务和仿真器要位于同一网络环境。例如仿真器在 WSL 内运行时，也在同一 WSL 中启动桥接服务并检查浏览器能否访问 8766 端口。以下两种接入方式任选其一。使用准备好的仿真器环境，并在运行桥接服务的 Python 环境中安装依赖。

```powershell
py -3 -m pip install -r sim/requirements.txt
```

### PX4 与 Gazebo

在 PX4-Autopilot 源码目录启动 [Gazebo X500 仿真](https://docs.px4.io/main/en/sim_gazebo_gz/)。默认[地面站目标端口](https://docs.px4.io/v1.15/en/simulation/)为 UDP 14550。

```sh
make px4_sitl gz_x500
```

另开终端，在本项目根目录启动接收器。

```powershell
py -3 sim/drone_bridge.py --connection udpin:127.0.0.1:14550
```

如果已有 QGroundControl 等程序在监听 14550，请为桥接服务选一条独立的遥测流。例如单实例 PX4 也可使用空闲的 UDP 14540，将上述命令中的端口改为 14540 即可。

### ArduPilot 与 MAVProxy

在 ArduPilot 源码目录使用 [sim_vehicle.py 和 MAVProxy 转发](https://ardupilot.org/mavproxy/docs/getting_started/cheatsheet.html)，指定独立的本地 UDP 输出。

```sh
./Tools/autotest/sim_vehicle.py -v ArduCopter --out=udp:127.0.0.1:14552
```

另开终端，在本项目根目录监听同一端口。

```powershell
py -3 sim/drone_bridge.py --connection udpin:127.0.0.1:14552
```

### 确认接入

回到页面，连接 `http://127.0.0.1:8766`。14550、14540 和 14552 是 MAVLink 的 UDP 端口，8766 是浏览器读取数据的 HTTP 端口。通过 [HEARTBEAT.autopilot](https://mavlink.io/en/messages/minimal.html#MAV_AUTOPILOT) 区分固件，PX4 对应 12，ArduPilot 对应 3。心跳只标识固件类型，不能证明数据源运行在仿真环境中。请使用独立的本机 SITL 数据流。

桥接服务锁定第一条符合条件的心跳所属的系统和组件，忽略其他来源。在多实例环境中可追加 `--system-id 2` 指定系统编号，范围 1 至 255。更换仿真器需重启桥接服务。若要并行使用两套仿真器，为每个桥接进程分配独立的 UDP 和 HTTP 端口，例如为第二个进程追加 `--port 8767`，页面连接相应地址。

## 状态与排查

可在浏览器查看 [GET /telemetry](http://127.0.0.1:8766/telemetry) 或在 PowerShell 中执行以下命令。HTTP 请求成功说明桥接进程可达。只有 `connected=true` 才表示本地位置与心跳均有效。

```powershell
Invoke-RestMethod http://127.0.0.1:8766/health |
  Select-Object source, firmware, system_id, status, connected, age_s, heartbeat_age_s, position, error
```

| status | 状态和处理 |
| --- | --- |
| waiting_heartbeat | 尚未收到支持的飞控心跳。检查 UDP 转发目标、端口占用及系统编号。未带参数启动服务也会停留在这里。 |
| waiting_position | 已收到心跳。等待仿真器的本地定位估计就绪，并确认该数据流发布 LOCAL_POSITION_NED。 |
| live | 心跳与本地位置均在 3 秒内收到，页面可以更新机体位置。 |
| stale_heartbeat | 超过 3 秒没有有效心跳。恢复后需要新的本地位置。 |
| stale_position | 心跳仍在更新，但本地位置超过 3 秒未更新。检查位置数据流。 |
| error | 接收线程已停止。查看 error 和终端日志，修复后重启桥接服务。 |

如果 HTTP 连接失败，先确认桥接进程仍在运行，再核对页面中的 HTTP 端口。桥接服务只接受本机回环连接。页面须通过带端口的 `http(s)://localhost` 或 `http(s)://127.0.0.1` 打开。直接打开 HTML 文件时浏览器无法通过来源检查。

## 数据接口与坐标

`GET /health` 与 `GET /telemetry` 返回同一份 JSON 快照且禁止缓存。位置和速度按 [MAVLink 通用消息规范](https://mavlink.io/en/messages/common.html#LOCAL_POSITION_NED) 解码。各项数据使用独立的接收时间，电池或姿态包不能延长旧位置的有效期。

| 字段 | 含义 |
| --- | --- |
| source、firmware、autopilot | 连接串或 demo、固件显示名、MAVLink 枚举名或 demo |
| system_id、component_id | 已选中的仿真系统和组件编号 |
| age_s、heartbeat_age_s | 距最近有效本地位置、心跳的接收秒数。尚未收到时为 null |
| position、velocity | NED 的 [北, 东, 下] 转为渲染轴 [东, −下, −北]，单位分别为 m、m/s。坐标原点由仿真器定义。失联或位置过期时两者为 null |
| attitude | roll、pitch、yaw，弧度。航向从正北顺时针为正 |
| battery | voltage_v 与 remaining_pct，来自 SYS_STATUS 或编号 0 的 BATTERY_STATUS。未知值为 null |
| global_position | 独立的经纬度与海拔 lat_deg、lon_deg、alt_m。不会作为本地坐标使用 |

`POST /mission/preview` 校验本地航点，返回 `mode=preview-only`、航点数和坐标。请求体上限 1,000,000 字节。每个航点须为三个有限数值。

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8766/mission/preview `
  -ContentType 'application/json' -Body '{"path":[[0,0,0],[2,1,-3]]}'
```

## 自动检查

```powershell
py -3 -B -m unittest discover -s tests -p test_drone_bridge.py -v
```

基础测试使用标准库。安装可选依赖后，额外检查通过 [pymavlink](https://mavlink.io/en/mavgen_python/) 编码的 MAVLink 1 和 2 测试报文，覆盖本机 UDP 接收、坐标转换及 HTTP 读取。完整仿真器联调仍需按上文启动 PX4 或 ArduPilot 并确认 `firmware` 与 `status`。
