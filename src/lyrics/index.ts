export function tags(text: string) {
  const rows: { ms: number, text: string }[] = []
  for (const line of text.split(/\r?\n/)) {
    const content = line.replace(/^(\[[^\]]+\])+/, '')
    for (const m of line.matchAll(/\[(\d+):([0-5]\d)(?:\.(\d{1,3}))?\]/g)) {
      const ms = (+m[1] * 60 + +m[2]) * 1000 + Number((m[3] ?? '').padEnd(3, '0'))
      if (Number.isSafeInteger(ms)) rows.push({ ms, text: content })
    }
  }
  return rows.sort((a, b) => a.ms - b.ms)
}

type Rows = ReturnType<typeof tags>

export async function lyrics(id: string, signal: AbortSignal) {
  if (!/^[1-9]\d*$/.test(id)) return []
  const res = await fetch('https://music.163.com/api/song/lyric?id=' + id + '&lv=-1', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]), redirect: 'error'
  })
  if (!res.ok) throw Error('HTTP ' + res.status)
  const body = await res.json() as { code: number, lrc?: { lyric?: string } }
  if (body.code !== 200) throw Error('歌词接口返回异常')
  return tags(body.lrc?.lyric ?? '')
}

export class Cache {
  private recent = new Map<string, Rows>()
  private id?: string
  private request?: AbortController
  private retryAt = Infinity
  private rows: Rows = []

  constructor(private get = lyrics) {}

  get status() {
    if (this.rows.length) return 'playing'
    if (this.id && this.recent.has(this.id)) return 'noLyrics'
    return Number.isFinite(this.retryAt) ? 'retry' : 'loading'
  }

  async load(id?: string, now = performance.now()) {
    if (this.id === id && now < this.retryAt) return
    this.request?.abort()
    this.id = id
    this.retryAt = Infinity
    this.rows = []
    if (!id) return
    const cached = this.recent.get(id)
    if (cached) {
      this.rows = cached
      return
    }
    const req = this.request = new AbortController()
    try {
      const rows = await this.get(id, req.signal)
      if (req.signal.aborted) return
      this.rows = rows
      this.recent.set(id, rows)
      if (this.recent.size > 4) this.recent.delete(this.recent.keys().next().value!)
      if (!rows.length) console.log('当前曲目没有时间轴歌词')
    } catch (error) {
      if (req.signal.aborted) return
      this.retryAt = performance.now() + 30000
      console.error('歌词请求失败，30 秒后重试', error instanceof Error ? error.message : '')
    }
  }

  line(ms?: number) {
    if (ms === undefined) return ''
    return this.rows.findLast(row => row.ms <= ms)?.text ?? ''
  }
}
