import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const runner = join(root, 'scripts/package-release/local-release.mjs')

function git(args, cwd) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function createRepo(path, { source = false } = {}) {
  mkdirSync(path, { recursive: true })
  assert.equal(git(['init', '--quiet'], path).status, 0)
  assert.equal(git(['config', 'user.email', 'release-test@example.invalid'], path).status, 0)
  assert.equal(git(['config', 'user.name', 'Release Test'], path).status, 0)
  if (source) {
    mkdirSync(join(path, 'apps/cli'), { recursive: true })
    writeFileSync(join(path, 'apps/cli/package.json'), JSON.stringify({ version: '0.2.3-alpha.3' }))
  }
  writeFileSync(join(path, 'README.md'), 'fixture\n')
  assert.equal(git(['add', '.'], path).status, 0)
  assert.equal(git(['commit', '--quiet', '-m', 'fixture'], path).status, 0)
}

function makeFixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-local-release-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const paths = {
    source: join(directory, 'source'), spec: join(directory, 'spec2gds'),
    sam: join(directory, 'sam-flows'), out: join(directory, 'run'),
  }
  createRepo(paths.source, { source: true })
  createRepo(paths.spec)
  createRepo(paths.sam)
  return { directory, paths }
}

function runArgs(paths, extra = []) {
  return [runner, '--source', paths.source, '--spec2gds', paths.spec,
    '--sam-flows', paths.sam, '--out', paths.out, '--suffix', 'ankdesh.21', ...extra]
}

function pageStatus(page, step, status) {
  const expression = new RegExp(`<article class="step ${status}">[\\s\\S]*?<h3>${step}</h3>`)
  assert.match(page, expression)
}

function writeExecutable(path, content) {
  writeFileSync(path, content)
  chmodSync(path, 0o755)
}

function writeFakeTools(directory) {
  const realNode = process.execPath.replaceAll("'", "'\\''")
  const node = join(directory, 'node24')
  const pnpm = join(directory, 'pnpm')
  const uv = join(directory, 'uv')
  const verilator = join(directory, 'verilator')
  writeExecutable(node, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo v24.22.3; exit 0; fi\nexec '${realNode}' "$@"\n`)
  writeExecutable(pnpm, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 11.28.5; exit 0; fi\nif [ -n "${'${INIT_CWD+x}'}" ]; then echo 'INIT_CWD leaked to child process' >&2; exit 38; fi\nif [ "$1" = "--store-dir" ]; then shift 2; fi\nif [ "$1" = "install" ]; then touch '${join(directory, 'install-started')}'; if [ -f '${join(directory, 'sleep-enabled')}' ]; then sleep 30; fi; fi\necho 'forced dependency install failure' >&2\nexit 37\n`)
  writeExecutable(uv, '#!/bin/sh\necho uv 0.0.0\n')
  writeExecutable(verilator, '#!/bin/sh\necho Verilator 0.0.0\n')
  return { node, pnpm, uv, verilator, marker: join(directory, 'install-started') }
}

test('preflight failure is escaped and blocks later steps', t => {
  const { paths } = makeFixture(t)
  const result = spawnSync(process.execPath, runArgs(paths, [
    '--release-id', '<script>alert(1)</script>',
  ]), { encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  const page = readFileSync(join(paths.out, 'status.html'), 'utf8')
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.doesNotMatch(page, /<script>alert\(1\)<\/script>/)
  pageStatus(page, 'Check host, tools, inputs, and release policy', 'failed')
  pageStatus(page, 'Create exact local commit snapshots', 'blocked')
  assert.doesNotMatch(page, /<a\b|\.log\b|stdout|stderr/i)

  const retry = spawnSync(process.execPath, runArgs(paths), { encoding: 'utf8' })
  assert.equal(retry.status, 2)
  assert.equal(readFileSync(join(paths.out, 'status.html'), 'utf8'), page)
})

test('a test-stage failure names the blocker and blocks later steps', async t => {
  const { directory, paths } = makeFixture(t)
  const fake = writeFakeTools(directory)
  const result = spawnSync(process.execPath, runArgs(paths, [
    '--node', fake.node, '--pnpm', fake.pnpm, '--uv', fake.uv,
    '--verilator', fake.verilator,
  ]), { encoding: 'utf8', env: { ...process.env, INIT_CWD: directory } })
  assert.notEqual(result.status, 0)
  const page = readFileSync(join(paths.out, 'status.html'), 'utf8')
  pageStatus(page, 'Install DSH build dependencies', 'failed')
  pageStatus(page, 'Build the DSH package candidate', 'blocked')
  assert.match(page, /forced dependency install failure/)
  assert.doesNotMatch(page, /logs\/|\.log\b|stdout|stderr/i)
})

test('an interrupted stage stays visible and later steps are blocked', async t => {
  const { directory, paths } = makeFixture(t)
  const fake = writeFakeTools(directory)
  writeFileSync(join(directory, 'sleep-enabled'), 'yes')
  const child = spawn(process.execPath, runArgs(paths, [
    '--node', fake.node, '--pnpm', fake.pnpm, '--uv', fake.uv,
    '--verilator', fake.verilator,
  ]), { stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
  child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk })
  for (let count = 0; count < 300 && !existsSync(fake.marker); count++) await delay(50)
  assert.ok(existsSync(fake.marker), `runner did not reach the install stage: ${output}`)
  child.kill('SIGINT')
  const exitCode = await new Promise(resolvePromise => child.once('close', resolvePromise))
  assert.equal(exitCode, 130)
  const page = readFileSync(join(paths.out, 'status.html'), 'utf8')
  pageStatus(page, 'Install DSH build dependencies', 'interrupted')
  pageStatus(page, 'Build the DSH package candidate', 'blocked')
  assert.match(page, /Run interrupted by SIGINT/)
})
