import { setTimeout as pause } from 'node:timers/promises'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { exists } from '../dependencies/deploy'
import { detect, manage, plugins } from '../dependencies/windows'
import { connect, supported } from '../devices/pixelbar'
import { Screen, stableRead } from '../devices/screen'
import { gsmtc } from '../providers/gsmtc'
import { ensureState, loadGsm, loadHid, portable, root, snapshot, state } from './native'
import { synchronizer } from './sync'
import { openTray } from './tray'

const automatic = portable && process.argv.length === 3 && process.argv[2] === '--auto'
const gui = portable && (process.argv.length === 2 || automatic)
const stopped = join(state, 'stopped')
let playerClosed = false
const usage = portable ? '"NCM PixelBar Lyrics.exe"' : 'pnpm start'
const help = `NCM PixelBar Lyrics · 网易云音乐 → Halo PixelBar 歌词同步
用法  ${usage} [命令] [--consent]

  start                  开始同步（默认），输入 q 并回车或按 Ctrl+C 退出并恢复原屏
  status                 检查插件、媒体会话和音箱屏幕状态
  recover                异常退出后，连接原音箱并根据快照恢复原屏
  help, --help, -h       显示此帮助

插件管理前请从系统托盘完全退出网易云音乐，阅读 README 后用 --consent 确认变更。
  install --consent      安装 BetterNCM 和 InfLink-rs，发行版同时部署启动插件
  repair --consent       补回本项目缺失的组件或配置
  uninstall --consent    移除本项目安装的组件和设置的用户级插件路径

安装版请在原目录运行安装包升级或修复，通过 Windows 已安装的应用卸载。`

async function main() {
  const [cmd = 'start', flag] = process.argv.slice(automatic ? 3 : 2)
  if (['help', '--help', '-h'].includes(cmd)) return console.log(help)
  if (cmd === 'install' || cmd === 'repair' || cmd === 'uninstall') {
    loadGsm().lock()
    return manage(root, cmd, flag)
  }
  if (portable && (cmd === 'setup' || cmd === 'remove') && flag === '--consent') {
    const target = resolve(process.argv[4])
    const win = loadGsm()
    win.ensureStopped()
    win.stopTray(join(target, 'runtime/NCM PixelBar Lyrics.exe'))
    win.lock()
    const status = plugins(target).inspect()
    if (cmd === 'setup') {
      if (status === 'installed') return
      return manage(target, status === 'absent' ? 'install' : 'repair', flag)
    }
    const pending = join(target, '.state/screen.json')
    if (exists(pending)) new Screen(pending, () => connect(loadHid())).recover()
    if (status !== 'absent') return manage(target, 'uninstall', flag)
    return
  }
  if (!['start', 'status', 'recover'].includes(cmd)) {
    throw Error('未知命令，请运行 ' + usage + ' help 查看用法')
  }
  const win = loadGsm()
  if (cmd !== 'status') win.lock()
  const hid = loadHid()
  const screen = new Screen(snapshot, () => connect(hid))
  if (cmd === 'recover') return screen.recover()
  let app: string | undefined
  const client = () => app ??= detect()
  const watch = () => win.watchPlayer(join(client(), 'cloudmusic.exe'))
  let player = automatic ? watch() : ''
  if (automatic && (!player || (exists(stopped) && readFileSync(stopped, 'utf8') === player))) return
  const read = gsmtc(win)
  if (!gui) {
    const manager = plugins(root, client())
    const installation = manager.inspect()
    console.log('BetterNCM 1.3.3 + InfLink-rs 3.4.1', installation, manager.profile)
    if (cmd === 'start') {
      if (installation === 'incomplete') throw Error('插件不完整，请先修复')
      if (installation === 'absent') console.warn('尚未安装插件，原版网易云不会提供带曲号的媒体会话')
      screen.checkPending()
    }
  }
  if (cmd === 'status') {
    const session = read()
    console.log('GSMTC', session?.state ?? '无有效会话', session?.title ?? '')
    const h = connect(hid)
    try {
      const current = stableRead(h)
      console.log('Halo PixelBar', current, supported(current) ? '支持接管' : '不接管')
    } finally { h.close() }
    screen.checkPending()
    return
  }
  ensureState()
  const sync = synchronizer(read, screen)
  let done = false
  const stop = () => { done = true }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) process.on(signal, stop)
  try {
    const tray = gui ? openTray(screen, hid, client, automatic) : undefined
    let nextProbe = 0
    if (player) console.log('已绑定网易云', player)
    if (!tray) {
      process.stdin.setEncoding('utf8')
      process.stdin.on('data', data => { if (String(data).trim().toLowerCase() === 'q') stop() })
      console.log('正在同步。输入 q 并回车或按 Ctrl+C 退出并恢复原屏')
    }
    while (!done) {
      if (!player && performance.now() >= nextProbe) {
        player = watch()
        nextProbe = performance.now() + 2000
        if (player) console.log('已绑定网易云', player)
      }
      const action = win.command()
      if (action === 'closed') {
        playerClosed = true
        console.log('网易云进程已退出')
        break
      }
      if (action === 'exit') {
        if (player) {
          exists(stopped)
          writeFileSync(stopped, player, { flush: true })
        }
        break
      }
      if (tray) tray(sync.poll, action)
      else sync.poll()
      await pause(80)
    }
  } finally {
    if (!gui) process.stdin.pause()
    sync.stop()
    try {
      screen.finish()
      if (gui) console.log('正常退出')
    } finally {
      if (gui) win.closeTray()
    }
  }
}

main().catch(e => {
  console.error(e.message)
  process.exitCode = 1
  if (gui && !automatic && !playerClosed) loadGsm().notify(e.message, 'error')
})
