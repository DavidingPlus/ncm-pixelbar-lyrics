import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { Device, HID } from 'node-hid'

// Text report adapted from HaloPixelToolBox e26a991. See licenses/HaloPixelToolBox.txt.
const segments = new Intl.Segmenter('zh', { granularity: 'grapheme' })
export function frame(line: string) {
  let prefix = ''
  for (const { segment } of segments.segment(line.replace(/[\x00-\x1f\x7f]/g, ' '))) {
    if (prefix.length + segment.length > 50 || Buffer.byteLength(prefix + segment) > 55) break
    prefix += segment
  }
  const data = Buffer.from(prefix)
  const buf = Buffer.alloc(64)
  buf.set([0x2e, 0xaa, 0xec, 0xe8, 0, data.length + 2, 0, data.length])
  buf.set(data, 8)
  buf[data.length + 8] = data.reduce((sum, b) => sum + b + 2, 128) & 255
  return buf
}

export const supported = (s: string) =>
  s === '00ffffff00010004ff00ffff' || s === '00f0b4c800010003ff00ffff'
export const layout = (s: string) => '01' + s.slice(2, 8) + '00020001ff'
export const owned = (s: string) => '00' + layout(s).slice(2) + '00ffff'

export function scene(s: string) {
  assert(supported(s), '未验证此屏幕配置，已拒绝接管')
  return '01' + s.slice(2, 18)
}

const checksum = (b: Buffer, end: number) => b.subarray(1, end).reduce((sum, x) => sum + x, 0) & 255

export function screenPacket(payload?: string) {
  const b = Buffer.alloc(64)
  b.set([0x2e, 0xaa, 0xec, payload ? 0xef : 0xee, 0, payload ? 9 : 0])
  if (payload) {
    assert(/^01(ffffff00(020001|010004)|f0b4c800(020001|010003))ff$/.test(payload))
    b.set(Buffer.from(payload, 'hex'), 6)
  }
  b[6 + b[5]] = checksum(b, 6 + b[5])
  return b
}

export function unpack(b: Buffer, cmd: number) {
  const length = cmd === 0xef ? 9 : 12
  assert(b.length === 64 && b.subarray(0, 3).toString('hex') === '2fbbec' && b[3] === cmd, '屏幕响应头异常')
  assert(b.readUInt16BE(4) === length && b[6 + length] === checksum(b, 6 + length), '屏幕响应校验失败')
  return b.subarray(6, 6 + length).toString('hex')
}

export function receive(h: Pick<HID, 'readTimeout'>, cmd: number) {
  const end = performance.now() + 350
  while (performance.now() < end) {
    const input = Buffer.from(h.readTimeout(Math.max(1, Math.ceil(end - performance.now()))))
    if (!input.length) break
    if (input[3] === cmd) return unpack(input, cmd)
  }
  throw Error('屏幕响应超时 ' + cmd.toString(16))
}

export interface Panel {
  id: string
  read(): string
  set(payload: string): void
  text(b: Buffer): void
  close(): void
}

function matches(d: Device) {
  return d.vendorId === 0x2d99 && d.productId === 0xa106 && d.product === '花再 Halo PixelBar'
    && d.interface === 4 && d.release === 256 && d.usagePage === 0xff14 && d.usage === 1
    && d.serialNumber && d.path
}

export function panels(hid: typeof import('node-hid')) {
  return hid.devices(0x2d99, 0xa106).filter(matches)
}

export function connect(hid: typeof import('node-hid')): Panel {
  const devices = panels(hid)
  assert.equal(devices.length, 1, '未找到唯一的 Halo PixelBar')
  const d = devices[0]
  const h = new hid.HID(d.path!)
  try {
    const actual = h.getDeviceInfo()
    assert(matches(actual) === d.path && actual.serialNumber === d.serialNumber, '设备身份不一致')
    assert.equal(Buffer.from(h.getReportDescriptor()).toString('hex'),
      '0614ff0901a101852f0900150026ff007508953f8102852e0900150026ff007508953f9102c0', 'HID 报告描述符不匹配')
  } catch (e) {
    h.close()
    throw e
  }
  function send(b: Buffer) {
    assert.equal(b.length, 64)
    assert.equal(h.write(b), 64, 'HID 写入不完整')
  }
  function exchange(payload?: string) {
    const b = screenPacket(payload)
    // 其他句柄的查询回包也会进入本队列，同一命令没有请求序号可供区分。
    const deadline = performance.now() + 50
    while (h.readTimeout(0).length) {
      if (performance.now() >= deadline) throw Error('屏幕响应队列持续繁忙')
    }
    send(b)
    const reply = receive(h, b[3])
    if (payload) assert.equal(reply, payload, '屏幕配置确认不一致')
    return reply
  }
  return {
    id: createHash('sha256').update(d.serialNumber + '|' + d.path).digest('hex'),
    read: () => exchange(),
    set: exchange,
    text(b) {
      assert.equal(b.subarray(0, 5).toString('hex'), '2eaaece800')
      send(b)
    },
    close: () => h.close()
  }
}
