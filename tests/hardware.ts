// Run explicitly with --screen. Never run as part of pnpm test.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { loadGsm, loadHid, snapshot } from '../src/app/native'
import { Playback, synchronizer } from '../src/app/sync'
import { connect, owned, supported } from '../src/devices/pixelbar'
import { Screen, stableRead } from '../src/devices/screen'
import { Cache, tags } from '../src/lyrics'
import { choose } from '../src/providers/gsmtc'

async function testScreen() {
  assert.equal(process.argv[2], '--screen')
  const hid = loadHid()
  const gsm = loadGsm()
  assert(!choose(JSON.parse(gsm())), '请在无真实播放会话时进行此测试')
  mkdirSync(dirname(snapshot), { recursive: true })
  const open = () => connect(hid)
  const screen = new Screen(snapshot, open)
  screen.checkPending()
  function read() {
    const h = open()
    try { return stableRead(h) } finally { h.close() }
  }
  const original = read()
  assert(supported(original))
  console.log('before', original)
  let playback: Playback | undefined
  const cache = new Cache(async () => tags('[00:00]Halo\n[00:01]PixelBar'))
  const sync = synchronizer(() => playback, screen, cache)
  const rss: number[] = []
  const cpu = process.cpuUsage()
  const start = performance.now()
  const stop = new AbortController()
  process.on('SIGINT', () => stop.abort())
  try {
    let taken = false
    for (const [state, id, ms, duration] of [
      ['paused', '1', 0, 300], ['playing', '1', 0, 1600], ['paused', '1', 0, 1800],
      ['playing', '1', 1200, 1100], ['playing', '2', 0, 1200], ['stopped', '2', 0, 1550],
      ['waiting', '', 0, 1200]
    ] as const) {
      playback = id ? { id, title: 'fixture', state, ms } : undefined
      const until = performance.now() + duration
      do {
        stop.signal.throwIfAborted()
        sync.poll()
        rss.push(process.memoryUsage.rss())
        await pause(80)
      } while (performance.now() < until)
      const current = read()
      taken ||= state === 'playing'
      console.log(state, current)
      assert.equal(current, taken ? owned(original) : original)
      assert.equal(existsSync(snapshot), taken)
    }
  } finally {
    sync.stop()
    screen.finish()
  }
  assert(!existsSync(snapshot))
  const after = read()
  assert.equal(after, original)
  const elapsed = performance.now() - start
  const used = process.cpuUsage(cpu)
  console.log('after', after, 'elapsed ms', Math.round(elapsed), 'samples', rss.length,
    'mean MiB', (rss.reduce((a,b) => a+b) / rss.length / 1048576).toFixed(2),
    'max MiB', (Math.max(...rss) / 1048576).toFixed(2), 'cpu ms', (used.user + used.system) / 1000)
}

testScreen().catch(error => { console.error(error); process.exitCode = 1 })
