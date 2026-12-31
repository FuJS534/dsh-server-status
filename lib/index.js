// dsh-server-status：dsh / dsh-go 服务器状态面板插件。
//
// 设计约束：
//   · 只读 /proc、/sys 与 fs.statfs，不 spawn 任何外部命令（不调 df/free/top）；
//   · 面板订阅（data 回调）时才采样，取消订阅立刻停表，没人在看就零开销；
//   · 默认 4 秒一次，可在面板上循环切换 2/4/5/10/30 秒（持久化到 state.json）；
//   · CPU / 网络速率 = 相邻两次采样的差值，内存里只保留上一拍计数器。
import { clampInterval, DEFAULT_INTERVAL_MS } from './sampler.js'
import { registerTools } from './tools.js'
import { registerCommands } from './commands.js'
import { installNative } from './native.js'
import { dshHome } from './state.js'

export const name = 'dsh-server-status'

// 不强制依赖任何服务：面板桥接、tools、commands 都是可选能力，缺哪个就跳过哪个。
export const inject = []

export const DEFAULTS = {
  intervalMs: DEFAULT_INTERVAL_MS,
  diskPaths: ['/', '/home'],
  temperature: true,
  skipIfaces: ['lo'],
  tools: true,
  commands: true,
  verbose: false,
}

export function apply(ctx, config = {}) {
  const cfg = { ...DEFAULTS }
  if (config && typeof config === 'object') {
    for (const [key, value] of Object.entries(config)) {
      if (value !== undefined) cfg[key] = value
    }
  }
  cfg.intervalMs = clampInterval(cfg.intervalMs)
  const home = cfg.home ? String(cfg.home) : dshHome()
  const warn = (message) => {
    try {
      if (cfg.verbose) console.warn(`[dsh-server-status] ${message}`)
    } catch {
      /* 没有 console 的宿主 */
    }
  }
  const deps = { config: cfg, home, warn }
  const native = installNative(ctx, deps)
  const tools = registerTools(ctx, deps)
  const commands = registerCommands(ctx, deps)
  return { native, tools, commands }
}

export { Sampler, clampInterval } from './sampler.js'
export { buildView, PANEL_ID } from './view.js'
export { toPanelData, toToolResult, formatPlainText, emptyPanelData } from './present.js'
export { readState, writeState, effectiveInterval, nextInterval, statePath, dshHome } from './state.js'
