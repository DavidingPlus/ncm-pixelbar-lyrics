import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

function run(cmd: string) {
  return spawnSync(process.execPath, [require.resolve('../src/app/main'), cmd],
    { encoding: 'utf8', timeout: 5000 })
}

test('all help aliases print the same usage and exit successfully', () => {
  const help = run('help')
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /pnpm start/)
  for (const cmd of ['start', 'status', 'recover', 'install --consent', 'repair --consent', 'uninstall --consent'])
    assert.match(help.stdout, new RegExp('^ +' + cmd + ' ', 'm'))
  for (const alias of ['--help', '-h']) {
    const result = run(alias)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, help.stdout)
  }
})

test('unknown commands fail and point to help', () => {
  const result = run('unknown')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /pnpm start help/)
})
