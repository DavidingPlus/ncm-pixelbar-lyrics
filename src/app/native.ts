import assert from 'node:assert/strict'
import { basename, join, resolve } from 'node:path'
import { mkdirSync, readFileSync } from 'node:fs'
import { Action, exists, sha } from '../dependencies/deploy'

export const portable = basename(process.execPath).toLowerCase() === 'ncm pixelbar lyrics.exe'
export const root = resolve(__dirname, portable ? '../..' : '../../../..')
export const state = join(root, '.state')
export const snapshot = join(state, 'screen.json')

export function ensureState() {
  if (!exists(state, true)) mkdirSync(state, { recursive: true })
  assert(exists(state, true))
}

function binding(name: string, dev: string, hash?: string) {
  const file = join(root, portable ? 'native/' + name : dev)
  if (portable) {
    assert(exists(file), '缺少原生模块 ' + name)
    hash ??= readFileSync(file + '.sha256', 'utf8').trim()
  }
  if (hash) assert.equal(sha(readFileSync(file)), hash, name + ' 校验失败')
  return require(file)
}

export function loadHid() {
  assert(process.version === 'v22.24.0' && process.platform === 'win32' && process.arch === 'x64',
    '请使用 Windows x64 Node.js 22.24.0')
  const hid = binding('hid.node', 'node_modules/node-hid/prebuilds/HID-win32-x64/node-napi-v4.node',
    'F968F970B390DD00796D31B8631E730C54D8540CC45E53F6982692C3F9C8ABD0') as typeof import('node-hid')
  assert(typeof hid.devices === 'function' && typeof hid.HID === 'function')
  return hid
}

interface Windows {
  (): string
  lock(): void
  regRead(hive?: 'HKCU' | 'HKLM'): string
  setProfile(value: string): void
  broadcast(): void
  ensureStopped(): void
  stopTray(exe: string): void
  watchPlayer(exe: string): string
  openTray(log: string, mode: string): void
  update(text: string, device: string, player: string, plugin: string, syncing: boolean): void
  command(): Action | 'exit' | 'closed' | ''
  notify(message: string, type: 'error' | 'info' | 'install'): void
  closeTray(): void
}

let windows: Windows | undefined
export function loadGsm() {
  return windows ??= binding('gsm.node', '.build/gsm.node') as Windows
}
