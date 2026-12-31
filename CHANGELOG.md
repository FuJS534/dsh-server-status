# Changelog

## 1.0.3 — 2026-12-31

- README 加上手机端真实面板截图 `docs/panel.jpg`（顶部与「面板显示」各引用一次，alt 按截图内容写明各项数值）。

## 1.0.2 — 2026-12-31

- 磁盘改为两行：面板分「系统盘 /」与「数据盘 /home」两行，各自显示百分比（已用 / 总量）与剩余；默认 `diskPaths` 改为 `['/', '/home']`。
- 英文 composer 胶囊标签缩短为 `Server`（原 `Server Status` 超过 10 字符上限会被截断）。

## 1.0.1 — 2026-12-31

- 修复：补上 `cordis.patch.yml` 与 `package.json` 的 `dsh.bundle.patch` 声明（并在 `exports` 里导出 `./cordis.patch.yml`），dsh 才会把插件当作 profile 层加载。此前安装会报 `declares no dsh.bundle — installed as a plain dependency, not a profile layer`，App 里看不到「服务器状态」面板。
- `install.sh` 的手机端原生目录复制清单补上 `cordis.patch.yml`；`dsh plugin add` 之后会把包名写进 profile 的 `dsh.profile.bundles`。
- 修复：插件比 `dsh-go-bridge` 先加载时拿不到 `dshGo` 服务 → 面板没注册、胶囊点了没反应。现在拿不到桥接时每 200ms 重试（最多 30 秒），桥接出现即注册面板。

## 1.0.0 — 2026-12-31

首个版本。

- 新增 dsh-go 原生面板「服务器状态」：CPU、负载、内存/交换、网络速率与累计、磁盘、温度、运行时间，一句话总状态与更新时间。
- 采样只读 `/proc` 与 `/sys`（外加 `fs.statfsSync`）；不 spawn 任何外部命令。
- 仅在面板被订阅（`data()` 回调）时采样，取消订阅立即清理定时器；默认 4 秒，可在面板上循环切换 2/4/5/10/30 秒并持久化。
- CPU 与网络速率用相邻两次采样的差值计算，只保留上一拍原始计数器，不累积数组。
- 新增工具 `server_status` 与命令 `/serverstatus`。
- 新增 `scripts/bench.mjs` 实测开销脚本与 `node --test` 测试（解析、差值、订阅生命周期、无 spawn 约束）。
