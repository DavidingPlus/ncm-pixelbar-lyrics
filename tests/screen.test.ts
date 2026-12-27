import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { TestContext } from 'node:test'
import { connect, frame, layout, owned, receive, scene, screenPacket, unpack } from '../src/devices/pixelbar'
import { Screen } from '../src/devices/screen'

const white = '00ffffff00010004ff00ffff'
const pink = '00f0b4c800010003ff00ffff'

test('EE, EF and E8 vectors, bad checksum, unrelated reports and timeout', () => {
  assert.equal(screenPacket().subarray(0, 7).toString('hex'), '2eaaecee000084')
  assert.equal(screenPacket(scene(white)).subarray(0, 16).toString('hex'), '2eaaecef000901ffffff00010004ff90')
  assert.equal(screenPacket(layout(white)).subarray(0, 16).toString('hex'), '2eaaecef000901ffffff00020001ff8e')
  assert.throws(() => screenPacket('03ffffff'))
  assert.throws(() => scene(owned(white)))
  const reply = Buffer.alloc(64)
  reply.set(Buffer.from('2fbbecee000c00ffffff00010004ff00ffffa0', 'hex'))
  let left = 13
  assert.equal(receive({ readTimeout: () => left-- ? [0x2f, 0xbb, 0xec, 0xe8] : [...reply] }, 0xee), white)
  assert.throws(() => receive({ readTimeout: () => [] }, 0xee), /超时/)
  reply[18]++
  assert.throws(() => unpack(reply, 0xee))
  assert.equal(frame('').subarray(0, 9).toString('hex'), '2eaaece80002000080')
  assert.equal(frame('A中').subarray(0, 13).toString('hex'), '2eaaece80006000441e4b8ad12')
  assert.equal(frame('文'.repeat(19))[7], 54)
  assert.equal(frame('文'.repeat(17) + '🎵')[7], 55)
  assert.equal(frame('A'.repeat(49) + 'a\u0301')[7], 49)
  assert.equal(frame('A'.repeat(51))[7], 50)
})

test('ignore valid but stale EE replies from another handle before issuing a query', () => {
  const device = { vendorId: 0x2d99, productId: 0xa106, product: '花再 Halo PixelBar',
    interface: 4, release: 256, usagePage: 0xff14, usage: 1, serialNumber: 'A', path: 'test' }
  const reply = (hex: string) => {
    const b = Buffer.alloc(64)
    b.set(Buffer.from('2fbbecee000c' + hex, 'hex'))
    b[18] = b.subarray(1, 18).reduce((sum, n) => sum + n, 0) & 255
    return [...b]
  }
  const queue = [reply(owned(white)), reply(owned(white))]
  const panel = connect({
    devices: () => [device],
    HID: class {
      getDeviceInfo() { return device }
      getReportDescriptor() { return Buffer.from('0614ff0901a101852f0900150026ff007508953f8102852e0900150026ff007508953f9102c0', 'hex') }
      readTimeout() { return queue.shift() ?? [] }
      write() { queue.push(reply(white)); return 64 }
      close() {}
    }
  } as unknown as typeof import('node-hid'))
  assert.equal(panel.read(), white)
  assert.equal(queue.length, 0)
  panel.close()
})

function fixture(t: TestContext, original = white) {
  const root = fs.mkdtempSync(join(tmpdir(), 'ncm-pixelbar-lyrics-screen-'))
  t.after(() => fs.rmSync(root, { recursive: true }))
  const file = join(root, 'screen.json')
  const panel = {
    id: 'A', current: original, online: true, sets: 0, texts: 0,
    read() {
      if (!this.online) throw Error('offline')
      return this.current
    },
    set(value: string) {
      assert(fs.existsSync(file))
      this.current = '00' + value.slice(2) + '00ffff'
      this.sets++
    },
    text(b: Buffer) { assert.equal(b.length, 64); this.texts++ },
    close() {}
  }
  return { file, panel, screen: new Screen(file, () => panel) }
}

for (const original of [white, pink]) {
  test('hold, deduplicate, reconnect, restore once ' + original, t => {
    const { screen, panel, file } = fixture(t, original)
    screen.tick(0)
    panel.online = false
    screen.tick(100, 'A')
    assert(!fs.existsSync(file))
    panel.online = true
    screen.tick(1600, 'A')
    assert.equal(screen.status, 'connected')
    assert(screen.showingText)
    const snapshot = fs.readFileSync(file, 'utf8')
    screen.tick(1700, 'A')
    screen.tick(2000)
    screen.tick(3800)
    screen.tick(3900, 'A')
    assert.deepEqual([panel.current, panel.sets, panel.texts], [owned(original), 1, 1])
    screen.tick(4000, 'B')
    panel.online = false
    screen.tick(5300, 'B')
    assert.equal(screen.status, 'retrying')
    assert(!screen.showingText)
    panel.online = true
    panel.id = 'B'
    screen.tick(7000, 'C')
    assert.equal(panel.texts, 2)
    panel.id = 'A'
    screen.tick(8600, 'B')
    assert.equal(screen.status, 'connected')
    assert(screen.showingText)
    screen.tick(8900)
    assert.deepEqual([panel.sets, panel.texts], [1, 3])
    assert.equal(fs.readFileSync(file, 'utf8'), snapshot)
    screen.finish()
    screen.finish()
    assert.deepEqual([panel.current, panel.sets, panel.texts], [original, 2, 3])
    assert(!fs.existsSync(file))
  })
}

test('unsupported layout and untested clock combinations stay untouched', t => {
  for (const raw of [owned(white), '00ffffff00010003ff00ffff', '00ffffff00010104ff00ffff']) {
    const { screen, panel, file } = fixture(t, raw)
    screen.tick(0, 'A')
    screen.finish()
    assert(!panel.sets && !panel.texts && !fs.existsSync(file))
  }
})

test('external change while paused blocks further writes and exit restore', t => {
  const { screen, panel, file } = fixture(t)
  screen.tick(0, 'A')
  panel.current = pink
  screen.tick(1200)
  screen.tick(1400, 'C')
  assert.equal(screen.status, 'blocked')
  screen.finish()
  assert.deepEqual([panel.current, panel.sets, panel.texts], [pink, 1, 1])
  assert(!fs.existsSync(file))
})

test('lost EF acknowledgement needs stable readback, failure keeps snapshot', t => {
  const { screen, panel, file } = fixture(t)
  screen.tick(0, 'A')
  panel.set = () => { throw Error('no ack') }
  assert.throws(() => screen.finish(), /未能确认/)
  assert(fs.existsSync(file))
  panel.set = () => { panel.current = white; throw Error('no ack') }
  screen.finish()
  assert(!fs.existsSync(file))
})

test('recovery checks live owner, device, stale snapshot and changed layout', t => {
  for (const changed of [true, false]) {
    const { screen, panel, file } = fixture(t)
    screen.tick(0, 'A')
    const restart = new Screen(file, () => panel)
    assert.throws(() => restart.checkPending(), /仍在运行/)
    assert.throws(() => restart.recover(), /仍在运行/)
    const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.writeFileSync(file, JSON.stringify({ ...snapshot, pid: 2147483647 }))
    panel.id = 'B'
    assert.throws(() => restart.recover(), /指纹/)
    panel.id = 'A'
    if (changed) panel.current = pink
    assert.throws(() => restart.checkPending(), /recover/)
    restart.recover()
    if (changed) {
      restart.tick(1000, 'A')
      assert.equal(restart.status, 'blocked')
    }
    assert.equal(panel.current, changed ? pink : white)
    assert(!fs.existsSync(file))
  }
})
