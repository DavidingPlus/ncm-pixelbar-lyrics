export interface Session {
  app: string
  genres: string[]
  title: string
  token: number
  status: number
  rate: number
  start: number
  end: number
  pos: number
  utc: number
}

export function song(s: Session) {
  const ids = s.genres?.filter(x => /^NCM-[1-9]\d*$/.test(x))
  return ids?.length === 1 ? ids[0].slice(4) : undefined
}

export function choose(rows: (Session | { error: number })[]) {
  const matches = rows.filter((s): s is Session =>
    'app' in s && /(?:^|[\\/])cloudmusic\.exe$/i.test(s.app) && !!song(s))
  return matches.length === 1 && !rows.some(s => 'error' in s) ? matches[0] : undefined
}

// InfLink 切歌时可能先发布新时长，后发布新曲号。回零后也要等下一次时间轴更新。
export class Gate {
  private id?: string
  private end = 0
  private last = 0
  private resetAt?: number

  accept(id: string, end: number, pos: number, utc: number) {
    if (this.id !== id) {
      this.id = id
      this.end = end
      this.last = pos
      this.resetAt = utc
    }
    if (end !== this.end) return false
    if (pos < 1000 && this.last > 3000) this.resetAt = utc
    this.last = pos
    if (this.resetAt !== undefined && utc <= this.resetAt) return false
    this.resetAt = undefined
    return true
  }
}

export class Timeline {
  private anchor?: { key: string, age: number, at: number }
  private frozen?: { key: string, until: number }

  position(s: Session | undefined, utc: number, mono: number) {
    if (!s || !(s.end > 0 && s.pos >= s.start && s.pos <= s.end) || ![4, 5].includes(s.status)) {
      this.anchor = this.frozen = undefined
      return
    }
    const stamp = [s.token, song(s), s.pos, s.utc].join('/')
    if (s.status === 5) {
      this.frozen = { key: stamp, until: mono + 1500 }
      this.anchor = undefined
      return s.pos
    }
    // 继续播放的状态可能早于首个新锚点到达。
    if (this.frozen?.key === stamp && mono <= this.frozen.until) return s.pos
    this.frozen = undefined
    const key = stamp + '/' + s.rate
    if (this.anchor?.key !== key) this.anchor = { key, at: mono, age: utc - s.utc }
    const age = this.anchor.age + mono - this.anchor.at
    if (age < -50 || age > 3000 || !(s.rate > 0) || !Number.isFinite(age)) return
    return Math.min(s.end, Math.round(s.pos + Math.max(0, age) * s.rate))
  }
}

export function gsmtc(read: () => string) {
  const timeline = new Timeline()
  let gate = new Gate()
  let token: number | undefined
  return () => {
    const s = choose(JSON.parse(read()))
    const pos = timeline.position(s, Date.now(), performance.now())
    if (s?.token !== token) {
      gate = new Gate()
      token = s?.token
    }
    if (!s) return
    const id = song(s)!
    const stable = s.end > 0 && gate.accept(id, s.end, s.pos, s.utc)
    const state = s.status === 4 ? 'playing' : s.status === 5 ? 'paused' : 'stopped'
    return { id, title: s.title, state, ms: stable ? pos : undefined }
  }
}
