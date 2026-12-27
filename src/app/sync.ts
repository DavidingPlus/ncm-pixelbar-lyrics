import { Cache } from '../lyrics'

export interface Playback {
  id: string
  title: string
  state: string
  ms?: number
}

export function synchronizer(read: () => Playback | undefined,
  screen: { tick(now: number, text?: string): void }, cache = new Cache()) {
  let status = ''
  let track: string | undefined
  let error = ''
  return {
    poll() {
      let current
      try {
        current = read()
        error = ''
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        if (message !== error) console.error('GSMTC 读取失败，将重试', message)
        error = message
      }
      const state = current?.state ?? 'waiting'
      if (state !== status || track !== current?.id) {
        status = state
        track = current?.id
        console.log(state, current?.title ?? '等待网易云媒体会话')
      }
      void cache.load(current?.id)
      screen.tick(performance.now(), current?.state === 'playing' ? cache.line(current.ms) : undefined)
      return state === 'playing' ? cache.status : state
    },
    stop() { void cache.load() }
  }
}
