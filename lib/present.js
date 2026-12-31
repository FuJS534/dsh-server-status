// 把采样快照翻译成面板数据绑定字段（data.*）与工具/命令可读文本。
import { fmtBytes, fmtRate, fmtUptime, fmtPct, fmtClock, fmtInterval, levelOf } from './format.js'
import { DEFAULT_INTERVAL_MS } from './sampler.js'

export function buttonItems(intervalMs) {
  return [
    { label: '立即刷新', action: 'refresh', icon: 'refresh', style: 'primary' },
    { label: `间隔 ${fmtInterval(intervalMs)}`, action: 'cycleInterval', icon: 'refresh' },
  ]
}

/** 还没有任何样本（面板刚打开、第一次读盘之前）时的占位数据。 */
export function emptyPanelData(intervalMs = DEFAULT_INTERVAL_MS) {
  return {
    tone: 'plain',
    summary: '正在采样…',
    hostLine: '',
    cpuText: '—',
    cpuCaption: '',
    cpuTone: 'plain',
    memText: '—',
    memCaption: '',
    memTone: 'plain',
    netText: '—',
    netCaption: '',
    diskText: '—',
    diskCaption: '',
    diskTone: 'plain',
    diskRootText: '—',
    diskRootCaption: '',
    diskRootTone: 'plain',
    diskHomeText: '—',
    diskHomeCaption: '',
    diskHomeTone: 'plain',
    tempText: '—',
    tempCaption: '',
    tempTone: 'plain',
    uptimeText: '—',
    updatedText: '',
    buttonItems: buttonItems(intervalMs),
  }
}

export function toPanelData(snap, options = {}) {
  const intervalMs = options.intervalMs || DEFAULT_INTERVAL_MS
  if (!snap) return emptyPanelData(intervalMs)

  const cpuPct = snap.cpu?.pct ?? null
  const memPct = snap.mem?.pct ?? null
  const load = snap.load
  const net = snap.net || {}
  const disks = Array.isArray(snap.disks) ? snap.disks : []

  const diskWorst = disks.reduce((worst, d) => (worst == null || d.pct > worst ? d.pct : worst), null)
  const tempC = snap.tempC

  let tone = 'good'
  const level = [levelOf(cpuPct), levelOf(memPct), levelOf(diskWorst)].sort()
  if (level.includes('bad') || (tempC != null && tempC >= 85)) tone = 'bad'
  else if (level.includes('warn') || (tempC != null && tempC >= 70)) tone = 'warn'

  const host = snap.host || '未知主机'
  const summary = cpuPct == null
    ? `${host} · 正在采样…`
    : tone === 'bad'
      ? `${host} · 资源紧张`
      : tone === 'warn'
        ? `${host} · 负载偏高`
        : `${host} · 运行正常`

  const cores = snap.cores || 0
  const hostLine = [
    snap.kernel ? `Linux ${snap.kernel}` : '',
    cores ? `${cores} 核` : '',
    snap.uptimeSec != null ? `已运行 ${fmtUptime(snap.uptimeSec)}` : '',
  ].filter(Boolean).join(' · ')

  const rxRate = fmtRate(net.rxRate)
  const txRate = fmtRate(net.txRate)
  const netText = rxRate && txRate ? `↓ ${rxRate}  ↑ ${txRate}` : '采样中…'
  const netCaption = net.rxTotal != null
    ? `累计 ↓ ${fmtBytes(net.rxTotal)}  ↑ ${fmtBytes(net.txTotal)}${net.interfaces ? ` · ${net.interfaces} 块网卡` : ''}`
    : ''

  const diskPctText = fmtPct(diskWorst)
  const diskText = disks.length
    ? disks.map((d) => `${d.path} ${fmtPct(d.pct)}`).join(' · ')
    : '—'
  const diskCaption = disks
    .map((d) => `${d.path}  ${fmtBytes(d.used)} / ${fmtBytes(d.total)}（剩余 ${fmtBytes(d.free)}）`)
    .join('\n')
  // 系统盘（/）与数据盘（/home）各自一行：容量 / 已用 / 百分比 / 剩余。
  const diskByPath = new Map(disks.map((d) => [d.path, d]))
  const diskRow = (path) => {
    const d = diskByPath.get(path)
    if (!d) return { text: '—', caption: `未找到挂载点 ${path}`, tone: 'plain' }
    return {
      text: `${fmtPct(d.pct)}（${fmtBytes(d.used)} / ${fmtBytes(d.total)}）`,
      caption: `剩余 ${fmtBytes(d.free)}`,
      tone: levelOf(d.pct),
    }
  }
  const rootRow = diskRow('/')
  const homeRow = diskRow('/home')

  const memText = snap.mem && snap.mem.total > 0
    ? `${fmtBytes(snap.mem.used)} / ${fmtBytes(snap.mem.total)}（${fmtPct(memPct)}）`
    : '—'
  const memCaption = snap.mem && snap.mem.swapTotal > 0
    ? `交换分区 ${fmtBytes(snap.mem.swapUsed)} / ${fmtBytes(snap.mem.swapTotal)}`
    : '未启用交换分区'

  const cpuCaption = load
    ? `负载 ${load.one.toFixed(2)} / ${load.five.toFixed(2)} / ${load.fifteen.toFixed(2)}${load.total ? ` · 进程 ${load.running}/${load.total}` : ''}`
    : ''

  const sampleMs = snap.sampleMs != null ? ` · 采样 ${snap.sampleMs.toFixed(2)} ms` : ''
  const updatedText = `更新于 ${fmtClock(snap.at)} · 每 ${fmtInterval(intervalMs)}刷新${sampleMs}`

  return {
    tone,
    summary,
    hostLine,
    cpuText: cpuPct == null ? '采样中…' : fmtPct(cpuPct),
    cpuCaption,
    cpuTone: levelOf(cpuPct),
    memText,
    memCaption,
    memTone: levelOf(memPct),
    netText,
    netCaption,
    diskText,
    diskCaption,
    diskTone: levelOf(diskWorst),
    diskRootText: rootRow.text,
    diskRootCaption: rootRow.caption,
    diskRootTone: rootRow.tone,
    diskHomeText: homeRow.text,
    diskHomeCaption: homeRow.caption,
    diskHomeTone: homeRow.tone,
    tempText: tempC == null ? '—' : `${tempC.toFixed(1)}°C`,
    tempCaption: tempC == null ? '无温度传感器' : '',
    tempTone: tempC == null ? 'plain' : levelOf(tempC, 70, 85),
    uptimeText: fmtUptime(snap.uptimeSec),
    updatedText,
    buttonItems: buttonItems(intervalMs),
  }
}

/** 给工具 / 命令用的结构化结果（数值 + 现成的一句话文本）。 */
export function toToolResult(snap) {
  if (!snap) return null
  const cpuPct = snap.cpu?.pct ?? null
  return {
    host: snap.host,
    kernel: snap.kernel,
    cores: snap.cores,
    uptimeSec: snap.uptimeSec,
    cpuPercent: cpuPct,
    load: snap.load ? { one: snap.load.one, five: snap.load.five, fifteen: snap.load.fifteen } : null,
    processes: snap.load ? { running: snap.load.running, total: snap.load.total } : null,
    memory: snap.mem
      ? {
          totalBytes: snap.mem.total,
          usedBytes: snap.mem.used,
          availableBytes: snap.mem.available,
          percent: Number(snap.mem.pct.toFixed(1)),
          swapTotalBytes: snap.mem.swapTotal,
          swapUsedBytes: snap.mem.swapUsed,
        }
      : null,
    network: {
      rxBytesPerSec: snap.net?.rxRate ?? null,
      txBytesPerSec: snap.net?.txRate ?? null,
      rxTotalBytes: snap.net?.rxTotal ?? null,
      txTotalBytes: snap.net?.txTotal ?? null,
    },
    disks: (snap.disks || []).map((d) => ({
      path: d.path,
      totalBytes: d.total,
      usedBytes: d.used,
      freeBytes: d.free,
      percent: Number(d.pct.toFixed(1)),
    })),
    temperatureC: snap.tempC ?? null,
    sampleMs: snap.sampleMs != null ? Number(snap.sampleMs.toFixed(2)) : null,
    summary: formatPlainText(snap),
  }
}

export function formatPlainText(snap) {
  if (!snap) return '暂无数据'
  const lines = []
  const host = snap.host || '未知主机'
  lines.push(`服务器状态 · ${host}${snap.kernel ? ` · Linux ${snap.kernel}` : ''}`)
  const cpuPct = snap.cpu?.pct ?? null
  lines.push(`CPU：${cpuPct == null ? '采样中' : `${cpuPct.toFixed(1)}%`}（${snap.cores || '?'} 核）`)
  if (snap.load) {
    lines.push(`负载：${snap.load.one.toFixed(2)} / ${snap.load.five.toFixed(2)} / ${snap.load.fifteen.toFixed(2)}${snap.load.total ? `（进程 ${snap.load.running}/${snap.load.total}）` : ''}`)
  }
  if (snap.mem && snap.mem.total > 0) {
    lines.push(`内存：${fmtBytes(snap.mem.used)} / ${fmtBytes(snap.mem.total)}（${snap.mem.pct.toFixed(1)}%）`)
    if (snap.mem.swapTotal > 0) lines.push(`交换：${fmtBytes(snap.mem.swapUsed)} / ${fmtBytes(snap.mem.swapTotal)}`)
  }
  const rx = fmtRate(snap.net?.rxRate)
  const tx = fmtRate(snap.net?.txRate)
  lines.push(`网络：${rx && tx ? `↓ ${rx}  ↑ ${tx}` : '采样中'}${snap.net?.rxTotal != null ? `（累计 ↓ ${fmtBytes(snap.net.rxTotal)}  ↑ ${fmtBytes(snap.net.txTotal)}）` : ''}`)
  for (const d of snap.disks || []) {
    lines.push(`磁盘 ${d.path}：${fmtBytes(d.used)} / ${fmtBytes(d.total)}（${d.pct.toFixed(1)}%，剩余 ${fmtBytes(d.free)}）`)
  }
  if (snap.tempC != null) lines.push(`温度：${snap.tempC.toFixed(1)}°C`)
  if (snap.uptimeSec != null) lines.push(`运行时间：${fmtUptime(snap.uptimeSec)}`)
  if (snap.sampleMs != null) lines.push(`本次采样耗时：${snap.sampleMs.toFixed(2)} ms`)
  return lines.join('\n')
}
