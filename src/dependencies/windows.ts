import assert from 'node:assert/strict'
import { loadGsm, portable, root as packageRoot } from '../app/native'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Action, deployment, sha } from './deploy'
import pins from './pins.json'

const sys = join(process.env.SystemRoot!, 'System32')

export function detect() {
  const candidates: string[] = []
  for (const hive of ['HKLM', 'HKCU'] as const) {
    const file = loadGsm().regRead(hive).match(/^"?([^"\r\n]+cloudmusic\.exe)"?$/i)?.[1]
    if (file) candidates.push(dirname(file))
  }
  candidates.push(join(process.env.SCOOP || join(homedir(), 'scoop'), 'apps/neteasemusic/current'))
  // Inno's RedirectionGuard blocks traversal of Scoop's current junction.
  const dirs = [...new Set(candidates.map(d => fs.lstatSync(d, { throwIfNoEntry: false })?.isSymbolicLink()
    ? resolve(dirname(d), fs.readlinkSync(d)) : d)
    .filter(d => fs.existsSync(join(d, 'cloudmusic.exe'))).map(d => fs.realpathSync(d)))]
  assert.equal(dirs.length, 1, '找不到唯一的网易云安装目录')
  const app = dirs[0]
  const exe = fs.readFileSync(join(app, 'cloudmusic.exe'))
  const pe = exe.readUInt32LE(60)
  const version = exe.toString('utf16le').match(/FileVersion\0+([0-9.]+)/)?.[1]
  assert(exe.readUInt32LE(pe) === 0x4550 && exe.readUInt16LE(pe + 4) === 0x8664
    && version === '3.1.22.204707' && sha(exe) === pins.host, '仅支持已验证的网易云 3.1.22.204707 x64')
  assert(!fs.existsSync(join(app, 'cloudmusicn.exe')), '存在旧版加载器')
  assert.equal(sha(fs.readFileSync(join(app, 'msvcp140.dll'))), pins.localVC, '客户端运行库不匹配')
  for (const [name, hash] of Object.entries(pins.systemVC)) {
    assert.equal(sha(fs.readFileSync(join(sys, name))), hash, '系统运行库不匹配 ' + name)
  }
  return app
}

export function plugins(root: string, app = detect()) {
  assert(!process.env.BETTERNCM_DISABLED_FLAG, 'BetterNCM 已禁用')
  const win = loadGsm()
  const manager = deployment(app, root, { read: win.regRead, set: win.setProfile },
    join(process.env.LOCALAPPDATA!, 'NCM PixelBar Lyrics.profile'), { source: packageRoot, autoStart: portable })
  assert(!process.env.BETTERNCM_PROFILE || process.env.BETTERNCM_PROFILE === manager.profile
    || process.env.BETTERNCM_PROFILE === win.regRead(),
    '当前进程已有其他 BETTERNCM_PROFILE')
  assert(!fs.existsSync('C:\\betterncm'), '检测到既有默认配置目录，拒绝接管')
  return manager
}

export function manage(root: string, cmd: Action, consent?: string) {
  assert.equal(consent, '--consent', '请先阅读 README 并明确传入 --consent')
  const manager = plugins(root)
  assert(/^[A-Z]:\\/i.test(manager.profile), '仅接受本地驱动器路径')
  const win = loadGsm()
  win.ensureStopped()
  manager.apply(cmd)
  if (cmd === 'uninstall') delete process.env.BETTERNCM_PROFILE
  else process.env.BETTERNCM_PROFILE = win.regRead()
  // The registry transaction has committed. A hung window is not a deployment failure.
  try { win.broadcast() } catch (e) { console.warn(String(e)) }
  const result = cmd === 'uninstall' ? '已卸载本项目插件并移除用户级插件路径'
    : '插件已就绪。请从原快捷方式打开网易云音乐。'
  console.log(result)
  return result
}
