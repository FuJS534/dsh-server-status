// 命令：/serverstatus——终端里也能一眼看状态。
import { Sampler } from './sampler.js'
import { formatPlainText } from './present.js'
import { sampleFresh } from './tools.js'

export function registerCommands(ctx, deps) {
  const commands = typeof ctx?.get === 'function' ? ctx.get('commands', false) : ctx?.commands
  if (!commands || typeof commands.register !== 'function' || deps.config?.commands === false) return false
  const sampler = new Sampler({
    diskPaths: deps.config?.diskPaths,
    thermal: deps.config?.temperature !== false,
    skipIfaces: deps.config?.skipIfaces,
  })
  try {
    commands.register({
      name: 'serverstatus',
      description: '查看服务器状态：CPU / 内存 / 负载 / 网络 / 磁盘 / 温度 / 运行时间（只读 /proc 与 /sys）',
      input: { hint: '' },
      handler: async () => {
        try {
          const snap = await sampleFresh(sampler)
          return { kind: 'success', text: formatPlainText(snap) }
        } catch (error) {
          return { kind: 'error', text: `[dsh-server-status] ${error?.message || error}` }
        }
      },
    })
    return true
  } catch (error) {
    deps.warn?.(`命令 /serverstatus 注册失败：${error?.message || error}`)
    return false
  }
}
