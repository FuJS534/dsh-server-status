// 实测开销：单次采样耗时、空转 CPU、轮询时的 CPU 占用。只用于本地/CI 报告，不参与运行时。
import { Sampler } from '../lib/sampler.js'

const cpu = (u) => (u.user + u.system) / 1000 // ms

function sampleCost(rounds = 200) {
  const sampler = new Sampler({})
  sampler.sample() // 预热
  const times = []
  for (let i = 0; i < rounds; i += 1) {
    const t0 = process.hrtime.bigint()
    sampler.sample()
    times.push(Number(process.hrtime.bigint() - t0) / 1e6)
  }
  times.sort((a, b) => a - b)
  const avg = times.reduce((a, b) => a + b, 0) / times.length
  return {
    rounds,
    avgMs: Number(avg.toFixed(3)),
    p50Ms: Number(times[Math.floor(rounds * 0.5)].toFixed(3)),
    p95Ms: Number(times[Math.floor(rounds * 0.95)].toFixed(3)),
    maxMs: Number(times[rounds - 1].toFixed(3)),
  }
}

async function idleCost(ms = 3000) {
  const before = process.cpuUsage()
  await new Promise((resolve) => setTimeout(resolve, ms))
  const delta = process.cpuUsage(before)
  return { wallMs: ms, cpuMs: Number(cpu(delta).toFixed(3)) }
}

async function pollCost(rounds = 3, intervalMs = 4000) {
  const sampler = new Sampler({})
  const before = process.cpuUsage()
  const t0 = process.hrtime.bigint()
  for (let i = 0; i < rounds; i += 1) {
    sampler.sample()
    if (i < rounds - 1) await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  const delta = process.cpuUsage(before)
  const wallMs = Number(process.hrtime.bigint() - t0) / 1e6
  return {
    samples: rounds,
    wallMs: Number(wallMs.toFixed(0)),
    cpuMs: Number(cpu(delta).toFixed(3)),
    cpuPctOfWall: Number(((cpu(delta) / wallMs) * 100).toFixed(4)),
    rssMB: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
  }
}

const result = {
  singleSample: sampleCost(),
  idleNoPanel: await idleCost(),
  pollEvery4s: await pollCost(),
}
console.log(JSON.stringify(result, null, 2))
