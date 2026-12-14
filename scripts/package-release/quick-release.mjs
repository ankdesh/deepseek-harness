#!/usr/bin/env node
/** Build a local DSH candidate and check it in an isolated Spec2GDS snapshot. */
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync, cpSync, existsSync, mkdirSync,
  openSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const dshRoot = resolve(scriptDirectory, '../..')
const suiteNames = ['assistant-units', 'assistant-browser', 'e2e-assistant']
const parsed = parseArgs({ options: {
  config: { type: 'string' }, source: { type: 'string' }, spec2gds: { type: 'string' },
  suffix: { type: 'string' }, 'release-id': { type: 'string' }, suite: { type: 'string', multiple: true },
  out: { type: 'string' }, node: { type: 'string' }, pnpm: { type: 'string' }, npm: { type: 'string' },
  git: { type: 'string' }, help: { type: 'boolean' },
} })
const cli = parsed.values
if (cli.help) {
  process.stdout.write(`Usage: pnpm release:quick -- --spec2gds PATH --suffix ankdesh.N [options]

Options:
  --source PATH             DSH checkout; dirty changes are copied into the run snapshot
  --spec2gds PATH           Spec2GDS checkout; it must be clean
  --suffix ankdesh.N        Local candidate version suffix
  --release-id VERSION      Full release ID; must match the DSH version and suffix
  --suite ID                Repeat to select Assistant suites; default runs all three
  --out PATH                New output directory; it must not exist
  --config PATH             JSON config; CLI > environment > config
  --node PATH --pnpm PATH --npm PATH --git PATH

This command does not publish packages or change downstream pins.
`)
  process.exit(0)
}

const configPath = cli.config ?? process.env.DSH_RELEASE_CONFIG ?? join(dshRoot, 'release.local.json')
const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {}
const envKeys = {
  source: 'DSH_RELEASE_SOURCE', spec2gds: 'DSH_RELEASE_SPEC2GDS', suffix: 'DSH_RELEASE_SUFFIX',
  'release-id': 'DSH_RELEASE_ID', out: 'DSH_RELEASE_OUTPUT_DIR', node: 'DSH_RELEASE_NODE',
  pnpm: 'DSH_RELEASE_PNPM', npm: 'DSH_RELEASE_NPM', git: 'DSH_RELEASE_GIT',
}
const configKeys = {
  source: 'sourcePath', spec2gds: 'spec2gdsPath', suffix: 'suffix', 'release-id': 'releaseId',
  out: 'outputDir', node: 'nodePath', pnpm: 'pnpmPath', npm: 'npmPath', git: 'gitPath',
}
const option = name => cli[name] ?? process.env[envKeys[name]] ?? config[configKeys[name]]
const configDirectory = dirname(resolve(configPath))
const configuredPath = name => cli[name] !== undefined || process.env[envKeys[name]] !== undefined ? process.cwd() : configDirectory
const sourcePath = resolve(configuredPath('source'), option('source') || dshRoot)
const specPath = option('spec2gds') ? resolve(configuredPath('spec2gds'), option('spec2gds')) : undefined
const outInput = option('out') || join('TEMP_local_package_releases', `quick-${Date.now()}-${randomBytes(3).toString('hex')}`)
const outputBase = cli.out || process.env.DSH_RELEASE_OUTPUT_DIR ? process.cwd() : dirname(configPath)
const absoluteOutputPath = resolve(outputBase, outInput)
const toolPath = (name, fallback) => {
  const value = option(name) || fallback
  return value.includes('/') || value.includes('\\') ? resolve(configuredPath(name), value) : value
}
const node = toolPath('node', process.execPath)
const pnpm = toolPath('pnpm', 'pnpm')
const npm = toolPath('npm', 'npm')
const gitBin = toolPath('git', 'git')
const suites = cli.suite?.length ? cli.suite : suiteNames
if (suites.some(id => !suiteNames.includes(id))) throw new Error(`Unknown Assistant suite: ${suites.find(id => !suiteNames.includes(id))}`)

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character])
}

function safe(value) {
  return String(value ?? '').replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/(bearer\s+)[^\s,;]+/gi, '$1[redacted]')
    .replace(/((?:token|access_token|api_key|password|secret)=)[^\s&]+/gi, '$1[redacted]')
    .replace(/[\r\n\t ]+/g, ' ').trim().slice(0, 420)
}

const steps = [
  { id: 'preflight', label: 'Check host and selected commits', status: 'pending' },
  { id: 'snapshot', label: 'Copy the dirty DSH changes and clean Spec2GDS commit', status: 'pending' },
  { id: 'dependencies', label: 'Install DSH build dependencies', status: 'pending' },
  { id: 'build', label: 'Build changed packages or use the full build', status: 'pending' },
  { id: 'pack', label: 'Pack and checksum a local candidate', status: 'pending' },
  { id: 'install', label: 'Install candidate in the Spec2GDS snapshot', status: 'pending' },
  { id: 'assistant', label: `Run ${suites.join(', ')} against the candidate`, status: 'pending' },
  { id: 'complete', label: 'Finish local quick verification', status: 'pending' },
]
const statusPath = join(absoluteOutputPath, 'status.html')
let currentStage = 'Starting'
let blocker = ''
let updatedAt = ''
let activeChildren = new Set()
let interrupted = false
let commandNumber = 0
const logsPath = join(absoluteOutputPath, 'logs')
function savePage() {
  updatedAt = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' })
  const running = steps.filter(step => step.status === 'running')
  if (running.length) currentStage = running.map(step => step.label).join(' + ')
  const rows = steps.map(step => `<article class="step ${step.status}"><b>${step.status.toUpperCase()}</b><strong>${escapeHtml(step.label)}</strong><span>${escapeHtml(step.detail || '')}${step.blocker ? `<br><em>Blocker: ${escapeHtml(step.blocker)}</em>` : ''}${step.artifact ? `<br><code>${escapeHtml(step.artifact)}</code>` : ''}</span></article>`).join('\n')
  const html = readFileSync(join(scriptDirectory, 'templates/quick-status.html'), 'utf8')
    .replaceAll('{{releaseId}}', escapeHtml(releaseId || 'Selecting release'))
    .replaceAll('{{currentStage}}', escapeHtml(currentStage))
    .replaceAll('{{blocker}}', escapeHtml(blocker || 'None'))
    .replaceAll('{{updatedAt}}', escapeHtml(updatedAt))
    .replaceAll('{{outputPath}}', escapeHtml(absoluteOutputPath))
    .replace('{{steps}}', rows)
  const temporary = join(absoluteOutputPath, `.status-${process.pid}.tmp`)
  writeFileSync(temporary, html, { mode: 0o644 })
  renameSync(temporary, statusPath)
}

if (existsSync(absoluteOutputPath)) throw new Error(`Refusing to overwrite existing output folder: ${absoluteOutputPath}`)
mkdirSync(absoluteOutputPath, { recursive: true })
mkdirSync(logsPath)
const tempPath = join(tmpdir(), `dshquick-${process.pid}-${randomBytes(3).toString('hex')}`)
mkdirSync(tempPath, { recursive: true })
let releaseId = option('release-id') || ''
savePage()
process.stdout.write(`STATUS_PAGE=${pathToFileURL(statusPath).href}\n`)

function setStep(id, status, detail = '', error = '', artifact = '') {
  const step = steps.find(value => value.id === id)
  step.status = status
  step.detail = safe(detail)
  step.blocker = safe(error)
  step.artifact = artifact
  currentStage = step.label
  if (error) blocker = `${step.label}: ${safe(error)}`
  savePage()
}

function signalHandler(signal) {
  if (interrupted) return
  interrupted = true
  for (const step of steps) {
    if (step.status === 'running') setStep(step.id, 'interrupted', 'The command stopped before completion.', `Interrupted by ${signal}.`, step.artifact)
    else if (step.status === 'pending') setStep(step.id, 'blocked', '', 'The command stopped before this step.', step.artifact)
  }
  for (const child of activeChildren) try { process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') }
  process.exitCode = signal === 'SIGINT' ? 130 : 143
}
process.on('SIGINT', signalHandler)
process.on('SIGTERM', signalHandler)

function childEnv(extra = {}) {
  const toolPaths = [node, pnpm, npm, gitBin].filter(value => value.includes('/') || value.includes('\\')).map(value => dirname(resolve(value)))
  const path = [...new Set([...toolPaths, ...(process.env.PATH || '').split(delimiter)])].join(delimiter)
  const env = { ...process.env, PATH: path, DSH_TELEMETRY_DISABLED: '1',
    DSH_RELEASE_NPM: npm,
    PLAYWRIGHT_BROWSERS_PATH: join(absoluteOutputPath, 'playwright-browsers'), TMPDIR: tempPath, ...extra }
  delete env.INIT_CWD
  return env
}

function runCommand(label, command, args, cwd, env = childEnv()) {
  if (interrupted) return Promise.reject(new Error('Run interrupted.'))
  const name = `${String(++commandNumber).padStart(3, '0')}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  const stdout = join(logsPath, `${name}.stdout.txt`), stderr = join(logsPath, `${name}.stderr.txt`)
  const out = openSync(stdout, 'w'), err = openSync(stderr, 'w')
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd, env, detached: process.platform === 'linux', stdio: ['ignore', out, err], windowsHide: true })
    activeChildren.add(child)
    let finished = false
    const finish = code => {
      if (finished) return
      finished = true
      closeSync(out); closeSync(err); activeChildren.delete(child)
      if (interrupted) return fail(new Error('Run interrupted.'))
      if (code === 0) return done(readFileSync(stdout, 'utf8'))
      const text = readFileSync(stderr, 'utf8') || readFileSync(stdout, 'utf8')
      const line = text.split(/\r?\n/).map(safe).filter(Boolean).at(-1)
      fail(new Error(`${label} exited with code ${code}.${line ? ` ${line}` : ''}`))
    }
    child.once('error', error => {
      if (finished) return
      finished = true
      closeSync(out); closeSync(err); activeChildren.delete(child); fail(error)
    })
    child.once('close', finish)
  })
}

async function stage(id, artifact, action) {
  if (interrupted) throw new Error('Run interrupted.')
  setStep(id, 'running', 'In progress.', '', artifact)
  try {
    const detail = await action()
    if (interrupted) return
    setStep(id, 'passed', detail, '', artifact)
  }
  catch (error) {
    if (interrupted) return
    setStep(id, 'failed', 'This step failed.', error.message, artifact)
    let later = false
    for (const step of steps) {
      if (step.id === id) { later = true; continue }
      if (later && step.status === 'pending') setStep(step.id, 'blocked', '', error.message)
    }
    throw error
  }
}

function git(args, cwd) { return execFileSync(gitBin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
function dirtyPaths(root) {
  const tracked = git(['diff', 'HEAD', '--name-only', '-z'], root).split('\0').filter(Boolean)
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], root).split('\0').filter(Boolean)
  return [...new Set([...tracked, ...untracked])].sort()
}
function prepareDirtySnapshot(source, destination, commit) {
  mkdirSync(dirname(destination), { recursive: true })
  execFileSync(gitBin, ['clone', '--shared', '--no-checkout', '--quiet', source, destination], { stdio: 'ignore' })
  execFileSync(gitBin, ['checkout', '--detach', '--quiet', commit], { cwd: destination, stdio: 'ignore' })
  const diff = execFileSync(gitBin, ['diff', 'HEAD', '--binary'], { cwd: source })
  if (diff.length) execFileSync(gitBin, ['apply', '--binary', '-'], { cwd: destination, input: diff, stdio: ['pipe', 'ignore', 'pipe'] })
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], source).split('\0').filter(Boolean)
  for (const file of untracked) {
    const from = join(source, file), to = join(destination, file)
    mkdirSync(dirname(to), { recursive: true })
    cpSync(from, to, { recursive: true, dereference: false, force: true })
  }
}

function releaseVersion(root, commit) {
  return JSON.parse(git(['show', `${commit}:apps/cli/package.json`], root)).version.split('-')[0]
}

async function main() {
  await stage('preflight', absoluteOutputPath, async () => {
    const glibc = process.report?.getReport?.().header?.glibcVersionRuntime
    if (process.platform !== 'linux' || process.arch !== 'x64' || !glibc) throw new Error('Release checks require Linux x64 with glibc.')
    const nodeVersion = (await runCommand('Check Node version', node, ['--version'], sourcePath)).trim()
    if (!/^v24\./.test(nodeVersion)) throw new Error(`Quick release checks require Node 24; found ${nodeVersion}.`)
    if (!specPath || !existsSync(join(specPath, '.git'))) throw new Error('Set --spec2gds to a local Git checkout.')
    if (!existsSync(join(sourcePath, '.git'))) throw new Error(`DSH path is not a Git checkout: ${sourcePath}`)
    const specDirty = git(['status', '--porcelain'], specPath).trim()
    if (specDirty) throw new Error('Spec2GDS must be clean. The command tests a clean snapshot.')
    const dshCommit = git(['rev-parse', 'HEAD'], sourcePath).trim()
    const specCommit = git(['rev-parse', 'HEAD'], specPath).trim()
    const suffix = option('suffix') || String(releaseId).match(/-(ankdesh\.\d+)$/)?.[1]
    if (!suffix || !/^ankdesh\.\d+$/.test(suffix)) throw new Error('Set --suffix ankdesh.N or a full --release-id.')
    const expected = `${releaseVersion(sourcePath, dshCommit)}-${suffix}`
    if (releaseId && releaseId !== expected) throw new Error(`Release ID does not match the DSH version; expected ${expected}.`)
    releaseId = expected
    const pnpmVersion = (await runCommand('Check pnpm version', pnpm, ['--version'], sourcePath)).trim()
    const npmVersion = (await runCommand('Check npm version', npm, ['--version'], sourcePath)).trim()
    return `DSH ${dshCommit.slice(0, 12)} (dirty changes allowed), Spec2GDS ${specCommit.slice(0, 12)} clean; Node ${nodeVersion}, pnpm ${pnpmVersion}, npm ${npmVersion}.`
  })

  const dshSnapshot = join(absoluteOutputPath, 'checkouts/dsh')
  const specSnapshot = join(absoluteOutputPath, 'checkouts/spec2gds')
  const candidate = join(absoluteOutputPath, 'release')
  const development = join(absoluteOutputPath, 'development')
  const verification = join(absoluteOutputPath, 'verification')
  let dshCommit, specCommit, buildMode = 'selective'
  await stage('snapshot', join(absoluteOutputPath, 'checkouts'), async () => {
    dshCommit = git(['rev-parse', 'HEAD'], sourcePath).trim()
    specCommit = git(['rev-parse', 'HEAD'], specPath).trim()
    prepareDirtySnapshot(sourcePath, dshSnapshot, dshCommit)
    execFileSync(gitBin, ['clone', '--shared', '--no-checkout', '--quiet', specPath, specSnapshot], { stdio: 'ignore' })
    execFileSync(gitBin, ['checkout', '--detach', '--quiet', specCommit], { cwd: specSnapshot, stdio: 'ignore' })
    if (git(['status', '--porcelain'], specSnapshot).trim()) throw new Error('Spec2GDS snapshot is not clean.')
    return 'Isolated snapshots created; the supplied checkouts stay untouched.'
  })

  await stage('dependencies', join(dshSnapshot, 'node_modules'), async () => {
    await runCommand('Install DSH dependencies', pnpm,
      ['--store-dir', join(absoluteOutputPath, 'pnpm-store'), 'install', '--frozen-lockfile'], dshSnapshot)
    return 'DSH dependencies are ready in the run snapshot.'
  })

  const selectedBuild = dirtyPaths(sourcePath)
  const packageTargets = new Set()
  let requiresFullBuild = selectedBuild.length === 0
  for (const file of selectedBuild) {
    const parts = file.split('/')
    if (parts[0] !== 'packages' || parts.length < 4 || /(^|\/)(?:tsconfig|package)\.json$/.test(file)
      || parts.some(part => ['bundle', 'test-support'].includes(part))) {
      requiresFullBuild = true
      continue
    }
    const packageRoot = parts.slice(0, 3).join('/')
    if (!existsSync(join(dshSnapshot, packageRoot, 'tsconfig.json'))) requiresFullBuild = true
    else packageTargets.add(packageRoot)
  }
  if (!packageTargets.size) requiresFullBuild = true

  await stage('build', join(dshSnapshot, 'lib'), async () => {
    if (requiresFullBuild) {
      buildMode = 'full'
      await runCommand('Build all official DSH packages', pnpm, ['run', 'build:official', '--serial'], dshSnapshot)
      return 'A shared or unknown change selected the full official DSH build.'
    }
    if ([...packageTargets].some(path => path.startsWith('packages/host/'))) {
      await runCommand('Generate Host Typert declarations', node, ['--import', 'tsx/esm', 'scripts/generate-typert.ts'], dshSnapshot)
    }
    await runCommand('Build changed package dependency closure', pnpm,
      ['exec', 'tsc', '-b', ...[...packageTargets].map(path => join(dshSnapshot, path, 'tsconfig.json'))], dshSnapshot)
    return `Built ${packageTargets.size} changed DSH package project(s) and their TypeScript reference closure.`
  })

  const packArgs = ['--product', join(specSnapshot, 'ai-assistant'), '--out', candidate,
    '--suffix', releaseId.split('-').at(-1), '--source', dshSnapshot, '--allow-dirty']
  await stage('pack', candidate, async () => {
    try {
      await runCommand('Pack local DSH candidate', node, [join(dshSnapshot, 'scripts/package-release/pack.mjs'), ...packArgs], dshSnapshot)
    } catch (error) {
      if (buildMode !== 'selective') throw error
      rmSync(candidate, { recursive: true, force: true })
      setStep('build', 'running', 'Selective outputs were incomplete; falling back to the full build.', '', join(dshSnapshot, 'lib'))
      await runCommand('Fallback full official DSH build', pnpm, ['run', 'build:official', '--serial'], dshSnapshot)
      buildMode = 'full-fallback'
      setStep('build', 'passed', 'A full build supplied missing baseline outputs.', '', join(dshSnapshot, 'lib'))
      await runCommand('Pack candidate after full build', node, [join(dshSnapshot, 'scripts/package-release/pack.mjs'), ...packArgs], dshSnapshot)
    }
    const manifestBytes = readFileSync(join(candidate, 'release-manifest.json'))
    const manifest = JSON.parse(manifestBytes)
    const checksum = createHash('sha256').update(manifestBytes).digest('hex')
    if (manifest.releaseId !== releaseId || manifest.sourceCommit !== dshCommit || manifest.consumerCommit !== specCommit
      || !manifest.sourceDirty || !manifest.sourceDiffSha256
      || readFileSync(join(candidate, 'release-manifest.sha256'), 'utf8').trim() !== checksum) {
      throw new Error('Candidate identity, dirty-tree fingerprint, or manifest checksum differs.')
    }
    return `${manifest.packages.length} local archives packed; manifest SHA-256 ${checksum}.`
  })

  await stage('install', development, async () => {
    await runCommand('Build Spec2GDS against candidate', node, [join(dshSnapshot, 'scripts/package-release/verify.mjs'),
      '--from', candidate, '--product', join(specSnapshot, 'ai-assistant'), '--out', development, '--development'], dshSnapshot)
    return 'Spec2GDS development profile installed from the local candidate.'
  })

  await stage('assistant', join(verification, 'application-assistant/summary.json'), async () => {
    mkdirSync(verification, { recursive: true })
    const args = [join(dshSnapshot, 'scripts/package-release/acceptance.mjs'), '--from', candidate,
      '--consumer', specSnapshot, '--development', development, '--verification', verification,
      '--mode', 'assistant']
    for (const suite of suites) args.push('--suite', suite)
    const playwrightPackage = join(specSnapshot, 'tests/ui-scenarios')
    await runCommand('Install Assistant browser tools', npm,
      ['--prefix', playwrightPackage, 'ci', '--no-audit', '--no-fund'], specSnapshot)
    const playwright = join(playwrightPackage, 'node_modules/playwright')
    await runCommand('Install Chromium', join(playwrightPackage, 'node_modules/.bin/playwright'), ['install', 'chromium'], specSnapshot)
    args.push('--browser', playwright)
    await runCommand('Run Assistant-focused Spec2GDS checks', node, args, dshSnapshot)
    const report = JSON.parse(readFileSync(join(verification, 'application-assistant/summary.json'), 'utf8'))
    const selected = report.suites.filter(suite => suites.includes(suite.id))
    if (selected.some(suite => suite.status !== 'passed')) throw new Error('One or more selected Assistant suites failed.')
    return `Selected Assistant checks passed (${selected.map(suite => suite.id).join(', ')}). No Spec2GDS pins changed.`
  })

  await stage('complete', absoluteOutputPath, async () => {
    writeFileSync(join(absoluteOutputPath, 'quick-summary.json'), JSON.stringify({
      releaseId, dshCommit, spec2gdsCommit: specCommit, sourceDiffSha256: JSON.parse(readFileSync(join(candidate, 'release-manifest.json'))).sourceDiffSha256,
      buildMode, suites, candidate, verification, result: 'local-only',
    }, null, 2) + '\n')
    return 'Local candidate and Assistant verification evidence are ready. No publish or pin update was made.'
  })
  process.stdout.write(`QUICK_CANDIDATE=${candidate}\nQUICK_VERIFICATION=${verification}\n`)
}

async function run() {
  try { await main() }
  catch (error) {
    if (!interrupted) {
      const running = steps.find(step => step.status === 'running')
      if (running) setStep(running.id, 'failed', 'This step failed.', error.message, running.artifact)
      process.stderr.write(`Quick release failed: ${safe(error.message)}\nStatus page: ${statusPath}\n`)
      process.exitCode = 1
    }
  } finally {
    process.off('SIGINT', signalHandler)
    process.off('SIGTERM', signalHandler)
    rmSync(tempPath, { recursive: true, force: true })
  }
}

run()
