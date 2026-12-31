// dsh-go 原生面板注册：只在面板被订阅（data 回调）时采样，取消订阅立即停表。
// 没有 dsh-go 桥接的宿主（网页 / 纯终端）走不到这里，工具与命令照常可用。
//
// 桥接服务（dshGo）是 dsh-go-bridge 插件提供的：本插件可能比它先加载，
// 启动那一拍 ctx.get('dshGo') 还是空的。所以拿不到时每 200ms 再试一次（最多 30 秒），
// 拿到就注册面板；只留下一个 unref 的等待定时器，没有采样开销。
import { Sampler } from './sampler.js'
import { buildView, PANEL_ID } from './view.js'
import { toPanelData, emptyPanelData, buttonItems } from './present.js'
import { effectiveInterval, nextInterval, writeState, dshHome } from './state.js'
import { fmtInterval } from './format.js'

const FAST_SECOND_SAMPLE_MS = 1000
const MIN_FORCE_GAP_MS = 500
const BRIDGE_WAIT_MS = 200
const BRIDGE_WAIT_TIMEOUT_MS = 30_000

export function installNative(ctx, deps) {
  const { config, warn } = deps
  const home = deps.home || dshHome()
  const sessions = new Set()
  const cleanups = []
  let registered = false
  let waitTimer = null
  let disposed = false

  const makeSampler = () => new Sampler({
    diskPaths: config?.diskPaths,
    thermal: config?.temperature !== false,
    skipIfaces: config?.skipIfaces,
  })

  const createSession = (emit) => {
    const session = {
      sampler: makeSampler(),
      emit,
      stopped: false,
      intervalMs: effectiveInterval(config, home),
      timer: null,
      firstTimer: null,
      lastData: null,
      lastAt: 0,
      push() {
        if (this.stopped) return
        const now = Date.now()
        if (this.lastAt && now - this.lastAt < MIN_FORCE_GAP_MS) return
        let data
        try {
          data = toPanelData(this.sampler.sample(), { intervalMs: this.intervalMs })
        } catch (error) {
          data = { ...emptyPanelData(this.intervalMs), tone: 'warn', summary: `采样失败：${error?.message || error}` }
          warn?.(`采样失败：${error?.message || error}`)
        }
        this.lastData = data
        this.lastAt = now
        try {
          emit(data)
        } catch {
          /* 面板已经关掉 */
        }
      },
      schedule() {
        if (this.timer) clearInterval(this.timer)
        this.timer = setInterval(() => this.push(), this.intervalMs)
        if (typeof this.timer.unref === 'function') this.timer.unref()
      },
      start() {
        this.push()
        // 首次打开 1 秒后再采一次：CPU 与网速立刻有意义，不用等满一个采集周期。
        this.firstTimer = setTimeout(() => this.push(), FAST_SECOND_SAMPLE_MS)
        if (typeof this.firstTimer.unref === 'function') this.firstTimer.unref()
        this.schedule()
      },
      reschedule(ms) {
        this.intervalMs = ms
        this.schedule()
      },
      force() {
        if (this.stopped) return false
        if (this.lastAt && Date.now() - this.lastAt < MIN_FORCE_GAP_MS) {
          try {
            emit(this.lastData)
          } catch { /* 已关闭 */ }
          return false
        }
        this.push()
        return true
      },
      stop() {
        this.stopped = true
        if (this.firstTimer) clearTimeout(this.firstTimer)
        if (this.timer) clearInterval(this.timer)
        this.firstTimer = null
        this.timer = null
        this.sampler.reset()
        sessions.delete(this)
      },
    }
    return session
  }

  const registerWith = (go) => {
    const off = go.panel(PANEL_ID, {
      view: () => buildView(),
      data: (_scope, emit) => {
        // 订阅开始：App 打开面板时调用。这里才建采样器、起定时器。
        const session = createSession(emit)
        sessions.add(session)
        session.start()
        // 订阅结束（面板关闭 / App 断开 / 插件卸载）：清掉全部定时器。
        return () => session.stop()
      },
      actions: {
        refresh: () => {
          let refreshed = 0
          for (const session of sessions) {
            if (session.force()) refreshed += 1
          }
          return { toast: refreshed ? '已刷新' : '刚刚已刷新' }
        },
        cycleInterval: () => {
          const next = nextInterval(effectiveInterval(config, home))
          writeState({ intervalMs: next }, home)
          const items = buttonItems(next)
          for (const session of sessions) {
            session.reschedule(next)
            if (session.lastData) {
              session.lastData = { ...session.lastData, buttonItems: items }
              try {
                session.emit(session.lastData)
              } catch { /* 已关闭 */ }
            }
          }
          return { toast: `刷新间隔 ${fmtInterval(next)}`, patch: { buttonItems: items } }
        },
      },
    })
    if (typeof off === 'function') cleanups.push(off)
  }

  const tryRegister = () => {
    if (disposed || registered) return true
    const go = typeof ctx?.get === 'function' ? ctx.get('dshGo', false) : null
    if (!go || typeof go !== 'object' || typeof go.panel !== 'function') return false
    try {
      registerWith(go)
      registered = true
      return true
    } catch (error) {
      warn?.(`面板注册失败：${error?.message || error}`)
      return false
    }
  }

  const dispose = () => {
    disposed = true
    if (waitTimer) clearInterval(waitTimer)
    waitTimer = null
    for (const session of [...sessions]) session.stop()
    for (const off of cleanups.splice(0)) {
      try {
        off()
      } catch { /* 已经没了 */ }
    }
  }

  try {
    if (typeof ctx?.effect === 'function') ctx.effect(() => dispose, 'dsh-server-status: panel timers')
  } catch {
    /* 没有 effect 就靠 App 的取消订阅回调清理 */
  }

  if (!tryRegister()) {
    const started = Date.now()
    waitTimer = setInterval(() => {
      if (disposed) {
        clearInterval(waitTimer)
        waitTimer = null
        return
      }
      if (tryRegister()) {
        clearInterval(waitTimer)
        waitTimer = null
      } else if (Date.now() - started > BRIDGE_WAIT_TIMEOUT_MS) {
        clearInterval(waitTimer)
        waitTimer = null
      }
    }, BRIDGE_WAIT_MS)
    if (typeof waitTimer.unref === 'function') waitTimer.unref()
  }
  return registered
}

/** 供测试用：通过一个假桥接拿到面板 spec（验证订阅时采样、断开后停表）。 */
export function createPanelSession(emit, options = {}) {
  const fakeCtx = {
    get: (name) => (name === 'dshGo' ? {
      panel: (_id, spec) => {
        spec.data({}, emit)
        return () => {}
      },
    } : null),
  }
  const ok = installNative(fakeCtx, { config: options.config || {}, home: options.home || dshHome(), warn: options.warn })
  return { ok }
}
