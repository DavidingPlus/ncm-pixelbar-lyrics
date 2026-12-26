import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { deployment, sha } from './deploy'
import pins from './pins.json'

const sys = join(process.env.SystemRoot!, 'System32')

export function detect() {
  const candidates: string[] = []
  for (const hive of ['HKLM', 'HKCU']) {
    let output
    try {
      output = execFileSync(join(sys, 'reg.exe'), ['query', hive +
        '\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\cloudmusic.exe', '/ve'],
        { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch { continue }
    const file = output.match(/REG_SZ\s+"?([^"\r\n]+cloudmusic\.exe)/i)?.[1]
    if (file) candidates.push(dirname(file))
  }
  candidates.push(join(process.env.SCOOP || join(homedir(), 'scoop'), 'apps/neteasemusic/current'))
  const dirs = [...new Set(candidates.filter(d => fs.existsSync(join(d, 'cloudmusic.exe'))).map(d => fs.realpathSync(d)))]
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

// 仅显式部署时修改当前用户的配置，让原快捷方式能继承非默认目录。
function userProfile(value?: string) {
  const action = value === undefined
    ? "[Console]::Write([Environment]::GetEnvironmentVariable('BETTERNCM_PROFILE','User'))"
    : "[Environment]::SetEnvironmentVariable('BETTERNCM_PROFILE',$env:NCM_PIXELBAR_LYRICS_PROFILE_VALUE,'User')"
  return execFileSync(join(sys, 'WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop';" + action],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, NCM_PIXELBAR_LYRICS_PROFILE_VALUE: value } })
}

export function plugins(root: string) {
  const app = detect()
  assert(!process.env.BETTERNCM_DISABLED_FLAG, 'BetterNCM 已禁用')
  const manager = deployment(app, root, { read: () => userProfile(), set: userProfile })
  assert(!process.env.BETTERNCM_PROFILE || process.env.BETTERNCM_PROFILE === manager.profile,
    '当前进程已有其他 BETTERNCM_PROFILE')
  assert(!fs.existsSync('C:\\betterncm'), '检测到既有默认配置目录，拒绝接管')
  return manager
}

export function manage(root: string, cmd: 'install' | 'repair' | 'uninstall', consent?: string) {
  assert.equal(consent, '--consent', '请先阅读 README 并明确传入 --consent')
  const manager = plugins(root)
  assert(/^[D-Z]:\\[\x20-\x7e]+$/i.test(manager.profile), '仅接受非系统盘的本地 ASCII 项目路径')
  const list = execFileSync(join(sys, 'tasklist.exe'), ['/FI', 'IMAGENAME eq cloudmusic.exe', '/NH'],
    { windowsHide: true })
  assert(!/cloudmusic\.exe/i.test(list.toString()), '请先完全退出网易云')
  manager.apply(cmd)
  if (cmd === 'uninstall') console.log('已卸载本项目插件并移除用户级插件路径')
  else console.log('插件已就绪。请按 README 核对启动环境后打开网易云，插件目录为', manager.profile)
}
