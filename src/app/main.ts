import { isSea } from 'node:sea'
import { setTimeout as pause } from 'node:timers/promises'
import { manage, plugins } from '../dependencies/windows'
import { connect, supported } from '../devices/pixelbar'
import { Screen, stableRead } from '../devices/screen'
import { gsmtc } from '../providers/gsmtc'
import { ensureState, loadGsm, loadHid, root, snapshot } from './native'
import { synchronizer } from './sync'
import { openTray } from './tray'

const gui = isSea() && process.argv.length === 2
const usage = isSea() ? 'NcmPixelBarLyrics.exe' : 'pnpm start'
const help = `NCM PixelBar Lyrics · 网易云音乐 → Halo PixelBar 歌词同步
用法  ${usage} [命令] [--consent]

  start                  开始同步（默认），输入 q 并回车或按 Ctrl+C 退出并恢复原屏
  status                 检查插件、媒体会话和音箱屏幕状态
  recover                异常退出后，连接原音箱并根据快照恢复原屏
  help, --help, -h       显示此帮助

插件管理前请从系统托盘完全退出网易云音乐，阅读 README 后用 --consent 确认变更。
  install --consent      安装 BetterNCM 和 InfLink-rs，设置用户级插件路径
  repair --consent       补回本项目缺失的组件或配置
  uninstall --consent    移除本项目安装的组件和设置的用户级插件路径

卸载前请勿移动项目目录或删除 .state/。`

async function main() {
  const [cmd = 'start', flag] = process.argv.slice(2)
  if (['help', '--help', '-h'].includes(cmd)) return console.log(help)
  if (cmd === 'install' || cmd === 'repair' || cmd === 'uninstall') {
    loadGsm().lock()
    return manage(root, cmd, flag)
  }
  if (!['start', 'status', 'recover'].includes(cmd)) {
    throw Error('未知命令，请运行 ' + usage + ' help 查看用法')
  }
  const win = loadGsm()
  if (cmd !== 'status') win.lock()
  const hid = loadHid()
  const screen = new Screen(snapshot, () => connect(hid))
  if (cmd === 'recover') return screen.recover()
  const read = gsmtc(win)
  if (!gui) {
    const manager = plugins(root)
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
    const tray = gui ? openTray(screen, hid) : undefined
    if (!tray) {
      process.stdin.setEncoding('utf8')
      process.stdin.on('data', data => { if (String(data).trim().toLowerCase() === 'q') stop() })
      console.log('正在同步。输入 q 并回车或按 Ctrl+C 退出并恢复原屏')
    }
    while (!done) {
      if (tray) {
        if (!tray(sync.poll)) break
      } else sync.poll()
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
  if (gui) loadGsm().notify(e.message, 'error')
})
