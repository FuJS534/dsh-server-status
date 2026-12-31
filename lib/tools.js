// 工具：server_status——模型也能查服务器状态；共用同一套采样器，不 spawn 命令。
import { Sampler } from './sampler.js'
import { toToolResult } from './present.js'

const STATUS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    host: { type: 'string' },
    kernel: { type: 'string' },
    cores: { type: 'number' },
    uptimeSec: { type: ['number', 'null'] },
    cpuPercent: { type: ['number', 'null'] },
    load: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: {
        one: { type: 'number' },
        five: { type: 'number' },
        fifteen: { type: 'number' },
      },
    },
    processes: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: {
        running: { type: 'number' },
        total: { type: 'number' },
      },
    },
    memory: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: {
        totalBytes: { type: 'number' },
        usedBytes: { type: 'number' },
        availableBytes: { type: 'number' },
        percent: { type: 'number' },
        swapTotalBytes: { type: 'number' },
        swapUsedBytes: { type: 'number' },
      },
    },
    network: {
      type: 'object',
      additionalProperties: false,
      properties: {
        rxBytesPerSec: { type: ['number', 'null'] },
        txBytesPerSec: { type: ['number', 'null'] },
        rxTotalBytes: { type: ['number', 'null'] },
        txTotalBytes: { type: ['number', 'null'] },
      },
    },
    disks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          totalBytes: { type: 'number' },
          usedBytes: { type: 'number' },
          freeBytes: { type: 'number' },
          percent: { type: 'number' },
        },
      },
    },
    temperatureC: { type: ['number', 'null'] },
    sampleMs: { type: ['number', 'null'] },
    summary: { type: 'string' },
  },
}

function samplerOf(config) {
  return new Sampler({
    diskPaths: config?.diskPaths,
    thermal: config?.temperature !== false,
    skipIfaces: config?.skipIfaces,
  })
}

/** 一次工具调用里拿到有意义的速率：先采一次，若还缺速率则等一小会再采一次（差值）。 */
export async function sampleFresh(sampler, waitMs = 150) {
  let snap = sampler.sample()
  if (snap.cpu?.pct == null || snap.net?.rxRate == null) {
    await new Promise((resolve) => setTimeout(resolve, waitMs))
    snap = sampler.sample()
  }
  return snap
}

export function registerTools(ctx, deps) {
  const tools = typeof ctx?.get === 'function' ? ctx.get('tools', false) : ctx?.tools
  if (!tools || typeof tools.register !== 'function' || deps.config?.tools === false) return false
  const sampler = samplerOf(deps.config)
  try {
    tools.register({
      name: 'server_status',
      description: '查看这台机器的服务器状态：CPU 使用率、内存、负载、网络收发速率、磁盘容量、温度、运行时间。只读 /proc 与 /sys，不执行任何外部命令；速率来自两次采样的差值。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: {
        schema: STATUS_SCHEMA,
        render: (_args, value) => [{ type: 'text', text: String(value?.summary || '暂无数据') }],
      },
      async execute() {
        const snap = await sampleFresh(sampler)
        return toToolResult(snap)
      },
    })
    return true
  } catch (error) {
    deps.warn?.(`工具 server_status 注册失败：${error?.message || error}`)
    return false
  }
}
