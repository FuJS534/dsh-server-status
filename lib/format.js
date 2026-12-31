// 纯格式化函数：把字节、速率、秒数变成面板与工具里显示的中文短串。

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']

export function fmtBytes(bytes, digits = 1) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1024) return `${Math.round(n)} B`
  let value = n
  let i = 0
  while (value >= 1024 && i < UNITS.length - 1) {
    value /= 1024
    i += 1
  }
  const fixed = i >= 3 ? value.toFixed(digits) : value >= 100 ? value.toFixed(0) : value.toFixed(digits)
  return `${fixed} ${UNITS[i]}`
}

export function fmtRate(bytesPerSec) {
  if (bytesPerSec == null || !Number.isFinite(bytesPerSec)) return null
  return `${fmtBytes(Math.max(0, bytesPerSec))}/s`
}

export function fmtUptime(seconds) {
  const s = Number(seconds)
  if (!Number.isFinite(s) || s < 0) return '—'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d} 天 ${h} 小时`
  if (h > 0) return `${h} 小时 ${m} 分`
  if (m > 0) return `${m} 分 ${Math.floor(s % 60)} 秒`
  return `${Math.floor(s)} 秒`
}

export function fmtPct(n, digits = 1) {
  if (n == null || !Number.isFinite(n)) return null
  return `${n.toFixed(digits)}%`
}

export function pad2(n) {
  return String(n).padStart(2, '0')
}

export function fmtClock(ms) {
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function fmtInterval(ms) {
  return ms % 1000 === 0 ? `${ms / 1000} 秒` : `${(ms / 1000).toFixed(1)} 秒`
}

export function levelOf(pct, warn = 75, bad = 90) {
  if (pct == null || !Number.isFinite(pct)) return 'plain'
  if (pct >= bad) return 'bad'
  if (pct >= warn) return 'warn'
  return 'good'
}
