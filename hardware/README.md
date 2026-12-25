# ESP32 迷宫鼠通信联调

[ESP32Bench.ino](ESP32Bench/ESP32Bench.ino) 让开发板通过 USB 串口或实验网 TCP 接收路径、执行状态切换并上报进度。固件只推进内存中的虚拟坐标，**没有电机输出，全部传感器数值为模拟数据**。网关从握手回执识别 `device="ESP32 bench"` 和 `simulated=true`。看到“已连接”表示通信建立，不能据此判断车辆已移动。

## 先试 USB 串口

1. 在 Arduino IDE 中安装 Espressif 的 ESP32 开发板支持包 3.x 和 ArduinoJson 7。打开 `ESP32Bench/ESP32Bench.ino`，让同目录的 `Bench.h` 保持原位。选择实际板型、端口并上传。实验只需 USB 数据线。
2. 关闭 IDE 串口监视器，避免端口被占用。使用已安装 pyserial 的 Python 环境启动平台，在设备页选择串口和对应 COM 口。波特率固定为 **115200**。
3. 在 3 × 3 的空地图上设起点 [0,0] 和终点 [2,2]。格距 180 mm，初始朝东。下发后先检查 `ready` 和任务号，再启动。每 350 ms 虚拟移动一格，到达 [2,2] 后应看到 `completed` 和 4 步。可用更长路线测试暂停、继续和停止。
4. 停止后应保持原位置，继续指令应被拒绝。重新下发才能开始下一次演练。断开主机心跳超过 1.5 秒后板端停止、旧会话失效。重新连接需握手并再次下发。

## 可选的 Wi-Fi 单连接模式

此模式使用**明文、无认证** TCP，仅限独立隔离的实验网。会话号用来区分连接，不能验证操作者身份。请勿对公网开放端口。默认关闭 Wi-Fi。

1. 在项目和 Web 根目录**之外**创建 Arduino 私有用户库，例如 `<Arduino 草图目录>/libraries/BenchWiFiLocal/BenchWiFiLocal.h`。在该文件中填写自己的实验网配置，勿上传、打包或放在平台目录。

   ```cpp
   #pragma once
   #define BENCH_SSID "填入实验网名称"
   #define BENCH_PASSWORD "填入实验网口令"
   ```

2. 在草图顶部将 `#define BENCH_USE_WIFI 0` 改成 `1`，重新上传。打开 115200 波特率的串口监视器，读取板卡打印的局域网 IPv4 地址。该模式下 USB 只打印地址。
3. 电脑接入同一实验网，在平台选择 TCP，填写板卡的 IPv4 地址。网关主动连接板卡的 **9412** 端口，平台网页仍在本机回环地址。板卡每次只接收一个客户端，断网或对端关闭连接会停止演练。

## 协议核对

每行一个 UTF-8 JSON 对象，以 LF 结束。下例展示网关实际发送的消息结构，正常操作由网关自动维护心跳。手工测试时需持续发送递增编号的 `ping`，勿与网关同时占用端口。

```jsonl
{"cmd":"hello","id":1,"session":"0123456789abcdef"}
{"cmd":"upload","id":2,"session":"0123456789abcdef","start":[0,0],"moves":"EESS","cell_mm":180,"heading":"E"}
{"cmd":"start","id":3,"session":"0123456789abcdef"}
{"cmd":"ping","id":4,"session":"0123456789abcdef"}
{"cmd":"pause","id":5,"session":"0123456789abcdef"}
{"cmd":"resume","id":6,"session":"0123456789abcdef"}
{"cmd":"stop","id":7,"session":"0123456789abcdef"}
```

- `session` 为 16 位十六进制字符串，`id` 为递增的正整数。合法 `hello` 清除原任务，允许上电握手重试。除握手外只处理匹配会话。匹配的 `stop` 即使重复也生效。
- `start` 坐标是零基 [行,列]。`moves` 是 1–2048 个绝对方向字符，N 行减一，E 列加一，S 行加一，W 列减一。上传包含 20–1000 mm 的整数格距与初始朝向。网关核对真实地图和墙体，板卡只核对消息格式及 0–499 范围。
- `ping` 每 400 ms 一次，无需回执。其他有效命令以 `ack` 回应，失败时含 `ok:false` 和 `error`。任务号取最近一次成功 `upload` 的 `id`。确认上传后需独立发送 `start`。
- 约 5 Hz 发送 `telemetry`。下例表示任务 2 已向东两格。两个虚拟编码器按 1 tick/mm 累计，姿态数组依次是横滚、俯仰和航向角，航向角从北顺时针计度。测距按左、前、右排列，单位为毫米。测距和电压为常量。

```jsonl
{"type":"ack","session":"0123456789abcdef","id":2,"ok":true,"device":"ESP32 bench","simulated":true}
{"type":"telemetry","session":"0123456789abcdef","mission":2,"state":"running","step":2,"position":[0,2],"encoders":[360,360],"imu":[0,0,90],"ranges_mm":[90,350,90],"battery_v":4.1,"simulated":true}
```

## 接入实际底盘

1. 依据所选底盘、电机驱动、编码器、IMU 和测距模块实现驱动层。在 `Bench::tick` 所在位置接入非阻塞运动控制，用实测定位更新步数和位置。保留运行、暂停、停止和失联的状态检查，移除按时间自动前进的逻辑。
2. 用传感器实测值替换 `telemetry()` 的虚拟数据。未接入的可选传感器可省略，在定位失效等故障时停止并上报 `state:"error"` 和故障原因。只有所有演示数据与虚拟动作均已替换，才将 `simulated` 改为 `false`。
3. 将暂停、停止、失联和上电复位接入底层停机逻辑。软件停止回执只说明板端接受了指令，车辆动作与独立硬件急停需另行验证。这个参考程序没有验证任何底盘或传感器。

## 开发检查

主机端可用 C++11 编译并运行 [状态机测试](tests/bench.cpp)。在 `hardware` 目录执行以下两条命令，覆盖路径边界、暂停恢复、停止、任务完成、心跳超时和计时器回绕。

```powershell
g++ -std=c++11 -Wall -Wextra -Werror -pedantic tests/bench.cpp -o bench-check.exe
.\bench-check.exe
```

主机测试只覆盖 `Bench.h`。串口与 TCP 分支还需用对应的 Arduino 开发板配置分别编译，并在接线后验证传输。
