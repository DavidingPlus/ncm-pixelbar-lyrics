import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { dirname, join } from 'node:path'
import pins from './pins.json'

export const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').toUpperCase()

export function exists(path: string, directory = false) {
  const st = fs.lstatSync(path, { throwIfNoEntry: false })
  if (!st) return false
  assert(!st.isSymbolicLink() && (directory ? st.isDirectory() : st.isFile() && st.nlink === 1),
    '拒绝链接或异常文件 ' + path)
  return true
}

type Setting = { read(): string, set(value: string): void }
export type Action = 'install' | 'repair' | 'uninstall'

export function deployment(app: string, root: string, setting: Setting, junction: string) {
  const state = join(root, '.state')
  const profile = join(state, 'betterncm')
  const record = join(state, 'owner.json')
  const dll = join(app, 'msimg32.dll')
  const plugin = join(profile, 'plugins/InfLink-rs.plugin')
  // BetterNCM 1.3.3 creates its directories but cannot unpack plugins via a non-ASCII path.
  const link = (path: string) => /[^\x20-\x7e]/.test(path) ? junction : undefined
  const owner = (profile: string) => JSON.stringify({ app, profile, junction: link(profile),
    host: pins.host, loader: pins.loader, plugin: pins.plugin })
  const generated = Object.entries(pins.generated).map(([name, hash]) => [join(profile, name), hash])
  const files = [[dll, pins.loader], [plugin, pins.plugin], ...generated]
  const dirs = [...new Set([profile, dirname(plugin), join(profile, 'plugins_runtime'),
    ...generated.map(([file]) => dirname(file))])]

  function linkedProfile() {
    const entry = fs.lstatSync(junction, { throwIfNoEntry: false })
    if (!entry) return ''
    assert(entry.isSymbolicLink(), '插件路径别名已被占用')
    return fs.readlinkSync(junction)
  }

  function inspect() {
    assert(exists(app, true), '网易云目录不存在')
    exists(state, true)
    for (const dir of dirs) exists(dir, true)
    const env = setting.read()
    if (!exists(record)) {
      assert(!env && !exists(dll) && !exists(profile, true), '已有加载器、配置或环境变量，缺少本项目归属记录')
      if (link(profile)) assert(!linkedProfile(), '插件路径别名已被占用')
      return { status: 'absent', previous: '', env }
    }
    const saved = fs.readFileSync(record, 'utf8')
    const previous: unknown = JSON.parse(saved)?.profile
    assert(typeof previous === 'string' && saved === owner(previous), '安装记录与当前客户端或项目目录不匹配')
    assert(!env || env === (link(previous) ?? previous), 'BETTERNCM_PROFILE 已改变')
    // A moved installation can be repaired only when the original state is gone.
    if (previous !== profile) {
      assert(env && /^[a-z]:\\.*\\\.state\\betterncm$/i.test(previous) && !exists(dirname(previous), true),
        '原目录仍存在或 BETTERNCM_PROFILE 已改变')
    }
    const target = link(previous) ? linkedProfile() : ''
    assert(!target || target === previous, '插件路径别名已改变')
    for (const dir of dirs.slice(1)) {
      if (!fs.existsSync(dir)) continue
      for (const name of fs.readdirSync(dir)) {
        const path = join(dir, name)
        assert(dirs.includes(path) || files.some(([file]) => file === path), '发现未知插件或缓存 ' + path)
      }
    }
    for (const [file, hash] of files) {
      if (exists(file)) assert.equal(sha(fs.readFileSync(file)), hash, '文件已变化，拒绝操作 ' + file)
    }
    const ready = env && previous === profile && (!link(profile) || target === profile)
    const status = ready && fs.existsSync(dll) && fs.existsSync(plugin) ? 'installed' : 'incomplete'
    return { status, previous, env }
  }

  function apply(action: Action) {
    const { status, previous, env } = inspect()
    if (action === 'install' && status === 'installed') return
    if (action === 'install') assert.equal(status, 'absent', '缺少已安装的组件，请执行 repair')
    else assert.notEqual(status, 'absent', '没有本项目的安装记录')

    const undo: (() => void)[] = []
    function create(file: string, data: Buffer) {
      const fd = fs.openSync(file, 'wx')
      try {
        fs.writeFileSync(fd, data)
        fs.fsyncSync(fd)
      } catch (e) {
        fs.closeSync(fd)
        fs.unlinkSync(file)
        throw e
      }
      fs.closeSync(fd)
      undo.push(() => {
        assert(exists(file) && fs.readFileSync(file).equals(data), '回滚时文件已改变 ' + file)
        fs.unlinkSync(file)
      })
      assert(fs.readFileSync(file).equals(data), '落盘校验失败 ' + file)
    }
    function configure(path: string) {
      assert(setting.read() === env, '环境变量冲突')
      const value = link(path) ?? path
      if (link(previous) && previous !== path && linkedProfile()) {
        assert.equal(linkedProfile(), previous, '插件路径别名已改变')
        fs.rmdirSync(junction)
        undo.push(() => fs.symlinkSync(previous, junction, 'junction'))
      }
      if (link(path) && (previous !== path || !linkedProfile())) {
        assert(!link(junction), '插件路径别名需要英文路径')
        fs.symlinkSync(path, junction, 'junction')
        undo.push(() => {
          assert.equal(linkedProfile(), path)
          fs.rmdirSync(junction)
        })
      }
      if (env === value) return
      undo.push(() => { if (setting.read() === value) setting.set(env) })
      setting.set(value)
      assert.equal(setting.read(), value, '用户插件目录设置失败')
    }
    try {
      if (action === 'uninstall') {
        // 先停用加载器，失败时最后恢复它。
        for (const [file, hash] of files) {
          if (!exists(file)) continue
          const bytes = fs.readFileSync(file)
          assert.equal(sha(bytes), hash, '卸载前文件已变化 ' + file)
          fs.unlinkSync(file)
          undo.push(() => fs.writeFileSync(file, bytes, { flag: 'wx', flush: true }))
        }
        configure('')
        for (const dir of [...dirs].reverse()) {
          if (exists(dir, true) && !fs.readdirSync(dir).length) {
            fs.rmdirSync(dir)
            undo.push(() => fs.mkdirSync(dir))
          }
        }
        assert(files.every(([file]) => !exists(file)), '仍有组件，已中止卸载')
        assert.equal(fs.readFileSync(record, 'utf8'), owner(previous))
        fs.unlinkSync(record)
        return
      }
      const packageFiles = [[plugin, 'InfLink-rs.plugin', pins.plugin], [dll, 'BetterNCMII-1.3.3.dll', pins.loader]]
      for (const dir of [state, profile, dirname(plugin)]) {
        if (exists(dir, true)) continue
        fs.mkdirSync(dir)
        undo.push(() => fs.rmdirSync(dir))
      }
      if (status === 'absent') create(record, Buffer.from(owner(profile)))
      configure(profile)
      for (const [file, name, hash] of packageFiles) {
        if (exists(file)) {
          assert(status !== 'absent', '安装时出现同名文件')
          continue
        }
        const bytes = fs.readFileSync(join(root, 'plugins', name))
        assert.equal(sha(bytes), hash, '发行文件校验失败 ' + name)
        create(file, bytes)
      }
      if (previous && previous !== profile) {
        const next = record + '.new'
        create(next, Buffer.from(owner(profile)))
        assert.equal(fs.readFileSync(record, 'utf8'), owner(previous))
        fs.renameSync(next, record)
        undo.pop()
        undo.push(() => {
          assert.equal(fs.readFileSync(record, 'utf8'), owner(profile))
          fs.writeFileSync(record, owner(previous), { flush: true })
        })
      }
      assert.equal(inspect().status, 'installed', '安装结果不完整')
    } catch (e) {
      for (const restore of undo.reverse()) {
        try { restore() } catch (error) {
          throw new AggregateError([e, error], '回滚未完成，保留原文件和记录供检查')
        }
      }
      throw e
    }
  }
  return { inspect: () => inspect().status, apply, profile }
}
