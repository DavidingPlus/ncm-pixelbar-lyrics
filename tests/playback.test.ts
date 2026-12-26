import assert from 'node:assert/strict'
import test from 'node:test'
import { Playback, synchronizer } from '../src/app/sync'
import { Cache, lyrics, tags } from '../src/lyrics'
import { choose, Gate, gsmtc, song, Timeline } from '../src/providers/gsmtc'

const s = { app: 'cloudmusic.exe', genres: ['pop', 'NCM-123'], title: 'fixture', token: 1, status: 4,
  pos: 1000, start: 0, end: 5000, utc: 100, rate: 1 }

test('GSMTC unique target, foreground independent, invalid IDs and ambiguous sessions', () => {
  assert.equal(song(s), '123')
  for (const genres of [['NCM-0'], ['NCM--1'], ['NCM-123x'], ['NCM-1', 'NCM-2'], []])
    assert.equal(choose([{ ...s, genres }]), undefined)
  assert.equal(choose([s, { ...s, app: 'other.exe' }]), s)
  assert.equal(choose([s, s]), undefined)
  assert.equal(choose([s, { error: 1 }]), undefined)
  assert.equal(choose([{ ...s, app: 'fakecloudmusic.exe' }]), undefined)
})

test('monotonic anchor, forward/backward seek, age limit, pause and first fresh anchor', () => {
  const timeline = new Timeline()
  assert.equal(timeline.position(s, 120, 10), 1020)
  assert.equal(timeline.position(s, 600000, 110), 1120)
  assert.equal(timeline.position(s, 3200, 3110), undefined)
  assert.equal(timeline.position({ ...s, status: 5 }, 3200, 3110), 1000)
  assert.equal(timeline.position(s, 4000, 3200), 1000)
  assert.equal(timeline.position(s, 5000, 4900), undefined)
  assert.equal(timeline.position(undefined, 5000, 5000), undefined)
  assert.equal(timeline.position({ ...s, utc: 6000 }, 5000, 5100), undefined)
  assert.equal(timeline.position({ ...s, pos: 4100, utc: 6001 }, 6011, 6100), 4110)
  assert.equal(timeline.position({ ...s, pos: 500, utc: 6101 }, 6111, 6200), 510)
  // Phase 4.1 后台暂停恢复时的三个采样。
  const paused = { ...s, pos: 74296, end: 245600, utc: 1000 }
  assert.equal(timeline.position({ ...paused, status: 5 }, 5900, 6300), 74296)
  assert.equal(timeline.position(paused, 6000, 6400), 74296)
  assert.equal(timeline.position({ ...paused, utc: 6080, pos: 74986 }, 6100, 6500), 75006)
})

test('old ID with new duration, new ID and same-duration loop reset', () => {
  const gate = new Gate()
  assert(!gate.accept('1', 10000, 4100, 1))
  assert(gate.accept('1', 10000, 5200, 2))
  assert(!gate.accept('1', 20000, 0, 3))
  assert(!gate.accept('1', 20000, 1200, 4))
  assert(!gate.accept('2', 20000, 1200, 4))
  assert(gate.accept('2', 20000, 4000, 5))
  assert(!gate.accept('2', 20000, 0, 6))
  assert(!gate.accept('2', 20000, 0, 6))
  assert(gate.accept('2', 20000, 1000, 7))
})

test('GSMTC session loss and replacement require a fresh anchor', () => {
  let rows = [{ ...s, utc: Date.now() - 100 }]
  const read = gsmtc(() => JSON.stringify(rows))
  assert.equal(read()?.ms, undefined)
  rows[0].utc++
  assert(read()!.ms! >= 1000)
  rows = []
  assert.equal(read(), undefined)
  rows = [{ ...s, token: 2, utc: Date.now() - 50 }]
  assert.equal(read()?.ms, undefined)
  rows[0].utc++
  assert(read()!.ms! >= 1000)
})

test('LRC multiple timestamps, fractions and intentional blank lines', () => {
  assert.deepEqual(tags('[ti:meta]\n[00:04.5][00:02.05]A\r\n[00:03.004]\n[00:60]invalid'),
    [{ ms: 2050, text: 'A' }, { ms: 3004, text: '' }, { ms: 4500, text: 'A' }])
})

test('switch cancels stale requests, cache includes empty responses and has a fixed limit', async () => {
  let calls = 0
  let slow!: AbortSignal
  const cache = new Cache(async (id, signal) => {
    calls++
    if (id === '1') { slow = signal; await Promise.resolve() }
    return id === '3' ? [] : tags('[00:00.100]' + id + '\n[00:02.5]row')
  })
  await Promise.all([cache.load('1'), cache.load('2'), cache.load('2')])
  assert(slow.aborted)
  assert.deepEqual([99, 100, 2500, 1500, undefined].map(t => cache.line(t)), ['', '2', 'row', '2', ''])
  for (const id of ['3', '2', '3']) await cache.load(id)
  assert.equal(cache.line(4000), '')
  assert.equal(calls, 3)
  for (const id of ['4', '5', '6', '2']) await cache.load(id)
  assert.equal(calls, 7)
})

test('native fetch HTTP errors, no lyric, timeout and recovery without polling storm', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  const signal = new AbortController().signal
  assert.deepEqual(await lyrics('bad', signal), [])
  assert.equal(request.mock.callCount(), 0)
  await assert.rejects(lyrics('2', signal), /HTTP 503/)
  request.mock.mockImplementation(async () => Response.json({ code: 200, nolyric: true }))
  assert.deepEqual(await lyrics('2', signal), [])
  request.mock.mockImplementation(async () => { throw new DOMException('timeout', 'TimeoutError') })
  const cache = new Cache()
  await cache.load('2')
  await cache.load('2')
  assert.equal(cache.line(0), '')
  assert.equal(request.mock.callCount(), 3)
  request.mock.mockImplementation(async () => Response.json({ code: 200, lrc: { lyric: '[00:00]A' } }))
  await cache.load('2', performance.now() + 31000)
  assert.equal(cache.line(0), 'A')
})

test('app holds on pause, stop and missing session, clears on new song without lyrics', async () => {
  let current: Playback | undefined
  const out: (string | undefined)[] = []
  const cache = new Cache(async id => id === '1' ? tags('[00:00]A\n[00:01]B') : [])
  const app = synchronizer(() => current, { tick: (_, text) => out.push(text) }, cache)
  for (const [state, ms] of [['playing', 0], ['playing', 0], ['paused', 0], ['playing', 1200],
    ['playing', 0], ['stopped', 0], ['waiting', 0], ['playing', 1200], ['playing', 2000]] as const) {
    current = state === 'waiting' ? undefined : { id: ms === 2000 ? '2' : '1', title: 'fixture', state, ms }
    app.poll()
    await Promise.resolve()
  }
  app.stop()
  assert.deepEqual(out, ['', 'A', undefined, 'B', 'A', undefined, undefined, 'B', ''])
})
