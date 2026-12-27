import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { frame, layout, owned, Panel, scene, supported } from './pixelbar'

export function stableRead(h: Panel) {
  const value = h.read()
  assert.equal(h.read(), value, '屏幕配置不稳定')
  return value
}

function saved(file: string, h: Panel, local?: string) {
  const { id, original, pid } = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert(id === h.id && supported(original) && Number.isSafeInteger(pid) && pid > 0, '快照或设备指纹不匹配')
  if (local) {
    assert(pid === process.pid && original === local, '屏幕快照已改变')
  } else {
    try {
      process.kill(pid, 0)
      throw Error('上次接管屏幕的进程仍在运行')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e
    }
  }
  return original as string
}

function archive(file: string) {
  console.warn('检测到外部改屏，保留当前配置并停止写入')
  fs.renameSync(file, file + '.changed-' + Date.now())
}

export class Screen {
  private h?: Panel
  private original?: string
  private blocked = false
  private nextCheck = 0
  private last?: Buffer
  private lastText?: string
  private lastError = ''

  constructor(private file: string, private open: () => Panel) {}

  get status() {
    return this.blocked ? 'blocked' : this.h ? 'connected' : this.lastError ? 'retrying' : 'idle'
  }

  get showingText() { return !!this.last?.[7] }

  checkPending() {
    if (!fs.existsSync(this.file)) return
    const h = this.open()
    try {
      const original = saved(this.file, h)
      const state = stableRead(h) === owned(original) ? '待恢复原屏' : '屏幕配置已变化'
      throw Error(state + '，请执行 recover 核对上次快照')
    } finally { h.close() }
  }

  private close() {
    const h = this.h
    this.h = this.last = undefined
    this.lastText = undefined
    this.nextCheck = 0
    h?.close()
  }

  private relinquish() {
    this.blocked = true
    this.original = undefined
    this.close()
    archive(this.file)
  }

  tick(now: number, text?: string) {
    if (this.blocked || (text === undefined && !this.original)) return
    if (!this.h && now < this.nextCheck) return
    try {
      if (!this.h) {
        this.h = this.open()
        if (this.original) saved(this.file, this.h, this.original)
      }
      const h = this.h
      const packet = text === undefined || text === this.lastText ? undefined : frame(text)
      const changed = packet && !this.last?.equals(packet)
      if (!this.original) {
        const original = stableRead(h)
        if (!supported(original)) {
          this.blocked = true
          this.close()
          console.error('仅支持白色时钟 04 和粉色时钟 03。已停止写屏，调整后请重启工具')
          return
        }
        const record = JSON.stringify({ id: h.id, original, pid: process.pid })
        fs.writeFileSync(this.file, record, { flag: 'wx', flush: true })
        assert.equal(fs.readFileSync(this.file, 'utf8'), record)
        this.original = original
        if (h.read() !== original) return this.relinquish()
        h.set(layout(original))
        assert.equal(stableRead(h), owned(original), '文字布局未生效')
        this.nextCheck = now + 1000
        console.log('已保存原屏并接管')
      } else if (now >= this.nextCheck || changed) {
        if (h.read() !== owned(this.original)) return this.relinquish()
        this.nextCheck = now + 1000
      }
      if (changed) {
        h.text(packet)
        this.last = packet
      }
      if (text !== undefined) this.lastText = text
      if (this.lastError) console.log('音箱已重新连接')
      this.lastError = ''
    } catch (e) {
      this.close()
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw Error('已有屏幕快照，拒绝重复接管')
      this.nextCheck = now + 1500
      const message = e instanceof Error ? e.message : String(e)
      if (message !== this.lastError) console.warn('音箱连接或读写失败，将重试', message)
      this.lastError = message
    }
  }

  finish() {
    this.close()
    if (this.original) this.recover()
  }

  recover() {
    if (!fs.existsSync(this.file)) {
      assert(!this.original, '屏幕快照丢失，已停止写入')
      console.log('没有待恢复的屏幕快照')
      return
    }
    const h = this.open()
    try {
      const original = saved(this.file, h, this.original)
      const current = stableRead(h)
      if (current === owned(original)) {
        // EF 确认丢失时，以两次 EE 实际回读判断写回是否成功。
        try { h.set(scene(original)) } catch { console.warn('未收到恢复确认，正在回读') }
        assert.equal(stableRead(h), original, '未能确认原屏恢复，已保留快照')
      } else if (current !== original) {
        // 托盘恢复后仍会继续轮询，保留离线期间用户选择的新屏。
        return this.relinquish()
      }
      fs.unlinkSync(this.file)
      this.original = undefined
      console.log('原屏已恢复并核对')
    } finally { h.close() }
  }
}
