// 服务器状态采样器：只读 /proc 与 /sys（外加 fs.statfs / fs.readdir），
// 不 spawn 任何外部命令。速率（CPU、网络）由相邻两次采样的差值算出，
// 内存里只保留「上一次的原始计数器」，不累积历史数组。
import fs from 'node:fs'
import os from 'node:os'

export const DEFAULT_INTERVAL_MS = 4000
export const MIN_INTERVAL_MS = 1000
export const MAX_INTERVAL_MS = 60000
export const INTERVAL_CHOICES = [2000, 4000, 5000, 10000, 30000]

export function clampInterval(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n)) return DEFAULT_INTERVAL_MS
  return Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, Math.round(n)))
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/** /proc/stat 的第一行 cpu：user nice system idle iowait irq softirq steal guest guest_nice */
export function parseCpuStat(text) {
  let cpu = null
  let cores = 0
  for (const line of String(text || '').split('\n')) {
    if (/^cpu\d+\s/.test(line)) {
      cores += 1
      continue
    }
    if (!cpu && line.startsWith('cpu ')) {
      const n = line.trim().split(/\s+/).slice(1).map(Number)
      if (n.length >= 4 && n.slice(0, 4).every(Number.isFinite)) {
        const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0] = n
        const idleAll = idle + iowait
        const total = user + nice + system + idleAll + irq + softirq + steal
        cpu = { busy: total - idleAll, total }
      }
    }
  }
  return cpu ? { ...cpu, cores } : cores ? { busy: 0, total: 0, cores } : null
}

const MEMINFO_BYTES = new Set([
  'MemTotal', 'MemFree', 'MemAvailable', 'Buffers', 'Cached', 'SReclaimable', 'Shmem',
  'SwapTotal', 'SwapFree', 'SwapCached', 'Active', 'Inactive', 'Dirty',
])

/** /proc/meminfo：按 kB 计的数字统一换成字节。 */
export function parseMeminfo(text) {
  const raw = {}
  for (const line of String(text || '').split('\n')) {
    const m = /^([A-Za-z_()]+):\s+(\d+)/.exec(line)
    if (!m) continue
    const n = Number(m[2])
    if (!Number.isFinite(n)) continue
    raw[m[1]] = MEMINFO_BYTES.has(m[1]) ? n * 1024 : n
  }
  const total = raw.MemTotal || 0
  let available = raw.MemAvailable
  if (available == null) {
    available = (raw.MemFree || 0) + (raw.Buffers || 0) + (raw.Cached || 0) + (raw.SReclaimable || 0) - (raw.Shmem || 0)
  }
  available = Math.max(0, Math.min(total, available))
  const used = Math.max(0, total - available)
  const swapTotal = raw.SwapTotal || 0
  const swapUsed = Math.max(0, swapTotal - (raw.SwapFree || 0))
  return {
    total,
    available,
    used,
    pct: total > 0 ? (used / total) * 100 : 0,
    swapTotal,
    swapUsed,
    swapPct: swapTotal > 0 ? (swapUsed / swapTotal) * 100 : 0,
  }
}

export function parseLoadavg(text) {
  const parts = String(text || '').trim().split(/\s+/)
  const one = Number(parts[0])
  const five = Number(parts[1])
  const fifteen = Number(parts[2])
  if (![one, five, fifteen].every(Number.isFinite)) return null
  let running = 0
  let total = 0
  const m = /^(\d+)\/(\d+)/.exec(parts[3] || '')
  if (m) {
    running = Number(m[1])
    total = Number(m[2])
  }
  return { one, five, fifteen, running, total }
}

export function parseUptime(text) {
  const first = String(text || '').trim().split(/\s+/)[0]
  if (!first) return null
  const n = Number(first)
  return Number.isFinite(n) ? n : null
}

/**
 * /proc/net/dev：每行 `iface: rx... tx...`（16 个数字）。
 * rx 字节在 0 号位、tx 字节在 8 号位；汇总除 lo 外的全部网卡。
 */
export function parseNetDev(text, skipIfaces = ['lo']) {
  const skip = skipIfaces instanceof Set ? skipIfaces : new Set(skipIfaces || [])
  let rx = 0
  let tx = 0
  let interfaces = 0
  let found = false
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*([^:\s]+):\s*(.+)$/.exec(line)
    if (!m) continue
    const name = m[1]
    const cols = m[2].trim().split(/\s+/).map(Number)
    if (cols.length < 9 || !Number.isFinite(cols[0]) || !Number.isFinite(cols[8])) continue
    found = true
    if (skip.has(name)) continue
    interfaces += 1
    rx += cols[0]
    tx += cols[8]
  }
  return found ? { rx, tx, interfaces } : null
}

/** 读 /sys/class/thermal 下各 thermal_zone 的 temp：取最高的一路；读数单位可能是毫度也可能是度。 */
export function readTemperature(sysRoot = '/sys') {
  let best = null
  try {
    const dir = `${sysRoot}/class/thermal`
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith('thermal_zone')) continue
      const raw = readText(`${dir}/${name}/temp`).trim()
      const n = Number(raw)
      if (!Number.isFinite(n) || n <= 0) continue
      const c = n > 1000 ? n / 1000 : n
      if (c <= 0 || c > 150) continue
      if (best == null || c > best) best = c
    }
  } catch {
    /* 没有 thermal 目录（容器 / 虚拟机）就返回 null */
  }
  return best
}

/** fs.statfs 读挂载点容量（系统调用，不 spawn df）。 */
export function readDisk(path) {
  try {
    const s = fs.statfsSync(path)
    const bsize = Number(s.bsize) || 0
    const total = (Number(s.blocks) || 0) * bsize
    const free = (Number(s.bavail) || 0) * bsize
    const used = Math.max(0, total - (Number(s.bfree) || 0) * bsize)
    if (!(total > 0)) return null
    return {
      path,
      total,
      used,
      free,
      pct: Math.min(100, Math.max(0, (used / total) * 100)),
    }
  } catch {
    return null
  }
}

function rate(cur, prev, dt, key) {
  if (!cur || !prev || !(dt > 0)) return null
  const a = cur[key]
  const b = prev[key]
  if (typeof a !== 'number' || typeof b !== 'number') return null
  const d = a - b
  // 计数器回绕 / 网卡重连导致倒退时，这一拍不给速率，下一拍自然恢复
  if (d < 0) return null
  return d / dt
}

function cpuPercent(cur, prev, dt) {
  if (!cur || !prev || !(dt > 0)) return null
  const dTotal = cur.total - prev.total
  const dBusy = cur.busy - prev.busy
  if (!(dTotal > 0) || dBusy < 0) return null
  return Math.min(100, Math.max(0, (dBusy / dTotal) * 100))
}

/**
 * 把相邻两次原始采样合成一份快照。
 * 第一次采样（或 dt <= 0）时速率类字段为 null，由表现层显示「采样中…」。
 */
export function buildSnapshot(cur, prev) {
  const dt = prev ? (cur.at - prev.at) / 1000 : 0
  const cpuPct = cpuPercent(cur.cpu, prev?.cpu, dt)
  const rxRate = rate(cur.net, prev?.net, dt, 'rx')
  const txRate = rate(cur.net, prev?.net, dt, 'tx')

  return {
    at: cur.at,
    host: cur.host,
    kernel: cur.kernel,
    cores: cur.cpu?.cores || 0,
    uptimeSec: cur.uptimeSec,
    cpu: { pct: cpuPct },
    load: cur.load,
    mem: cur.mem,
    net: {
      rxRate,
      txRate,
      rxTotal: cur.net?.rx ?? null,
      txTotal: cur.net?.tx ?? null,
      interfaces: cur.net?.interfaces ?? 0,
    },
    disks: cur.disks,
    tempC: cur.tempC,
    sampleMs: cur.sampleMs,
  }
}

export class Sampler {
  /**
   * @param {{ procRoot?: string, sysRoot?: string, diskPaths?: string[], thermal?: boolean, skipIfaces?: string[] }} options
   */
  constructor(options = {}) {
    this.procRoot = String(options.procRoot || '/proc').replace(/\/+$/, '')
    this.sysRoot = String(options.sysRoot || '/sys').replace(/\/+$/, '')
    this.diskPaths = Array.isArray(options.diskPaths) && options.diskPaths.length ? options.diskPaths : ['/', '/home']
    this.thermal = options.thermal !== false
    this.skipIfaces = options.skipIfaces || ['lo']
    this.prev = null
  }

  readRaw() {
    const started = process.hrtime.bigint()
    const statText = readText(`${this.procRoot}/stat`)
    const memText = readText(`${this.procRoot}/meminfo`)
    const loadText = readText(`${this.procRoot}/loadavg`)
    const uptimeText = readText(`${this.procRoot}/uptime`)
    const netText = readText(`${this.procRoot}/net/dev`)
    const disks = []
    for (const p of this.diskPaths) {
      const d = readDisk(p)
      if (d) disks.push(d)
    }
    const sampleMs = Number(process.hrtime.bigint() - started) / 1e6

    return {
      at: Date.now(),
      host: os.hostname(),
      kernel: os.release(),
      cpu: parseCpuStat(statText),
      mem: parseMeminfo(memText),
      load: parseLoadavg(loadText),
      uptimeSec: parseUptime(uptimeText),
      net: parseNetDev(netText, this.skipIfaces),
      disks,
      tempC: this.thermal ? readTemperature(this.sysRoot) : null,
      sampleMs,
    }
  }

  /** 采一次并返回与上一次的差值快照；只保留本次原始计数器作为下一次的基准。 */
  sample() {
    const cur = this.readRaw()
    const snap = buildSnapshot(cur, this.prev)
    this.prev = cur
    return snap
  }

  reset() {
    this.prev = null
  }
}
