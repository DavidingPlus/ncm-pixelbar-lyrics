import assert from 'node:assert/strict'
import test from 'node:test'
import { label, playerLabel } from '../src/app/tray'
import { synchronizer } from '../src/app/sync'
import { Cache, tags } from '../src/lyrics'

test('tray gives recovery and device protections priority over playback', () => {
  assert.match(label('installed', true, 'idle', false, 'playing'), /恢复/)
  assert.match(label('installed', false, 'blocked', true, 'playing'), /停止写屏/)
  assert.match(label('absent', false, 'idle', true, 'waiting'), /安装/)
  assert.match(label('incomplete', false, 'idle', true, 'waiting'), /修复/)
  assert.match(label('installed', false, 'retrying', false, 'playing'), /连接音箱/)
  for (const [state, text] of [['waiting', '等待'], ['playing', '歌词同步中'], ['paused', '暂停'], ['stopped', '停止']])
    assert(label('installed', false, 'connected', true, state).includes(text))
})

test('tray reports playback independently of lyric availability', () => {
  for (const state of ['playing', 'loading', 'noLyrics', 'retry'])
    assert.equal(playerLabel(state), '正在播放')
  assert.equal(playerLabel('paused'), '已暂停')
  assert.equal(playerLabel('stopped'), '已停止')
  assert.equal(playerLabel('waiting'), '无有效会话')
})

test('tray distinguishes pending, missing and failed lyrics from an active timeline', async () => {
  const current = { id: '1', title: '', state: 'playing', ms: 0 }
  const cache = new Cache(async id => {
    if (id === '3') throw Error('offline')
    return id === '2' ? [] : tags('[00:00]test')
  })
  const sync = synchronizer(() => current, { tick() {} }, cache)
  for (const [id, text] of [['1', '歌词同步中'], ['2', '没有时间轴'], ['3', '等待重试']]) {
    current.id = id
    assert.equal(sync.poll(), 'loading')
    await Promise.resolve()
    assert(label('installed', false, 'connected', true, sync.poll()).includes(text))
  }
  sync.stop()
})
