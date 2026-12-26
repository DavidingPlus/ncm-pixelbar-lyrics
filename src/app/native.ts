import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { sha } from '../dependencies/deploy'

export const root = resolve(__dirname, '../../../..')
export const snapshot = resolve(root, '.state/screen.json')

export function loadHid() {
  assert(process.version === 'v22.24.0' && process.platform === 'win32' && process.arch === 'x64',
    '请使用 Windows x64 Node.js 22.24.0')
  const file = resolve(root, 'node_modules/node-hid/prebuilds/HID-win32-x64/node-napi-v4.node')
  assert.equal(sha(readFileSync(file)), 'F968F970B390DD00796D31B8631E730C54D8540CC45E53F6982692C3F9C8ABD0',
    'node-hid 校验失败')
  const hid: typeof import('node-hid') = require(file)
  assert(typeof hid.devices === 'function' && typeof hid.HID === 'function')
  return hid
}

export function loadGsm(): () => string {
  return require(resolve(root, '.build/gsm.node'))
}
