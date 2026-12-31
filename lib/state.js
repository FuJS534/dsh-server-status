// 面板设置持久化：只存「刷新间隔」这类很小的配置，写在 ~/.dsh/dsh-server-status/state.json。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clampInterval, DEFAULT_INTERVAL_MS, INTERVAL_CHOICES } from './sampler.js'

export function dshHome() {
  const fromEnv = String(process.env.DSH_HOME || '').trim()
  return fromEnv || path.join(os.homedir(), '.dsh')
}

export function statePath(home = dshHome()) {
  return path.join(home, 'dsh-server-status', 'state.json')
}

export function readState(home = dshHome()) {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(home), 'utf8'))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out = {}
    if (raw.intervalMs != null) out.intervalMs = clampInterval(raw.intervalMs)
    return out
  } catch {
    return {}
  }
}

export function writeState(patch, home = dshHome()) {
  const next = { ...readState(home), ...(patch || {}) }
  if (next.intervalMs != null) next.intervalMs = clampInterval(next.intervalMs)
  try {
    const file = statePath(home)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n')
    fs.renameSync(tmp, file)
  } catch {
    /* 写不进设置不影响本次会话，内存里仍生效 */
  }
  return next
}

/** 生效的刷新间隔：state 里的值优先，其次配置，最后默认 4 秒。 */
export function effectiveInterval(config = {}, home = dshHome()) {
  const fromState = readState(home).intervalMs
  if (fromState != null) return fromState
  return clampInterval(config?.intervalMs ?? DEFAULT_INTERVAL_MS)
}

/** 在候选间隔列表里取下一个（2 → 4 → 5 → 10 → 30 → 2 秒）。 */
export function nextInterval(current) {
  const cur = clampInterval(current)
  for (const ms of INTERVAL_CHOICES) {
    if (ms > cur) return ms
  }
  return INTERVAL_CHOICES[0]
}
