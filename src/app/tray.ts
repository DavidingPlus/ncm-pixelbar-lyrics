import { appendFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'
import { Action, exists } from '../dependencies/deploy'
import { manage, plugins } from '../dependencies/windows'
import { panels } from '../devices/pixelbar'
import { Screen } from '../devices/screen'
import { loadGsm, loadHid, root, snapshot, state } from './native'

const log = join(state, 'run.log')
const syncing = '歌词同步中'
type Installation = ReturnType<ReturnType<typeof plugins>['inspect']> | 'error'

function startLog() {
  if (exists(log) && statSync(log).size > 1024 * 1024) writeFileSync(log, '')
  function write(...args: unknown[]) {
    // Song titles are useful on the CLI but do not belong in the persistent log.
    if (['playing', 'paused', 'stopped', 'waiting'].includes(String(args[0]))) args.length = 1
    try { appendFileSync(log, new Date().toISOString() + ' ' + format(...args) + '\n') }
    catch { /* 日志不可写时仍须完成屏幕恢复。 */ }
  }
  console.log = console.warn = console.error = write
  console.log('NCM PixelBar Lyrics 启动')
}

export function label(plugin: Installation, pending: boolean, panel: Screen['status'],
  connected: boolean, playback: string) {
  if (pending) return '等待恢复上次原屏'
  if (panel === 'blocked') return '已停止写屏，请查看日志'
  if (plugin === 'error') return '插件检查失败，请查看日志'
  if (plugin === 'incomplete') return '插件需要修复'
  if (plugin === 'absent') return '等待安装插件'
  if (!connected) return '等待连接音箱'
  if (playback === 'playing') return syncing
  if (playback === 'loading') return '正在获取歌词'
  if (playback === 'noLyrics') return '当前曲目没有时间轴歌词'
  if (playback === 'retry') return '歌词获取失败，等待重试'
  if (playback === 'paused') return '播放已暂停'
  if (playback === 'stopped') return '播放已停止'
  return '等待网易云音乐播放'
}

export function playerLabel(playback: string) {
  if (playback === 'paused') return '已暂停'
  if (playback === 'stopped') return '已停止'
  if (['playing', 'loading', 'noLyrics', 'retry'].includes(playback)) return '正在播放'
  return '无有效会话'
}

export function openTray(screen: Screen, hid: ReturnType<typeof loadHid>, client: () => string, automatic: boolean) {
  const win = loadGsm()
  startLog()
  let plugin: Installation = 'error'
  let pending = exists(snapshot)
  let connected = false
  let nextProbe = 0
  let previous = ''
  let lastError = ''
  let reported = false

  function inspect() {
    try {
      plugin = plugins(root, client()).inspect()
      console.log('插件状态', plugin)
      return plugin
    } catch (e) {
      plugin = 'error'
      throw e
    }
  }

  const installed = exists(join(root, 'unins000.dat'))
  win.openTray(log, installed ? 'installed' : 'portable')
  try {
    const initial = inspect()
    if (initial !== 'installed' && installed) win.notify('请重新运行安装包修复插件。', 'error')
    else if (initial === 'absent' && !automatic) win.notify('', 'install')
    else if (initial === 'incomplete') win.notify('插件不完整，请在托盘菜单中选择修复插件。', 'error')
  } catch (e) {
    console.error(String(e))
    win.notify(String(e), 'error')
  }

  return (poll: () => string, cmd: Action | '') => {
    if (cmd && !installed) {
      try {
        const result = manage(root, cmd, '--consent')
        inspect()
        win.notify(result, 'info')
      } catch (e) {
        try { inspect() } catch (error) { console.error(String(error)) }
        console.error(String(e))
        win.notify(String(e), 'error')
      }
    }
    if (performance.now() >= nextProbe) {
      nextProbe = performance.now() + 2000
      try {
        connected = screen.status === 'connected' || panels(hid).length === 1
        if (pending && connected) {
          screen.recover()
          pending = false
        }
        lastError = ''
      } catch (e) {
        connected = false
        if (lastError !== String(e)) console.warn(lastError = String(e))
      }
    }
    const playback = !pending && plugin === 'installed' ? poll() : 'waiting'
    if (screen.status === 'connected') connected = true
    if (screen.status === 'retrying') {
      connected = false
      reported = false
    }
    if (!reported && screen.showingText) {
      console.log('已写入非空歌词')
      reported = true
    }
    const text = label(plugin, pending, screen.status, connected, playback)
    const device = 'Halo PixelBar：' + (connected ? '已连接' : '未连接')
    const player = '网易云音乐：' + playerLabel(playback)
    const summary = [text, device, player, plugin].join(' / ')
    if (previous !== summary) {
      console.log(summary)
      win.update(text, device, player, plugin, text === syncing)
      previous = summary
    }
  }
}
