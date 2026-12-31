import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply } from '../lib/index.js'
import { buildView } from '../lib/view.js'
import { toPanelData, emptyPanelData } from '../lib/present.js'
import { readState, effectiveInterval, nextInterval } from '../lib/state.js'

const LIB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib')

function fakeCtx(capture = {}) {
  const services = {
    dshGo: {
      panel: (id, spec) => {
        capture.panel = { id, spec }
        return () => {
          capture.closed = true
        }
      },
      refresh: () => {},
    },
    tools: {
      register: (def) => {
        capture.tool = def
      },
    },
    commands: {
      register: (def) => {
        capture.command = def
      },
    },
  }
  return {
    get: (name, fallback) => services[name] ?? fallback ?? null,
    effect: (fn) => {
      capture.effect = fn
    },
  }
}

test('视图骨架只有绑定，不做采样', () => {
  const view = buildView()
  assert.equal(view.type, 'stack')
  const types = view.children.map((c) => c.type)
  assert.ok(types.includes('callout'))
  assert.ok(types.filter((t) => t === 'metric').length >= 5)
  assert.ok(types.includes('actions'))
  const json = JSON.stringify(view)
  assert.ok(json.includes('data.cpuText'))
  assert.ok(json.includes('data.buttonItems'))
})

test('空占位数据字段齐全', () => {
  const data = emptyPanelData(4000)
  for (const key of ['summary', 'cpuText', 'memText', 'netText', 'diskText', 'tempText', 'uptimeText', 'buttonItems']) {
    assert.ok(key in data, key)
  }
  assert.equal(data.buttonItems.length, 2)
})

test('面板：打开才采样，取消订阅后不再发数据', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-status-home-'))
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 })
  const capture = {}
  const result = apply(fakeCtx(capture), { home, diskPaths: [os.tmpdir()], temperature: false })
  assert.equal(result.native, true)
  assert.equal(result.tools, true)
  assert.equal(result.commands, true)
  assert.equal(capture.panel.id, 'status')
  assert.equal(typeof capture.panel.spec.view, 'function')

  const emitted = []
  const stop = capture.panel.spec.data({}, (data) => emitted.push(data))
  assert.equal(emitted.length, 1, '打开面板立即推一拍')
  assert.equal(emitted[0].netText, '采样中…')

  t.mock.timers.tick(1000)
  assert.equal(emitted.length, 2, '1 秒后第二拍给出速率')
  assert.match(emitted[1].cpuText, /%$/)
  assert.match(emitted[1].netText, /↓/)
  assert.match(emitted[1].updatedText, /更新于/)

  t.mock.timers.tick(2999)
  assert.equal(emitted.length, 2, '未到 4 秒间隔不采样')
  t.mock.timers.tick(1)
  assert.equal(emitted.length, 3, '4 秒定时器到点采样')

  stop()
  t.mock.timers.tick(20_000)
  assert.equal(emitted.length, 3, '取消订阅后必须停表')
  t.mock.timers.reset()
  fs.rmSync(home, { recursive: true, force: true })
})

test('桥接晚于插件加载：等服务出现后自动注册面板', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-status-late-'))
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 })
  let bridge = null
  let captured = null
  const ctx = {
    get: (name) => (name === 'dshGo' ? bridge : null),
    effect: () => {},
  }
  const result = apply(ctx, { home, diskPaths: [os.tmpdir()], temperature: false })
  assert.equal(result.native, false, '桥接还没出现时不注册')
  bridge = { panel: (id, spec) => { captured = { id, spec }; return () => {} } }
  t.mock.timers.tick(200)
  assert.ok(captured, '轮询到桥接后完成注册')
  assert.equal(captured.id, 'status')
  const emitted = []
  const stop = captured.spec.data({}, (d) => emitted.push(d))
  assert.equal(emitted.length, 1)
  stop()
  t.mock.timers.tick(20_000)
  assert.equal(emitted.length, 1)
  t.mock.timers.reset()
  fs.rmSync(home, { recursive: true, force: true })
})

test('面板动作：立即刷新与循环切换间隔（写 state 并重新定时）', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-status-actions-'))
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 })
  const capture = {}
  apply(fakeCtx(capture), { home, diskPaths: [os.tmpdir()], temperature: false })
  const emitted = []
  const stop = capture.panel.spec.data({}, (d) => emitted.push(d))
  const { actions } = capture.panel.spec

  // 刚采样过，立即刷新不会重复打点
  const first = actions.refresh()
  assert.equal(first.toast, '刚刚已刷新')
  t.mock.timers.tick(4000)
  const before = emitted.length
  t.mock.timers.tick(1000)
  const second = actions.refresh()
  assert.equal(second.toast, '已刷新')
  assert.equal(emitted.length, before + 1)

  const cycled = actions.cycleInterval()
  assert.equal(cycled.toast, '刷新间隔 5 秒')
  assert.equal(readState(home).intervalMs, 5000)
  assert.equal(effectiveInterval({ intervalMs: 4000 }, home), 5000)
  assert.match(cycled.patch.buttonItems[1].label, /5 秒/)

  // 新间隔生效：4 秒时不再触发，5 秒时才触发
  const n = emitted.length
  t.mock.timers.tick(4999)
  assert.equal(emitted.length, n)
  t.mock.timers.tick(1)
  assert.equal(emitted.length, n + 1)

  stop()
  t.mock.timers.reset()
  fs.rmSync(home, { recursive: true, force: true })
})

test('原始采样经 toPanelData 得到面板字段', () => {
  const snap = {
    at: Date.now(), host: 'box', kernel: '6.1.0', cores: 4, uptimeSec: 7200,
    cpu: { pct: 12.34 },
    load: { one: 0.5, five: 0.4, fifteen: 0.3, running: 1, total: 200 },
    mem: { total: 8 * 1024 ** 3, used: 4 * 1024 ** 3, available: 4 * 1024 ** 3, pct: 50, swapTotal: 0, swapUsed: 0 },
    net: { rxRate: 2048, txRate: 1024, rxTotal: 1024 ** 3, txTotal: 1024 ** 2, interfaces: 1 },
    disks: [
      { path: '/', total: 100 * 1024 ** 3, used: 40 * 1024 ** 3, free: 60 * 1024 ** 3, pct: 40 },
      { path: '/home', total: 500 * 1024 ** 3, used: 5 * 1024 ** 3, free: 495 * 1024 ** 3, pct: 1 },
    ],
    tempC: 45, sampleMs: 0.31,
  }
  const data = toPanelData(snap, { intervalMs: 4000 })
  assert.equal(data.tone, 'good')
  assert.equal(data.cpuText, '12.3%')
  assert.match(data.memText, /50\.0%/)
  assert.match(data.netText, /2\.0 KB\/s/)
  assert.match(data.diskText, /40\.0%/)
  assert.match(data.diskText, /\/home 1\.0%/)
  assert.match(data.diskRootText, /^40\.0%/)
  assert.match(data.diskRootCaption, /剩余 60\.0 GB/)
  assert.match(data.diskHomeText, /^1\.0%/)
  assert.match(data.diskHomeCaption, /剩余 495\.0 GB/)
  assert.equal(data.tempText, '45.0°C')
  assert.equal(data.uptimeText, '2 小时 0 分')
  assert.match(data.updatedText, /每 4 秒/)

  const hot = toPanelData({ ...snap, cpu: { pct: 95 } }, { intervalMs: 5000 })
  assert.equal(hot.tone, 'bad')
  assert.equal(hot.cpuTone, 'bad')
})

test('工具 server_status 与命令 serverstatus 注册并返回文本', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-status-tool-'))
  const capture = {}
  apply(fakeCtx(capture), { home, diskPaths: [os.tmpdir()], temperature: false })
  assert.equal(capture.tool.name, 'server_status')
  assert.equal(capture.command.name, 'serverstatus')

  const value = await capture.tool.execute({})
  assert.equal(typeof value.host, 'string')
  assert.equal(typeof value.summary, 'string')
  assert.match(value.summary, /服务器状态/)
  assert.ok(value.memory.totalBytes > 0)
  assert.ok(Array.isArray(value.disks))
  const rendered = capture.tool.output.render({}, value)
  assert.equal(rendered[0].type, 'text')

  const res = await capture.command.handler({ rawInput: '' })
  assert.equal(res.kind, 'success')
  assert.match(res.text, /CPU：/)
  fs.rmSync(home, { recursive: true, force: true })
})

test('lib 里没有任何 spawn 外部命令的调用', () => {
  for (const name of fs.readdirSync(LIB_DIR)) {
    if (!name.endsWith('.js')) continue
    const src = fs.readFileSync(path.join(LIB_DIR, name), 'utf8')
    assert.ok(!/node:child_process/.test(src), `${name} 不应引入 child_process`)
    assert.ok(!/\bexecSync\b|\bexecFile\b|\bspawnSync\b|\bspawn\(/.test(src), `${name} 不应 spawn 进程`)
    assert.ok(!/node:net|node:http/.test(src), `${name} 不应发起网络请求`)
  }
})

test('无桥接 / 无工具宿主也能加载（降级不报错）', () => {
  const ctx = { get: () => null, effect: () => {} }
  const result = apply(ctx, { home: fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-status-bare-')) })
  assert.deepEqual(result, { native: false, tools: false, commands: false })
})

test('nextInterval 覆盖候选表', () => {
  const seen = []
  let cur = 2000
  for (let i = 0; i < 5; i += 1) {
    seen.push(cur)
    cur = nextInterval(cur)
  }
  assert.deepEqual(seen, [2000, 4000, 5000, 10000, 30000])
})
