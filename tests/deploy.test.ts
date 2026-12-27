import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import test, { TestContext } from 'node:test'
import { root } from '../src/app/native'
import { deployment, sha } from '../src/dependencies/deploy'
import pins from '../src/dependencies/pins.json'
import { manage } from '../src/dependencies/windows'

function fixture(t: TestContext) {
  const folder = fs.mkdtempSync(join(root, '.build/ncm-pixelbar-lyrics-install-'))
  t.after(() => fs.rmSync(folder, { recursive: true }))
  const app = join(folder, 'player')
  const packages = join(folder, 'plugins')
  fs.mkdirSync(app)
  fs.mkdirSync(packages)
  for (const name of ['InfLink-rs.plugin', 'BetterNCMII-1.3.3.dll'])
    fs.copyFileSync(join(root, 'plugins', name), join(packages, name))
  const setting = {
    value: '', fail: false,
    read() { return this.value },
    set(value: string) {
      if (this.fail) throw Error('setting failed')
      this.value = value
    }
  }
  const junction = join(folder, 'NCM PixelBar Lyrics.profile')
  const manager = deployment(app, folder, setting, junction)
  const dll = join(app, 'msimg32.dll')
  const plugin = join(manager.profile, 'plugins/InfLink-rs.plugin')
  const record = join(folder, '.state/owner.json')
  return { ...manager, folder, app, packages, dll, plugin, record, setting, junction }
}

test('no mutation without explicit consent', () => {
  for (const cmd of ['install', 'repair', 'uninstall'] as const)
    assert.throws(() => manage(root, cmd), /consent/)
})

test('installer reads from staging but launches the target, source CLI remains manual', t => {
  const f = fixture(t)
  const target = join(f.folder, '正式 安装')
  fs.mkdirSync(target)
  const manager = deployment(f.app, target, f.setting, f.junction, { source: f.folder })
  manager.apply('install')
  const dir = join(manager.profile, 'plugins_dev')
  assert(fs.readFileSync(join(dir, 'NcmPixelBarLyrics/index.js'), 'utf8').includes('正式 安装'))
  manager.apply('uninstall')
  assert(!fs.existsSync(dir))
  const dev = deployment(f.app, f.folder, f.setting, f.junction, { autoStart: false })
  dev.apply('install')
  assert.equal(dev.inspect(), 'installed')
  assert(!fs.existsSync(join(dev.profile, 'plugins_dev')))
  dev.apply('uninstall')
})

test('startup plugin launches the quoted EXE once per page session and retries a failed launch', async t => {
  const f = fixture(t)
  f.apply('install')
  const directory = join(f.profile, 'plugins_dev/NcmPixelBarLyrics')
  const script = join(directory, 'index.js')
  assert.equal(JSON.parse(fs.readFileSync(join(directory, 'manifest.json'), 'utf8')).injects.Main[0].file, 'index.js')
  const source = fs.readFileSync(script, 'utf8')
  const requests: unknown[][] = []
  const page = new Map<string, string>()
  const load = () => runInNewContext(source, {
    plugin: { onLoad: (start: () => Promise<void>) => start() },
    sessionStorage: { getItem: page.get.bind(page), setItem: page.set.bind(page), removeItem: page.delete.bind(page) },
    betterncm: { app: { exec: (...args: unknown[]) => requests.push(args) !== 1 } }
  })
  await load()
  await Promise.all([load(), load()])
  await load()
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1], ['"' + join(f.folder, 'NCM PixelBar Lyrics.exe') + '" --auto', false, false])
  page.clear()
  await load()
  assert.equal(requests.length, 3)
  fs.unlinkSync(script)
  assert.equal(f.inspect(), 'incomplete')
  f.apply('repair')
  assert.equal(fs.readFileSync(script, 'utf8'), source)
  fs.appendFileSync(script, 'changed')
  for (const op of ['repair', 'uninstall'] as const) assert.throws(() => f.apply(op), /变化/)
  assert(fs.existsSync(f.dll))
})

test('pinned packages, idempotent installation, repair missing files and remove only ours', t => {
  const f = fixture(t)
  assert.equal(f.inspect(), 'absent')
  assert.throws(() => f.apply('repair'))
  f.apply('install')
  assert.equal(f.setting.value, f.profile)
  assert.equal(sha(fs.readFileSync(f.dll)), pins.loader)
  assert.equal(sha(fs.readFileSync(f.plugin)), pins.plugin)
  const mtime = fs.statSync(f.dll).mtimeMs
  f.apply('install')
  fs.unlinkSync(f.plugin)
  assert.equal(f.inspect(), 'incomplete')
  assert.throws(() => f.apply('install'), /repair/)
  f.apply('repair')
  assert.equal(fs.statSync(f.dll).mtimeMs, mtime)
  assert.equal(sha(fs.readFileSync(f.plugin)), pins.plugin)
  fs.unlinkSync(f.dll)
  f.setting.value = ''
  f.apply('repair')
  assert.equal(f.inspect(), 'installed')
  const user = join(f.profile, 'config.json')
  fs.writeFileSync(user, 'user')
  f.apply('uninstall')
  assert.equal(fs.readFileSync(user, 'utf8'), 'user')
  assert(!fs.existsSync(f.dll) && !fs.existsSync(f.plugin) && !fs.existsSync(f.record))
  assert.equal(f.setting.value, '')
})

test('other plugins and settings survive inspection, repair and uninstall', t => {
  const f = fixture(t)
  f.apply('install')
  const userFiles = ['config.json', 'plugins/other.plugin', 'plugins_dev/Other/manifest.json',
    'plugins_runtime/Other/index.js'].map(name => join(f.profile, name))
  for (const file of userFiles) {
    fs.mkdirSync(dirname(file), { recursive: true })
    fs.writeFileSync(file, 'user')
  }
  const stamps = () => [f.dll, f.plugin].map(file => fs.statSync(file, { bigint: true }).mtimeNs)
  const before = stamps()
  assert.equal(f.inspect(), 'installed')
  f.apply('repair')
  assert.deepEqual(stamps(), before)
  fs.unlinkSync(f.plugin)
  f.apply('repair')
  assert.equal(f.inspect(), 'installed')
  f.apply('uninstall')
  for (const file of userFiles) assert.equal(fs.readFileSync(file, 'utf8'), 'user')
  assert(!fs.existsSync(f.dll) && !fs.existsSync(f.plugin) && !fs.existsSync(f.record))
  assert.equal(f.setting.value, '')
})

test('unknown ownership, foreign files in managed plugins, changes and links fail closed', t => {
  const f = fixture(t)
  fs.writeFileSync(f.dll, 'user')
  assert.throws(() => f.apply('install'), /归属/)
  assert.equal(fs.readFileSync(f.dll, 'utf8'), 'user')
  fs.unlinkSync(f.dll)
  f.setting.value = 'other'
  assert.throws(() => f.apply('install'), /归属/)
  f.setting.value = ''
  f.apply('install')
  const extra = join(f.profile, 'plugins_dev/NcmPixelBarLyrics/other.js')
  fs.writeFileSync(extra, 'user')
  assert.throws(() => f.apply('repair'), /未知插件/)
  fs.unlinkSync(extra)
  const link = join(f.folder, 'link')
  fs.linkSync(f.plugin, link)
  assert.throws(() => f.apply('uninstall'), /链接/)
  fs.unlinkSync(link)
  fs.writeFileSync(f.plugin, 'changed')
  assert.throws(() => f.apply('repair'), /变化/)
  assert.throws(() => f.apply('uninstall'), /变化/)
  assert.equal(fs.readFileSync(f.plugin, 'utf8'), 'changed')
  assert(fs.existsSync(f.dll))
  fs.writeFileSync(f.record, '{}')
  assert.throws(() => f.apply('repair'), /安装记录/)
})

test('repair rebinds a moved profile, never a copy or a conflicting setting', t => {
  const f = fixture(t)
  f.apply('install')
  const target = join(f.folder, '移动 后')
  const state = join(f.folder, '.state')
  fs.mkdirSync(target)
  fs.renameSync(state, join(target, '.state'))
  const moved = deployment(f.app, target, f.setting, f.junction)
  fs.mkdirSync(state)
  assert.throws(() => moved.apply('repair'), /原目录/)
  fs.rmdirSync(state)
  f.setting.value = 'other'
  assert.throws(() => moved.apply('repair'), /BETTERNCM_PROFILE/)
  f.setting.value = f.profile
  assert.equal(moved.inspect(), 'incomplete')
  f.setting.fail = true
  assert.throws(() => moved.apply('repair'), /setting failed/)
  assert.equal(moved.inspect(), 'incomplete')
  f.setting.fail = false
  const conflict = join(target, '.state/owner.json.new')
  fs.writeFileSync(conflict, 'user')
  assert.throws(() => moved.apply('repair'), /EEXIST/)
  assert.equal(f.setting.value, f.profile)
  assert(!fs.existsSync(f.junction))
  assert.equal(fs.readFileSync(conflict, 'utf8'), 'user')
  fs.unlinkSync(conflict)
  moved.apply('repair')
  assert.equal(f.setting.value, f.junction)
  assert.equal(fs.readlinkSync(f.junction), moved.profile)
  const script = join(moved.profile, 'plugins_dev/NcmPixelBarLyrics/index.js')
  assert(fs.readFileSync(script, 'utf8').includes('移动 后'))
  assert.equal(moved.inspect(), 'installed')
  fs.rmdirSync(f.junction)
  assert.equal(moved.inspect(), 'incomplete')
  fs.symlinkSync(f.app, f.junction, 'junction')
  assert.throws(() => moved.apply('uninstall'), /别名已改变/)
  assert.equal(fs.readlinkSync(f.junction), f.app)
  fs.rmdirSync(f.junction)
  moved.apply('repair')
  moved.apply('uninstall')
  assert(!fs.existsSync(script))
  assert.equal(f.setting.value, '')
  assert(!fs.lstatSync(f.junction, { throwIfNoEntry: false }))
})

test('failed configuration, first package and loader roll back a fresh install', t => {
  for (const stage of ['setting', 'InfLink-rs.plugin', 'BetterNCMII-1.3.3.dll']) {
    const f = fixture(t)
    if (stage === 'setting') f.setting.fail = true
    else fs.writeFileSync(join(f.packages, stage), 'bad')
    assert.throws(() => f.apply('install'), /校验失败|setting failed/)
    assert(!fs.existsSync(f.record) && !fs.existsSync(f.dll) && !fs.existsSync(f.profile))
    assert.equal(f.setting.value, '')
  }
})

test('failed repair restores missing state, failed uninstall restores both packages', t => {
  const f = fixture(t)
  f.apply('install')
  f.setting.fail = true
  assert.throws(() => f.apply('uninstall'), /setting failed/)
  assert.equal(f.inspect(), 'installed')
  f.setting.fail = false
  fs.unlinkSync(f.plugin)
  fs.unlinkSync(f.dll)
  fs.writeFileSync(join(f.packages, 'BetterNCMII-1.3.3.dll'), 'bad')
  assert.throws(() => f.apply('repair'), /校验失败/)
  assert(!fs.existsSync(f.plugin) && !fs.existsSync(f.dll) && fs.existsSync(f.record))
  f.apply('uninstall')
  assert.equal(f.inspect(), 'absent')
})
