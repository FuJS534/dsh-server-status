# dsh-server-status（服务器状态面板）

给 **dsh / dsh-go** 用的服务器状态面板插件：在手机/桌面的原生面板里看这台机器的 CPU、内存、负载、网络速率、磁盘、温度与运行时间。

<img src="docs/panel.jpg" width="360" alt="手机端真实面板截图（v1.0.2）：Linux 6.8.0-48-generic · 4 核 · 已运行 10 小时 48 分；CPU 60.9%，负载 2.62 / 2.25 / 1.66，进程 7/397；内存 2.5 GB / 3.8 GB（65.6%），交换分区 274 MB / 2.0 GB；网络 ↓ 1.0 KB/s ↑ 279 B/s，累计 ↓ 4.8 GB ↑ 2.4 GB · 1 块网卡；系统盘 / 18.9%（7.3 GB / 38.6 GB）剩余 31.3 GB；数据盘 /home 3.0%（2.4 GB / 78.2 GB）剩余 71.8 GB；温度 — 无温度传感器">

*手机端真实面板（v1.0.2，插件页签下的「Server Status」面板）。*

设计上只做一件事——**不拖累主机**：

- 只读 `/proc`、`/sys`（外加 `fs.statfs` 读容量），**不 spawn 任何外部命令**（不调 `df` / `free` / `top`）；
- **只在面板打开、被订阅时采样**，面板关闭 / App 断开立即停表；没人看时零采样、零定时器；
- 默认 **4 秒**一次，面板上可循环切换 2 / 4 / 5 / 10 / 30 秒（写入 `~/.dsh/dsh-server-status/state.json`）；
- CPU 使用率、网络收发速率都是**相邻两次采样的差值**，内存里只留上一拍计数器，不累积历史数组。

## 面板显示

<img src="docs/panel.jpg" width="320" alt="手机端真实面板截图（v1.0.2）：Linux 6.8.0-48-generic · 4 核 · 已运行 10 小时 48 分；CPU 60.9%，负载 2.62 / 2.25 / 1.66，进程 7/397；内存 2.5 GB / 3.8 GB（65.6%），交换分区 274 MB / 2.0 GB；网络 ↓ 1.0 KB/s ↑ 279 B/s，累计 ↓ 4.8 GB ↑ 2.4 GB · 1 块网卡；系统盘 / 18.9%（7.3 GB / 38.6 GB）剩余 31.3 GB；数据盘 /home 3.0%（2.4 GB / 78.2 GB）剩余 71.8 GB；温度 — 无温度传感器">

*上图（v1.0.2 实拍）：顶部主机行（内核 · 核心数 · 运行时间），依次是 CPU 百分比与负载/进程、内存与交换分区、网络 ↓↑ 速率与累计、系统盘 / 与数据盘 /home 各自一行、温度（无传感器时显示「—」）。*

| 项 | 来源（全部 fs 直读） |
|---|---|
| CPU 使用率 | `/proc/stat` 第一行 `cpu` 的 busy/total 差值 |
| 负载 / 进程数 | `/proc/loadavg` |
| 内存 / 交换分区 | `/proc/meminfo`（`MemAvailable` 缺失时用 Free+Buffers+Cached+SReclaimable−Shmem 回退） |
| 网络 ↓/↑ 速率与累计 | `/proc/net/dev`（汇总除 `lo` 外的网卡，字节数差值 ÷ 时间差） |
| 系统盘 / · 数据盘 /home | `fs.statfsSync` 读挂载点，各自一行显示百分比、已用/总量与剩余（默认 `/` 与 `/home`，可配 `diskPaths`） |
| 温度 | `/sys/class/thermal/thermal_zone*/temp`（取最高一路，自动识别毫度/度） |
| 运行时间 | `/proc/uptime`；内核 / 主机名来自 `os.release()` / `os.hostname()` |

面板顶部一句话总状态：正常（绿）/ 负载偏高（黄，CPU·内存·磁盘 ≥ 75% 或温度 ≥ 70℃）/ 资源紧张（红，≥ 90% 或温度 ≥ 85℃）。

打开面板后第 0 秒先出一拍瞬时值（内存、负载、磁盘等），1 秒后补第二拍让 CPU / 网速立即有意义；之后按设定间隔刷新。每个指标下方带更新时间与单次采样耗时。

## 实测开销

本机（Linux x86_64，Node 24.24.0）跑 `node scripts/bench.mjs` 的结果：

| 场景 | 结果 |
|---|---|
| 单次采样（读 /proc 5 个文件 + 温度目录 + `statfs`） | 平均 **1.01 ms**，中位 0.70 ms，p95 1.66 ms（200 次） |
| 没有面板打开（空转） | 3000 ms 墙钟里进程 CPU 共 **1.14 ms**（≈ 0.04%，来自 Node 空转本身，插件不跑任何定时器） |
| 面板打开、每 4 秒采样（3 拍 / 8 秒） | 进程 CPU 共 **9.5 ms**（占墙钟 **0.12%**） |
| 常驻内存 | 采样器只保留一个「上一拍计数器」对象，无历史数组；面板订阅对象在关闭时移除 |

复现：`node scripts/bench.mjs`（需要 Linux 的 `/proc`）。

## 安装

**一条命令**（在仓库目录里）：

```sh
sh install.sh --dry   # 先看会做什么
sh install.sh
```

脚本做两件事：

1. 手机端（检测到 `/etc/dsh-app/runtime.json`）把插件复制到 `~/.dsh/dsh-go/plugins/dsh-server-status/`（原生胶囊与面板由 App 扫描这一层）；
2. 执行 `dsh plugin --profile web add <仓库目录>`，让 dsh 引擎装配插件（工具 / 命令 / 其他宿主）。

本插件通过 `cordis.patch.yml` + `package.json` 的 `dsh.bundle.patch` 声明为 **profile 层**（`dsh plugin add` 会把它写进 profile 的 `dsh.profile.bundles`）。若安装时看到 `declares no dsh.bundle` 警告，说明装的是缺少该声明的旧版本，更新仓库后重装即可。

装完重启 dsh / 划掉重开 App，输入框上方的胶囊里会出现「服务器状态」，点开即面板。

**手动装**：把本仓库拷到 `~/.dsh/dsh-go/plugins/dsh-server-status/` 后重启 App；或在引擎侧 `dsh plugin add <路径>`。

## 配置

在 profile 的插件配置里（如 `cordis.patch.yml` 里本插件那一行的 `config:`）可写：

```yaml
intervalMs: 4000      # 采样间隔，1000–60000 ms，默认 4000
diskPaths: ['/', '/home']  # 要显示的磁盘挂载点（面板固定两行：系统盘 / 与数据盘 /home）
temperature: true     # 读 /sys/class/thermal 温度
skipIfaces: ['lo']    # 汇总网络时跳过的网卡
tools: true           # 注册 server_status 工具
commands: true        # 注册 /serverstatus 命令
verbose: false        # 打开告警日志
```

面板上的「间隔 N 秒」按钮可循环切换（2 → 4 → 5 → 10 → 30 → 2 秒），切换结果写入 `~/.dsh/dsh-server-status/state.json`，优先于上面的 `intervalMs`。

## 面板操作

- **立即刷新**：立刻再采一拍（距上一拍不足 0.5 秒时复用上一次结果，避免用几十毫秒的窗口算出抖动很大 CPU%）。
- **间隔 N 秒**：循环切换刷新间隔，并重新排定时器。

## 工具与命令

- 工具 `server_status`：返回结构化状态（CPU%、内存、负载、网络速率、磁盘、温度、运行时间）和一段现成中文摘要，模型可直接引用。
- 命令 `/serverstatus`：终端里直接输出文本版状态。

工具与命令共用同一个采样器；首次调用若没有上一拍做差，会在 150 ms 后补采一次再返回。

## 兼容性

- 宿主：dsh 0.2.1-rc.2 ～ 0.3.x / dsh-go（有 `dshGo` 桥接时出原生面板；没有桥接的网页 / 终端宿主只启用工具与命令）。
- Node ≥ 18.15（需要 `fs.statfsSync`）。
- 平台：Linux（依赖 `/proc`）。macOS 等没有 `/proc` 的机器会返回空字段而不会报错。

## 目录结构

```
lib/index.js    插件入口：注册面板 / 工具 / 命令
lib/sampler.js  采样器：fs 直读 /proc /sys，差值计算，只保留上一拍
lib/present.js  快照 → 面板字段（data.*）/ 工具结果 / 文本
lib/format.js   字节、速率、时长格式化
lib/view.js     面板静态视图骨架（只有 data.* 绑定）
lib/native.js   dsh-go 桥接注册：订阅才采样，断开即停
lib/state.js    刷新间隔持久化
lib/tools.js    server_status 工具
lib/commands.js /serverstatus 命令
scripts/bench.mjs  开销实测
test/           node --test 用例（解析、差值、订阅生命周期、无 spawn 约束）
```

## 开发与测试

```sh
npm test               # node --test test/*.test.js
node scripts/bench.mjs # 实测开销
```

测试覆盖：`/proc` 各文件解析、差值速率与计数器倒退、温度目录、采样器夹具、面板订阅/取消订阅（用 mock 定时器验证「断开后不再采样」）、间隔切换写 state、工具与命令、以及全库「不引入 child_process / 不 spawn / 不发网络请求」的静态约束。

## 许可

MIT
