import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseCpuStat, parseMeminfo, parseLoadavg, parseUptime, parseNetDev,
  readTemperature, buildSnapshot, Sampler, clampInterval, INTERVAL_CHOICES,
} from '../lib/sampler.js'
import { fmtBytes, fmtRate, fmtUptime, fmtPct } from '../lib/format.js'
import { nextInterval } from '../lib/state.js'

test('parseCpuStat：busy/total 与核心数', () => {
  const text = [
    'cpu  100 0 50 800 50 0 0 0 0 0',
    'cpu0 50 0 25 400 25 0 0 0 0 0',
    'cpu1 50 0 25 400 25 0 0 0 0 0',
    'intr 12345',
  ].join('\n')
  const cpu = parseCpuStat(text)
  assert.equal(cpu.total, 1000)
  assert.equal(cpu.busy, 150)
  assert.equal(cpu.cores, 2)
  assert.equal(parseCpuStat(''), null)
})

test('parseMeminfo：kB 换算字节，缺 MemAvailable 时回退', () => {
  const mem = parseMeminfo([
    'MemTotal:        8000 kB',
    'MemAvailable:    2000 kB',
    'SwapTotal:       4096 kB',
    'SwapFree:        1024 kB',
  ].join('\n'))
  assert.equal(mem.total, 8000 * 1024)
  assert.equal(mem.available, 2000 * 1024)
  assert.equal(mem.used, 6000 * 1024)
  assert.equal(mem.pct, 75)
  assert.equal(mem.swapTotal, 4096 * 1024)
  assert.equal(mem.swapUsed, 3072 * 1024)

  const fallback = parseMeminfo([
    'MemTotal: 1000 kB',
    'MemFree: 200 kB',
    'Buffers: 100 kB',
    'Cached: 300 kB',
  ].join('\n'))
  assert.equal(fallback.available, 600 * 1024)
})

test('parseLoadavg / parseUptime / parseNetDev', () => {
  const load = parseLoadavg('0.42 0.31 0.25 2/345 12345')
  assert.deepEqual(load, { one: 0.42, five: 0.31, fifteen: 0.25, running: 2, total: 345 })
  assert.equal(parseLoadavg('bad'), null)

  assert.equal(parseUptime('12345.67 4567.80'), 12345.67)
  assert.equal(parseUptime(''), null)

  const header = 'Inter-|   Receive                                                |  Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n'
  const net = parseNetDev(header
    + '    lo: 999999 1 0 0 0 0 0 0 888888 1 0 0 0 0 0 0\n'
    + '  eth0: 2048 10 0 0 0 0 0 0 1024 8 0 0 0 0 0 0\n'
    + '  wlan0: 100 1 0 0 0 0 0 0 50 1 0 0 0 0 0 0\n')
  assert.equal(net.rx, 2148)
  assert.equal(net.tx, 1074)
  assert.equal(net.interfaces, 2)
  assert.equal(parseNetDev(''), null)
})

test('readTemperature：取最高的合理温度，毫度换度', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-temp-'))
  fs.mkdirSync(path.join(dir, 'class', 'thermal', 'thermal_zone0'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'class', 'thermal', 'thermal_zone1'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'class', 'thermal', 'cooling_device0'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'class', 'thermal', 'thermal_zone0', 'temp'), '45000\n')
  fs.writeFileSync(path.join(dir, 'class', 'thermal', 'thermal_zone1', 'temp'), '39000\n')
  fs.writeFileSync(path.join(dir, 'class', 'thermal', 'cooling_device0', 'temp'), '90000\n')
  assert.equal(readTemperature(dir), 45)
  assert.equal(readTemperature(path.join(dir, 'nope')), null)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('buildSnapshot：差值算速率，计数器倒退给 null', () => {
  const raw = (at, busy, total, rx, tx) => ({
    at,
    host: 'h',
    kernel: 'k',
    cpu: { busy, total, cores: 4 },
    load: { one: 1, five: 0.5, fifteen: 0.25, running: 1, total: 100 },
    mem: { total: 1000, used: 500, available: 500, pct: 50, swapTotal: 0, swapUsed: 0 },
    net: { rx, tx, interfaces: 1 },
    disks: [],
    tempC: null,
    sampleMs: 0.2,
  })
  const first = buildSnapshot(raw(1000, 100, 1000, 10000, 5000), null)
  assert.equal(first.cpu.pct, null)
  assert.equal(first.net.rxRate, null)

  const second = buildSnapshot(raw(3000, 200, 1200, 12048, 6000), raw(1000, 100, 1000, 10000, 5000))
  // busy +100 / total +200 两秒 → 50%
  assert.equal(second.cpu.pct, 50)
  assert.equal(second.net.rxRate, (2048) / 2)
  assert.equal(second.net.txRate, 500)
  assert.equal(second.net.rxTotal, 12048)

  const regressed = buildSnapshot(raw(5000, 150, 1100, 9000, 4000), raw(3000, 200, 1200, 12048, 6000))
  assert.equal(regressed.cpu.pct, null)
  assert.equal(regressed.net.rxRate, null)
})

test('Sampler 在夹具目录上只读文件完成一次采样', () => {
  const procRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-proc-'))
  const sysRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-sys-'))
  fs.writeFileSync(path.join(procRoot, 'stat'), 'cpu  10 0 10 80 0 0 0 0 0 0\ncpu0 10 0 10 80 0 0 0 0 0 0\n')
  fs.writeFileSync(path.join(procRoot, 'meminfo'), 'MemTotal: 1000 kB\nMemAvailable: 400 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n')
  fs.writeFileSync(path.join(procRoot, 'loadavg'), '0.10 0.20 0.30 1/42 99\n')
  fs.writeFileSync(path.join(procRoot, 'uptime'), '3600.5 0\n')
  fs.mkdirSync(path.join(procRoot, 'net'), { recursive: true })
  fs.writeFileSync(path.join(procRoot, 'net', 'dev'), '  eth0: 500 1 0 0 0 0 0 0 200 1 0 0 0 0 0 0\n')

  const sampler = new Sampler({ procRoot, sysRoot, diskPaths: [procRoot], thermal: false })
  const snap = sampler.sample()
  assert.equal(snap.cpu.pct, null)
  assert.equal(snap.cores, 1)
  assert.equal(snap.mem.used, 600 * 1024)
  assert.equal(snap.load.one, 0.1)
  assert.equal(snap.net.rxTotal, 500)
  assert.equal(snap.disks.length, 1)
  assert.ok(snap.sampleMs >= 0)

  // 模拟时间推进后的第二拍：直接替换 prev 的 at 与计数器，验证差值路径
  sampler.prev.at = Date.now() - 2000
  sampler.prev.cpu = { busy: sampler.prev.cpu.busy - 50, total: sampler.prev.cpu.total - 100, cores: 1 }
  sampler.prev.net = { rx: 500 - 2048, tx: 200 - 100, interfaces: 1 }
  const next = sampler.sample()
  assert.equal(next.cpu.pct, 50)
  assert.ok(Math.abs(next.net.rxRate - 1024) < 20)
  assert.ok(Math.abs(next.net.txRate - 50) < 2)

  fs.rmSync(procRoot, { recursive: true, force: true })
  fs.rmSync(sysRoot, { recursive: true, force: true })
})

test('默认磁盘挂载点：系统盘 / 与数据盘 /home', () => {
  const sampler = new Sampler()
  assert.deepEqual(sampler.diskPaths, ['/', '/home'])
  assert.deepEqual(new Sampler({ diskPaths: ['/data'] }).diskPaths, ['/data'])
})

test('interval 限制与循环切换', () => {
  assert.equal(clampInterval(0), 1000)
  assert.equal(clampInterval(99999), 60000)
  assert.equal(clampInterval('x'), 4000)
  assert.equal(clampInterval(4500), 4500)
  assert.equal(nextInterval(2000), 4000)
  assert.equal(nextInterval(4000), 5000)
  assert.equal(nextInterval(30000), INTERVAL_CHOICES[0])
})

test('格式化', () => {
  assert.equal(fmtBytes(0), '0 B')
  assert.equal(fmtBytes(1024), '1.0 KB')
  assert.equal(fmtBytes(1024 * 1024 * 1024 * 1.5), '1.5 GB')
  assert.equal(fmtRate(2048), '2.0 KB/s')
  assert.equal(fmtRate(null), null)
  assert.equal(fmtPct(50), '50.0%')
  assert.equal(fmtUptime(3661), '1 小时 1 分')
  assert.equal(fmtUptime(90061), '1 天 1 小时')
  assert.equal(fmtUptime(45), '45 秒')
})
