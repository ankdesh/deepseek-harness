#!/usr/bin/env node
/** Run the shared DSH package release flow on this machine. */
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  accessSync, closeSync, constants as fsConstants, existsSync, globSync, mkdirSync, openSync, readFileSync,
  renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createRequire } from 'node:module'
import { requiredChecks } from './release-policy.mjs'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const forkRoot = resolve(scriptDirectory, '../..')
const templatePath = join(scriptDirectory, 'templates/status.html')
const stepDefinitions = [
  ['preflight', 'Check host, tools, inputs, and release policy', 'shared'],
  ['snapshots', 'Create exact local commit snapshots', 'shared'],
  ['dsh-install', 'Install DSH build dependencies', 'shared'],
  ['dsh-build', 'Build the DSH package candidate', 'shared'],
  ['dsh-checks', 'Run focused DSH release checks', 'shared'],
  ['pack', 'Pack and verify the shared candidate archives', 'shared'],
  ['spec-build', 'Build Spec2GDS against the candidate', 'spec2gds'],
  ['spec-profiles', 'Verify clean Spec2GDS profile installs', 'spec2gds'],
  ['spec-tools', 'Prepare Spec2GDS acceptance tools', 'shared'],
  ['spec-acceptance', 'Run Assistant unit, browser, and launch checks', 'spec2gds'],
  ['spec-catalogue', 'Check the Assistant evaluation catalogue (diagnostic)', 'spec2gds', false],
  ['sam-tools', 'Prepare sam-flows acceptance tools', 'sam-flows'],
  ['sam-acceptance', 'Run sam-flows acceptance checks', 'sam-flows'],
  ['bundle', 'Create and verify the local release bundle', 'final'],
  ['spec-review', 'Stage Spec2GDS dependency updates for review', 'final'],
  ['sam-review', 'Stage sam-flows dependency updates for review', 'final'],
  ['complete', 'Finish final release verification', 'final'],
]
const stepIndex = new Map(stepDefinitions.map(([id], index) => [id, index]))
const runnerArgs = process.argv.slice(2)
if (runnerArgs[0] === '--') runnerArgs.shift()
const { values: cli } = parseArgs({
  options: {
    config: { type: 'string' }, source: { type: 'string' }, spec2gds: { type: 'string' },
    'sam-flows': { type: 'string' }, 'source-commit': { type: 'string' },
    'spec2gds-commit': { type: 'string' }, 'sam-flows-commit': { type: 'string' },
    suffix: { type: 'string' }, 'release-id': { type: 'string' }, scope: { type: 'string' },
    'other-check': { type: 'string' }, 'other-reason': { type: 'string' },
    'pilot-receipt': { type: 'string' }, out: { type: 'string' },
    resume: { type: 'string' },
    node: { type: 'string' }, pnpm: { type: 'string' }, npm: { type: 'string' },
    python: { type: 'string' }, uv: { type: 'string' }, git: { type: 'string' },
    verilator: { type: 'string' }, playwright: { type: 'string' }, help: { type: 'boolean' },
  },
  allowPositionals: false,
  args: runnerArgs,
})

function usage() {
  return `Usage: node scripts/package-release/local-release.mjs --spec2gds PATH --sam-flows PATH --suffix ankdesh.N [options]

Options:
  --source PATH                 DSH checkout (default: this checkout)
  --source-commit COMMIT        Exact local DSH commit (default: checkout HEAD)
  --spec2gds-commit COMMIT      Exact local Spec2GDS commit (default: checkout HEAD)
  --sam-flows-commit COMMIT     Exact local sam-flows commit (default: checkout HEAD)
  --release-id ID               Expected ID; must match the package version and suffix
  --scope joint|spec2gds|sam-flows
  --other-check check|unaffected|defer
  --other-reason TEXT            Required for unaffected or defer
  --pilot-receipt PATH           Local promotion.json for a completed joint pilot
  --out PATH                     New, empty run folder; it must not exist
  --resume PATH                  Resume this existing run folder and reuse matching passed steps
  --config PATH                  Optional JSON config; CLI > environment > config
  --node PATH --pnpm PATH --npm PATH --python PATH --uv PATH --git PATH
  --verilator PATH --playwright PATH

The default run folder is a unique child of TEMP_local_package_releases.
`
}

if (cli.help) {
  process.stdout.write(usage())
  process.exit(0)
}

const environmentKeys = {
  source: 'DSH_RELEASE_SOURCE', spec2gds: 'DSH_RELEASE_SPEC2GDS',
  'sam-flows': 'DSH_RELEASE_SAM_FLOWS', 'source-commit': 'DSH_RELEASE_SOURCE_COMMIT',
  'spec2gds-commit': 'DSH_RELEASE_SPEC2GDS_COMMIT', 'sam-flows-commit': 'DSH_RELEASE_SAM_FLOWS_COMMIT',
  suffix: 'DSH_RELEASE_SUFFIX', 'release-id': 'DSH_RELEASE_ID', scope: 'DSH_RELEASE_SCOPE',
  'other-check': 'DSH_RELEASE_OTHER_CHECK', 'other-reason': 'DSH_RELEASE_OTHER_REASON',
  'pilot-receipt': 'DSH_RELEASE_PILOT_RECEIPT', out: 'DSH_RELEASE_OUTPUT_DIR',
  node: 'DSH_RELEASE_NODE', pnpm: 'DSH_RELEASE_PNPM', npm: 'DSH_RELEASE_NPM',
  python: 'DSH_RELEASE_PYTHON', uv: 'DSH_RELEASE_UV', git: 'DSH_RELEASE_GIT',
  verilator: 'DSH_RELEASE_VERILATOR', playwright: 'DSH_RELEASE_PLAYWRIGHT',
}
const configNames = {
  source: 'sourcePath', spec2gds: 'spec2gdsPath', 'sam-flows': 'samFlowsPath',
  'source-commit': 'sourceCommit', 'spec2gds-commit': 'spec2gdsCommit',
  'sam-flows-commit': 'samFlowsCommit', suffix: 'suffix', 'release-id': 'releaseId',
  scope: 'scope', 'other-check': 'otherCheck', 'other-reason': 'otherReason',
  'pilot-receipt': 'pilotReceipt', out: 'outputDir', node: 'nodePath', pnpm: 'pnpmPath',
  npm: 'npmPath', python: 'pythonPath', uv: 'uvPath', git: 'gitPath',
  verilator: 'verilatorPath', playwright: 'playwrightPath',
}

function readConfigPath() {
  return cli.config ?? process.env.DSH_RELEASE_CONFIG ?? join(forkRoot, 'release.local.json')
}

function readConfig(path) {
  if (!existsSync(path)) return {}
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Local release config must contain a JSON object.')
  }
  return parsed
}

const selectedConfigPath = readConfigPath()
let earlyConfig = {}
let configReadError
try {
  earlyConfig = readConfig(selectedConfigPath)
} catch (error) {
  configReadError = error
}

function mergedOptions(config) {
  const result = {}
  for (const [option, envName] of Object.entries(environmentKeys)) {
    result[option] = cli[option] ?? process.env[envName] ?? config[configNames[option]] ?? previousState?.inputs?.[option]
  }
  result.source ??= forkRoot
  result.scope ??= 'joint'
  result['other-check'] ??= 'check'
  result.node ??= process.execPath
  result.pnpm ??= 'pnpm'
  result.npm ??= 'npm'
  result.python ??= 'python3'
  result.uv ??= 'uv'
  result.git ??= 'git'
  result.verilator ??= 'verilator'
  result.configPath = readConfigPath()
  return result
}

function htmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character])
}

function safeText(value, limit = 420) {
  return String(value ?? '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/(bearer\s+)[^\s,;]+/gi, '$1[redacted]')
    .replace(/((?:token|access_token|api_key|password|secret)=)[^\s&]+/gi, '$1[redacted]')
    .replace(/[\r\n\t ]+/g, ' ').trim().slice(0, limit)
}

function localTime() {
  return new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' })
}

function renderPage(state) {
  const template = readFileSync(templatePath, 'utf8')
  const renderStep = step => {
    const status = ['pending', 'running', 'passed', 'failed', 'blocked', 'skipped', 'interrupted', 'deferred'].includes(step.status)
      ? step.status : 'pending'
    const detail = step.detail ? `<p class="details">${htmlEscape(step.detail)}</p>` : ''
    const blocker = step.blocker ? `<p class="details"><strong>${step.required === false ? 'Issue:' : 'Blocker:'}</strong> ${htmlEscape(step.blocker)}</p>` : ''
    const artifact = step.artifact ? `<p class="details"><strong>Artifact:</strong> <code>${htmlEscape(step.artifact)}</code></p>` : ''
    const group = step.required === false ? '<p class="details muted">Diagnostic only; does not block release approval.</p>' : ''
    const failure = step.failureKind ? `<p class="details"><strong>Failure type:</strong> ${htmlEscape(step.failureKind)}</p>` : ''
    return `<article class="step ${status}"><div class="step-head"><span class="badge">${status}</span><h3>${htmlEscape(step.label)}</h3></div><div>${group}${detail}${failure}${blocker}${artifact}</div></article>`
  }
  const laneLabels = new Map([
    ['shared', 'Shared candidate and release evidence'], ['spec2gds', 'Spec2GDS checks'],
    ['sam-flows', 'sam-flows checks'], ['final', 'Bundle and downstream review'],
  ])
  const steps = ['shared', 'spec2gds', 'sam-flows', 'final'].map(group =>
    `<section class="lane"><h2>${laneLabels.get(group)}</h2><div class="lane-steps">${state.steps.filter(step => step.group === group).map(renderStep).join('\n')}</div></section>`,
  ).join('\n')
  const replacements = {
    '{{releaseId}}': htmlEscape(state.releaseId || 'Selecting release'),
    '{{currentStage}}': htmlEscape(state.currentStage || 'Starting'),
    '{{currentBlocker}}': htmlEscape(state.blocker || 'None'),
    '{{updatedAt}}': htmlEscape(state.updatedAt),
    '{{outputPath}}': htmlEscape(state.outputPath),
    '{{steps}}': steps,
  }
  return template.replace(/\{\{releaseId\}\}|\{\{currentStage\}\}|\{\{currentBlocker\}\}|\{\{updatedAt\}\}|\{\{outputPath\}\}|\{\{steps\}\}/g, token => replacements[token])
}

function savePage(state) {
  state.updatedAt = localTime()
  const running = state.steps.filter(step => step.status === 'running').map(step => step.label)
  if (running.length) state.currentStage = running.join(' + ')
  const blockers = state.steps.filter(step => ['failed', 'interrupted'].includes(step.status) && step.required !== false && step.blocker)
    .map(step => `${step.label}: ${step.blocker}`)
  state.blocker = blockers.join(' | ')
  const stateTemporary = join(dirname(state.statusPath), `.run-state-${process.pid}.tmp`)
  writeFileSync(stateTemporary, JSON.stringify({
    schemaVersion: 1, releaseId: state.releaseId, outputPath: state.outputPath,
    updatedAt: state.updatedAt, currentStage: state.currentStage, blocker: state.blocker,
    inputs: state.inputs, steps: state.steps,
  }, null, 2) + '\n', { mode: 0o600 })
  renameSync(stateTemporary, join(dirname(state.statusPath), 'run-state.json'))
  const temporary = join(dirname(state.statusPath), `.status-${process.pid}.tmp`)
  writeFileSync(temporary, renderPage(state), { mode: 0o644 })
  renameSync(temporary, state.statusPath)
}

function makeState(outputPath, previous) {
  const oldSteps = new Map((previous?.steps || []).map(step => [step.id, step]))
  return {
    outputPath,
    statusPath: join(outputPath, 'status.html'),
    releaseId: previous?.releaseId || 'Selecting release',
    currentStage: previous?.currentStage || 'Starting',
    blocker: previous?.blocker || '',
    inputs: previous?.inputs || {},
    interrupted: false,
    resuming: Boolean(previous),
    steps: stepDefinitions.map(([id, label, group, required = true]) => {
      const old = oldSteps.get(id)
      const status = old?.status === 'running' || old?.status === 'interrupted' ? 'pending' : old?.status || 'pending'
      return {
      id, label, group, required, status,
      detail: status === 'pending' ? '' : old?.detail || '',
      blocker: status === 'pending' ? '' : old?.blocker || '',
      artifact: old?.artifact || '', fingerprint: old?.fingerprint || '', failureKind: old?.failureKind || '',
      }
    }),
  }
}

function setStep(state, id, status, detail = '', blocker = '', artifact = '', extra = {}) {
  const step = state.steps[stepIndex.get(id)]
  step.status = status
  step.detail = safeText(detail)
  step.blocker = safeText(blocker)
  step.artifact = artifact
  step.failureKind = extra.failureKind || (status === 'failed' ? 'setup' : '')
  if (status === 'running') state.currentStage = step.label
  savePage(state)
}

function markBlockedAfter(state, id, reason) {
  const index = stepIndex.get(id)
  for (const step of state.steps.slice(index + 1)) {
    if (step.status === 'pending') {
      step.status = 'blocked'
      step.blocker = safeText(reason)
    }
  }
  savePage(state)
}

function markBlockedLane(state, id, reason, lane) {
  const index = stepIndex.get(id)
  for (const step of state.steps.slice(index + 1)) {
    if (step.group === lane && step.status === 'pending') {
      step.status = 'blocked'
      step.blocker = safeText(reason)
    }
  }
  savePage(state)
}

const provisionalOut = cli.resume ?? cli.out ?? process.env.DSH_RELEASE_OUTPUT_DIR ?? earlyConfig.outputDir
  ?? join(forkRoot, 'TEMP_local_package_releases', `run-${Date.now()}-${randomBytes(3).toString('hex')}`)
const configDirectory = dirname(resolve(selectedConfigPath))
const outputBase = cli.resume !== undefined || cli.out !== undefined || process.env.DSH_RELEASE_OUTPUT_DIR !== undefined
  ? process.cwd() : earlyConfig.outputDir ? configDirectory : forkRoot
const outputPath = resolve(outputBase, provisionalOut)
const resuming = cli.resume !== undefined
if (resuming && !existsSync(join(outputPath, 'run-state.json'))) {
  process.stderr.write(`Cannot resume: run-state.json is missing from ${outputPath}\n`)
  process.exit(2)
}
if (!resuming && existsSync(outputPath)) {
  await new Promise(resolveWrite => process.stderr.write(
    `Refusing to overwrite existing output folder: ${outputPath}\n`, resolveWrite,
  ))
  process.exit(2)
}
if (!resuming) mkdirSync(outputPath, { recursive: true })
mkdirSync(join(outputPath, 'logs'), { recursive: true })
const executionTempPath = join(tmpdir(), `dshrl-${process.pid}-${randomBytes(3).toString('hex')}`)
mkdirSync(executionTempPath, { recursive: true })
const previousState = resuming ? JSON.parse(readFileSync(join(outputPath, 'run-state.json'), 'utf8')) : undefined
if (previousState && previousState.schemaVersion !== 1) throw new Error('Unsupported local release resume state.')
if (previousState && resolve(previousState.outputPath) !== outputPath) throw new Error('Resume state belongs to a different output folder.')
const state = makeState(outputPath, previousState)
savePage(state)
process.stdout.write(`STATUS_PAGE=${pathToFileURL(state.statusPath).href}\n`)

let options
const activeChildren = new Set()
let activeStage = 'preflight'
let commandNumber = 0

class RunInterrupted extends Error {}

function interrupt(signal) {
  if (state.interrupted) return
  state.interrupted = true
  const running = state.steps.filter(step => step.status === 'running')
  for (const step of running) {
    step.status = 'interrupted'
    step.blocker = `Run interrupted by ${signal}.`
    step.detail = 'This step did not finish.'
  }
  for (const step of state.steps) if (step.status === 'pending') {
    step.status = 'blocked'
    step.blocker = 'The run stopped before this step.'
  }
  state.currentStage = running.map(step => step.label).join(' + ') || 'Run interrupted'
  state.blocker = `Run interrupted by ${signal}.`
  savePage(state)
  for (const child of activeChildren) {
    if (!child.pid) continue
    try { process.kill(-child.pid, 'SIGTERM') } catch { try { child.kill('SIGTERM') } catch {} }
    setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch {} }
      }
    }, 2500).unref()
  }
  process.exitCode = signal === 'SIGINT' ? 130 : 143
}
process.on('SIGINT', interrupt)
process.on('SIGTERM', interrupt)

function runCommand(label, command, args, { cwd, env = process.env, timeoutMs = 0 } = {}) {
  if (state.interrupted) return Promise.reject(new RunInterrupted('Run interrupted.'))
  const name = `${String(++commandNumber).padStart(3, '0')}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  const stdoutPath = join(outputPath, 'logs', `${name}.stdout.txt`)
  const stderrPath = join(outputPath, 'logs', `${name}.stderr.txt`)
  const outFd = openSync(stdoutPath, 'w')
  const errFd = openSync(stderrPath, 'w')
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd, env, detached: process.platform === 'linux',
      stdio: ['ignore', outFd, errFd], windowsHide: true,
    })
    activeChildren.add(child)
    let timedOut = false
    let finished = false
    let timer
    if (timeoutMs > 0) timer = setTimeout(() => {
      timedOut = true
      try { process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') }
    }, timeoutMs)
    const finish = code => {
      if (finished) return
      finished = true
      if (timer) clearTimeout(timer)
      closeSync(outFd)
      closeSync(errFd)
      activeChildren.delete(child)
      if (state.interrupted) return rejectPromise(new RunInterrupted('Run interrupted.'))
      if (code === 0 && !timedOut) return resolvePromise(readFileSync(stdoutPath, 'utf8'))
      const source = readFileSync(stderrPath, 'utf8') || readFileSync(stdoutPath, 'utf8')
      const lines = source.split(/\r?\n/).map(line => safeText(line)).filter(Boolean)
      const useful = lines.find(line => /\b(?:Error:|ERR_[A-Z_]+|npm ERR!|E[A-Z]{2,})\b/.test(line))
        ?? lines.filter(line => !/^Node\.js v\d|^\[ELIFECYCLE\]/.test(line)).at(-1)
      const cause = timedOut ? 'timed out' : code === null ? 'was stopped' : `exited with code ${code}`
      rejectPromise(new Error(`${label} ${cause}.${useful ? ` ${useful}` : ''}`))
    }
    child.once('error', error => {
      if (finished) return
      finished = true
      if (timer) clearTimeout(timer)
      closeSync(outFd)
      closeSync(errFd)
      activeChildren.delete(child)
      rejectPromise(new Error(`${label}: ${safeText(error.message)}`))
    })
    child.once('close', finish)
  })
}

function stepFingerprint(id) {
  const candidateChecksum = id !== 'preflight' && id !== 'snapshots' && id !== 'dsh-install'
    && id !== 'dsh-build' && id !== 'dsh-checks' && id !== 'pack'
    && existsSync(join(outputPath, 'release/release-manifest.sha256'))
    ? readFileSync(join(outputPath, 'release/release-manifest.sha256'), 'utf8').trim() : undefined
  return createHash('sha256').update(JSON.stringify({
    id, releaseId: options?.releaseId, sourceCommit: options?.sourceCommit,
    specCommit: options?.specCommit, samCommit: options?.samCommit,
    policy: options?.policy, checks: options?.checks, toolVersions: options?.toolVersions,
    tools: options ? { node: options.node, pnpm: options.pnpm, npm: options.npm, python: options.python,
      uv: options.uv, git: options.git, verilator: options.verilator, playwright: options.playwright } : {},
    candidateChecksum, node: process.versions.node, platform: process.platform, arch: process.arch,
    glibc: process.report?.getReport?.().header?.glibcVersionRuntime,
  })).digest('hex')
}

function outputFingerprint(id) {
  if (id === 'pack' && existsSync(join(outputPath, 'release/release-manifest.sha256')))
    return readFileSync(join(outputPath, 'release/release-manifest.sha256'), 'utf8').trim()
  return undefined
}

async function stage(id, artifact, operation, config = {}) {
  activeStage = id
  const step = state.steps[stepIndex.get(id)]
  const fingerprint = stepFingerprint(id)
  const markerPath = join(outputPath, '.step-results', `${id}.json`)
  if (id !== 'preflight' && state.resuming && step.status === 'passed' && step.fingerprint === fingerprint
    && existsSync(markerPath) && existsSync(artifact)) {
    const marker = JSON.parse(readFileSync(markerPath, 'utf8'))
    if (marker.fingerprint === fingerprint && marker.outputFingerprint === outputFingerprint(id)) {
      setStep(state, id, 'passed', `Reused passed result; inputs match. ${marker.detail || ''}`.trim(), '', artifact)
      return marker.detail || 'Reused a passed result.'
    }
  }
  step.fingerprint = fingerprint
  setStep(state, id, 'running', 'In progress.', '', artifact)
  try {
    const detail = await operation()
    if (state.interrupted) throw new RunInterrupted('Run interrupted.')
    setStep(state, id, 'passed', detail || 'Completed.', '', artifact)
    const markerDirectory = join(outputPath, '.step-results')
    mkdirSync(markerDirectory, { recursive: true })
    const markerTemp = `${markerPath}.${process.pid}.tmp`
    writeFileSync(markerTemp, JSON.stringify({ fingerprint, outputFingerprint: outputFingerprint(id),
      detail: safeText(detail || 'Completed.') }, null, 2) + '\n', { mode: 0o600 })
    renameSync(markerTemp, markerPath)
    savePage(state)
    return detail
  } catch (error) {
    if (state.interrupted || error instanceof RunInterrupted) throw new RunInterrupted('Run interrupted.')
    const message = safeText(error instanceof Error ? error.message : String(error))
    setStep(state, id, 'failed', 'This step failed.', message, artifact,
      { failureKind: error?.failureKind || config.failureKind || 'setup' })
    if (config.lane && step.required !== false && config.required !== false) markBlockedLane(state, id, message, config.lane)
    else if (step.required !== false && config.required !== false) markBlockedAfter(state, id, message)
    if (step.required === false || config.required === false) return undefined
    throw error
  }
}

function configValue(config, option) {
  return cli[option] ?? process.env[environmentKeys[option]] ?? config[configNames[option]]
}

function commitAt(checkout, ref, label) {
  const revision = ref || 'HEAD'
  const value = runGitSync(['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`], checkout).trim()
  if (!/^[0-9a-f]{40}$/.test(value)) throw new Error(`${label} must resolve to a full commit ID.`)
  return value
}

function runGitSync(args, cwd) {
  return execFileSync(options.git, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function checkHost() {
  const report = process.report?.getReport?.()
  if (process.platform !== 'linux' || process.arch !== 'x64' || !report?.header?.glibcVersionRuntime) {
    throw new Error('Release checks require Linux x64 with glibc.')
  }
}

function releaseVersion(sourcePath) {
  const manifest = JSON.parse(runGitSync(['show', `${options.sourceCommit}:apps/cli/package.json`], sourcePath))
  const base = String(manifest.version).split('-')[0]
  if (!/^\d+\.\d+\.\d+$/.test(base)) throw new Error('Could not read the DSH package base version.')
  return base
}

function resolveReleaseIdentity(config, opts) {
  const id = opts['release-id'] || opts.expectedReleaseId
  const suffixOption = opts.suffix
  let suffix = suffixOption
  if (id) {
    const match = String(id).match(/^(\d+\.\d+\.\d+)-(ankdesh\.\d+)$/)
    if (!match) throw new Error('Release ID must use the form 0.2.3-ankdesh.N.')
    suffix ??= match[2]
    opts.expectedReleaseId = id
  }
  if (!suffix || !/^ankdesh\.\d+$/.test(String(suffix))) {
    throw new Error('Supply --suffix ankdesh.N or --release-id 0.2.3-ankdesh.N.')
  }
  const expected = `${releaseVersion(opts.sourcePath)}-${suffix}`
  if (opts.expectedReleaseId && opts.expectedReleaseId !== expected) {
    throw new Error(`Release ID does not match the DSH base version; expected ${expected}.`)
  }
  opts.suffix = suffix
  opts.releaseId = expected
}

function makeEnv(extra = {}) {
  const configuredTools = options ? [options.node, options.pnpm, options.npm, options.python, options.uv, options.git, options.verilator] : []
  const toolDirectories = configuredTools
    .filter(tool => tool && (tool.includes('/') || tool.includes('\\')))
    .map(tool => dirname(resolve(tool)))
  const uniquePath = [...new Set([...toolDirectories, ...(process.env.PATH || '').split(delimiter).filter(Boolean)])]
  const childEnvironment = { ...process.env }
  // `INIT_CWD` can be inherited from `pnpm release:local`. Downstream Node
  // launchers use it to resolve relative config paths, which would then point
  // back to the maintainer checkout instead of the child process `cwd`.
  delete childEnvironment.INIT_CWD
  return {
    ...childEnvironment,
    PATH: uniquePath.join(delimiter),
    DSH_RELEASE_NPM: options?.npm || 'npm',
    DSH_TELEMETRY_DISABLED: '1',
    PLAYWRIGHT_BROWSERS_PATH: join(outputPath, 'playwright-browsers'),
    TMPDIR: executionTempPath,
    ...extra,
  }
}

function cloneAt(path, commit, destination) {
  mkdirSync(dirname(destination), { recursive: true })
  return runCommand('Create local snapshot', options.git,
    ['clone', '--shared', '--no-checkout', '--quiet', path, destination], { cwd: outputPath })
    .then(() => runCommand('Select exact commit', options.git,
      ['checkout', '--detach', '--quiet', commit], { cwd: destination }))
}

function verifyCloneCommit(path, expected, label) {
  verifyCloneHead(path, expected, label)
  if (runGitSync(['status', '--porcelain'], path).trim()) throw new Error(`${label} snapshot is not clean.`)
}

function verifyCloneHead(path, expected, label) {
  const actual = runGitSync(['rev-parse', 'HEAD'], path).trim()
  if (actual !== expected) throw new Error(`${label} snapshot does not match the selected commit.`)
}

function requiredToolPaths(opts) {
  return {
    node: opts.node, pnpm: opts.pnpm, npm: opts.npm, python: opts.python,
    uv: opts.uv, git: opts.git, verilator: opts.verilator,
  }
}

function resolveExecutable(command) {
  if (command.includes('/') || command.includes('\\')) return resolve(command)
  for (const directory of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    const candidate = join(directory, command)
    try {
      accessSync(candidate, fsConstants.X_OK)
      return candidate
    } catch {}
  }
  throw new Error(`Tool was not found on PATH: ${command}`)
}

function pythonArchiveScript() {
  return `import sys, tarfile\nfrom pathlib import Path\nsource=Path(sys.argv[1])\nout=Path(sys.argv[2])\nprefix=sys.argv[3]\nwith tarfile.open(out, 'w:gz', format=tarfile.PAX_FORMAT) as tar:\n    for path in sorted(source.rglob('*')):\n        if path.is_file(): tar.add(path, arcname=str(Path(prefix) / path.relative_to(source)), recursive=False)\n`
}

function verifyCandidateFiles(directory) {
  const manifestPath = join(directory, 'release-manifest.json')
  const manifestBytes = readFileSync(manifestPath)
  const checksum = createHash('sha256').update(manifestBytes).digest('hex')
  if (readFileSync(join(directory, 'release-manifest.sha256'), 'utf8').trim() !== checksum) {
    throw new Error('Candidate manifest checksum differs.')
  }
  const manifest = JSON.parse(manifestBytes)
  if (manifest.releaseId !== options.releaseId || manifest.sourceCommit !== options.sourceCommit
    || manifest.consumerCommit !== options.specCommit || manifest.samFlows?.commit !== options.samCommit) {
    throw new Error('Candidate commits or release ID differ from preflight.')
  }
  for (const archive of manifest.packages) {
    if (!/^[a-z0-9][a-z0-9._-]*\.tgz$/.test(archive.file)) throw new Error(`Invalid candidate archive path: ${archive.file}`)
    const bytes = readFileSync(join(directory, 'packages', archive.file))
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const sha512 = createHash('sha512').update(bytes).digest('base64')
    if (sha256 !== archive.sha256 || `sha512-${sha512}` !== archive.integrity) {
      throw new Error(`Candidate archive checksum differs: ${archive.name}`)
    }
  }
  if (!manifest.packages.length) throw new Error('Candidate contains no package archives.')
  options.manifest = manifest
  options.manifestChecksum = checksum
}

function retainOldAttempt(path) {
  if (!existsSync(path)) return
  const retained = `${path}.attempt-${Date.now()}-${randomBytes(2).toString('hex')}`
  renameSync(path, retained)
}

async function prepareUiTests(specRoot) {
  const uiRoot = join(specRoot, 'tests/ui-scenarios')
  await runCommand('Install browser test packages', options.npm,
    ['--prefix', uiRoot, 'ci', '--no-audit', '--no-fund'], { cwd: specRoot, env: makeEnv() })
  const playwrightBin = join(uiRoot, 'node_modules/.bin/playwright')
  await runCommand('Install Chromium for local tests', playwrightBin,
    ['install', 'chromium'], { cwd: specRoot, env: makeEnv() })
  const req = createRequire(pathToFileURL(join(uiRoot, 'package.json')))
  const modulePath = options.playwright || req.resolve('playwright')
  if (!existsSync(modulePath)) throw new Error(`Playwright module was not found at ${modulePath}.`)
  return modulePath
}

async function main() {
  if (configReadError) throw new Error(`Cannot read local release config: ${safeText(configReadError.message)}`)
  const configPath = selectedConfigPath
  const config = earlyConfig
  options = mergedOptions(config)
  options.configPath = configPath
  const configuredPath = option => cli[option] !== undefined || process.env[environmentKeys[option]] !== undefined
    ? process.cwd() : configDirectory
  options.sourcePath = resolve(configuredPath('source'), options.source)
  options.specPath = options.spec2gds ? resolve(configuredPath('spec2gds'), options.spec2gds) : undefined
  options.samPath = options['sam-flows'] ? resolve(configuredPath('sam-flows'), options['sam-flows']) : undefined
  options.scope = options.scope || 'joint'
  options.otherCheck = options['other-check'] || 'check'
  options.otherReason = options['other-reason'] || ''
  options.pilotReceipt = options['pilot-receipt']
    ? resolve(configuredPath('pilot-receipt'), options['pilot-receipt']) : undefined
  options.expectedReleaseId = options['release-id']
  options.sourceRef = options['source-commit'] || 'HEAD'
  options.specRef = options['spec2gds-commit'] || 'HEAD'
  options.samRef = options['sam-flows-commit'] || 'HEAD'
  options.node = options.node || process.execPath
  options.python = options.python || 'python3'
  options.outputPath = outputPath
  for (const [option, key] of [
    ['node', 'node'], ['pnpm', 'pnpm'], ['npm', 'npm'], ['python', 'python'],
    ['uv', 'uv'], ['git', 'git'], ['verilator', 'verilator'], ['playwright', 'playwright'],
  ]) {
    const value = options[option]
    if (value && (value.includes('/') || value.includes('\\'))) {
      options[option] = resolve(configuredPath(key), value)
    }
  }
  if (!options.python.includes('/') && !options.python.includes('\\')) {
    options.python = resolveExecutable(options.python)
  }
  state.releaseId = options.expectedReleaseId || options.suffix || 'Selecting release'
  state.outputPath = outputPath
  state.statusPath = join(outputPath, 'status.html')
  state.inputs = {
    source: options.sourcePath, spec2gds: options.specPath, 'sam-flows': options.samPath,
    'source-commit': options.sourceRef, 'spec2gds-commit': options.specRef, 'sam-flows-commit': options.samRef,
    suffix: options.suffix, 'release-id': options.expectedReleaseId, scope: options.scope,
    'other-check': options.otherCheck, 'other-reason': options.otherReason,
    'pilot-receipt': options.pilotReceipt, node: options.node, pnpm: options.pnpm,
    npm: options.npm, python: options.python, uv: options.uv, git: options.git,
    verilator: options.verilator, playwright: options.playwright,
  }
  savePage(state)

  await stage('preflight', outputPath, async () => {
    checkHost()
    if (!options.specPath || !options.samPath) throw new Error('Set both --spec2gds and --sam-flows checkout paths.')
    for (const [name, path] of [['DSH', options.sourcePath], ['Spec2GDS', options.specPath], ['sam-flows', options.samPath]]) {
      if (!existsSync(join(path, '.git'))) throw new Error(`${name} path is not a Git checkout: ${path}`)
    }
    options.sourceCommit = commitAt(options.sourcePath, options.sourceRef, 'DSH')
    options.specCommit = commitAt(options.specPath, options.specRef, 'Spec2GDS')
    options.samCommit = commitAt(options.samPath, options.samRef, 'sam-flows')
    resolveReleaseIdentity(config, options)
    state.releaseId = options.releaseId
    const scopePolicy = { scope: options.scope, other: options.otherCheck, reason: options.otherReason, pilot: '' }
    if (options.scope !== 'joint') {
      if (!options.pilotReceipt || !existsSync(options.pilotReceipt)) {
        throw new Error('An app-specific release requires a local --pilot-receipt from a completed joint release.')
      }
      const receipt = JSON.parse(readFileSync(options.pilotReceipt, 'utf8'))
      scopePolicy.pilot = receipt.releaseId
      const policy = requiredChecks(scopePolicy)
      if (receipt.scope !== 'joint' || receipt.existing || receipt.approvals?.spec2gds?.status !== 'approved'
        || receipt.approvals?.['sam-flows']?.status !== 'approved') {
        throw new Error('The local pilot receipt must show a completed joint release with both apps approved.')
      }
      if (!/^\d+\.\d+\.\d+-ankdesh\.\d+$/.test(receipt.releaseId || '')) {
        throw new Error('The local pilot receipt has an invalid release ID.')
      }
      options.policy = { ...scopePolicy, pilot: receipt.releaseId }
      options.checks = policy
    } else {
      options.policy = { ...scopePolicy, pilot: '' }
      options.checks = requiredChecks(options.policy)
    }
    options.nodeVersion = (await runCommand('Check Node version', options.node, ['--version'], { cwd: options.sourcePath })).trim()
    const nodeMatch = options.nodeVersion.match(/^v(\d+)\.(\d+)\.(\d+)$/)
    if (!nodeMatch || Number(nodeMatch[1]) !== 24 || Number(nodeMatch[2]) < 22
      || (Number(nodeMatch[2]) === 22 && Number(nodeMatch[3]) < 3)) {
      throw new Error(`Release checks require Node 24.22.3 or later in the Node 24 line; found ${options.nodeVersion}.`)
    }
    const toolVersions = {}
    const neededTools = requiredToolPaths(options)
    if (options.checks.spec2gds !== 'full') {
      if (options.checks.spec2gds === 'unaffected') delete neededTools.uv
      delete neededTools.verilator
    }
    for (const [name, path] of Object.entries(neededTools)) {
      const args = name === 'python' ? ['--version'] : ['--version']
      toolVersions[name] = safeText((await runCommand(`Check ${name}`, path, args, { cwd: options.sourcePath })).trim(), 120)
    }
    const pythonMatch = toolVersions.python?.match(/^Python (\d+)\.(\d+)/)
    if (!pythonMatch || Number(pythonMatch[1]) !== 3 || Number(pythonMatch[2]) < 12) {
      throw new Error(`Release checks require Python 3.12 or later; found ${toolVersions.python || 'no Python version'}.`)
    }
    options.toolVersions = toolVersions
    return `Host is Linux x64 with glibc. Node ${options.nodeVersion}; exact commits selected for DSH ${options.sourceCommit.slice(0, 12)}, Spec2GDS ${options.specCommit.slice(0, 12)}, and sam-flows ${options.samCommit.slice(0, 12)}.`
  })

  const sourceSnapshot = join(outputPath, 'checkouts/dsh')
  const specTest = join(outputPath, 'checkouts/spec2gds-test')
  const samTest = join(outputPath, 'checkouts/sam-flows-test')
  const specReview = join(outputPath, 'review/spec2gds')
  const samReview = join(outputPath, 'review/sam-flows')
  const candidate = join(outputPath, 'release')
  const development = join(outputPath, 'development')
  const evidenceRoot = join(outputPath, 'verification')
  const verification = join(evidenceRoot, 'spec2gds')

  await stage('snapshots', join(outputPath, 'checkouts'), async () => {
    rmSync(join(outputPath, 'checkouts'), { recursive: true, force: true })
    await cloneAt(options.sourcePath, options.sourceCommit, sourceSnapshot)
    await cloneAt(options.specPath, options.specCommit, specTest)
    await cloneAt(options.samPath, options.samCommit, samTest)
    verifyCloneCommit(sourceSnapshot, options.sourceCommit, 'DSH')
    verifyCloneCommit(specTest, options.specCommit, 'Spec2GDS')
    verifyCloneCommit(samTest, options.samCommit, 'sam-flows')
    return 'Three clean local snapshots are ready.'
  })
  verifyCloneHead(sourceSnapshot, options.sourceCommit, 'DSH')
  verifyCloneHead(specTest, options.specCommit, 'Spec2GDS')
  verifyCloneHead(samTest, options.samCommit, 'sam-flows')

  await stage('dsh-install', join(sourceSnapshot, 'node_modules'), async () => {
    await runCommand('Install DSH dependencies', options.pnpm,
      ['--store-dir', join(outputPath, 'pnpm-store'), 'install', '--frozen-lockfile'], {
      cwd: sourceSnapshot, env: makeEnv(),
    })
    return 'DSH dependencies are installed in the local snapshot.'
  })

  await stage('dsh-build', join(sourceSnapshot, 'apps/cli/lib/bin.js'), async () => {
    await runCommand('Build official DSH packages', options.pnpm, ['run', 'build:official', '--serial'], {
      cwd: sourceSnapshot, env: makeEnv(),
    })
    return 'The official DSH build completed.'
  })

  await stage('dsh-checks', join(sourceSnapshot, 'TEMP_local_release_checks'), async () => {
    const tests = [
      ...globSync('tools/product-tools/tests/*.test.mjs', { cwd: sourceSnapshot }),
      ...globSync('scripts/package-release/tests/*.test.mjs', { cwd: sourceSnapshot }),
    ]
    await runCommand('Run focused package tests', options.node, [
      '--test', 'scripts/product-profile.test.mjs', ...tests,
    ], { cwd: sourceSnapshot, env: makeEnv() })
    await runCommand('Run web app package tests', options.pnpm,
      ['exec', 'vitest', 'run', 'packages/bundle/web-app/tests'], {
        cwd: sourceSnapshot, env: makeEnv(),
      })
    return 'Focused release and Web package checks passed.'
  })

  await stage('pack', candidate, async () => {
    rmSync(candidate, { recursive: true, force: true })
    await runCommand('Pack shared DSH candidate', options.node, [
      join(sourceSnapshot, 'scripts/package-release/pack.mjs'),
      '--product', join(specTest, 'ai-assistant'), '--sam-flows', samTest,
      '--out', candidate, '--suffix', options.suffix, '--source', sourceSnapshot,
    ], { cwd: sourceSnapshot, env: makeEnv() })
    const manifest = JSON.parse(readFileSync(join(candidate, 'release-manifest.json'), 'utf8'))
    if (manifest.releaseId !== options.releaseId) throw new Error(`Packed release ID is ${manifest.releaseId}; expected ${options.releaseId}.`)
    if (manifest.sourceCommit !== options.sourceCommit || manifest.consumerCommit !== options.specCommit
      || manifest.samFlows?.commit !== options.samCommit) {
      throw new Error('The candidate manifest does not match the selected DSH, Spec2GDS, and sam-flows commits.')
    }
    options.manifest = manifest
    return `${manifest.packages.length} archives packed for ${manifest.releaseId}.`
  })
  verifyCandidateFiles(candidate)

  const needsSpecAcceptance = options.checks.spec2gds !== 'unaffected'
  const needsSamAcceptance = options.checks['sam-flows'] !== 'unaffected'
  if (needsSpecAcceptance || options.checks['sam-flows'] === 'full') {
    await stage('spec-tools', join(specTest, 'tests/ui-scenarios/node_modules'), async () => {
      options.browserModule = await prepareUiTests(specTest)
      return 'Playwright and Chromium are ready for the Assistant and sam-flows browser checks.'
    })
  } else {
    setStep(state, 'spec-tools', 'skipped', 'No selected downstream check needs browser tools.', '', join(specTest, 'tests/ui-scenarios/node_modules'))
  }
  if (!options.browserModule && (needsSpecAcceptance || options.checks['sam-flows'] === 'full')) {
    const req = createRequire(pathToFileURL(join(specTest, 'tests/ui-scenarios/package.json')))
    options.browserModule = options.playwright || req.resolve('playwright')
    if (!existsSync(options.browserModule)) throw new Error(`Playwright module was not found at ${options.browserModule}.`)
  }

  const runSpecLane = async () => {
    if (!needsSpecAcceptance) {
      mkdirSync(verification, { recursive: true })
      for (const id of ['spec-build', 'spec-profiles', 'spec-acceptance', 'spec-catalogue']) {
        setStep(state, id, 'skipped', 'Spec2GDS is outside this release scope.', '', verification)
      }
      return undefined
    }
    try {
      await stage('spec-build', development, async () => {
        retainOldAttempt(development)
        await runCommand('Build Spec2GDS against candidate', options.node, [
          join(sourceSnapshot, 'scripts/package-release/verify.mjs'), '--from', candidate,
          '--product', join(specTest, 'ai-assistant'), '--out', development, '--development',
        ], { cwd: sourceSnapshot, env: makeEnv() })
        return 'Spec2GDS development profile built from the candidate.'
      }, { lane: 'spec2gds' })
      await stage('spec-profiles', verification, async () => {
        retainOldAttempt(verification)
        await runCommand('Verify clean Spec2GDS profiles', options.node, [
          join(sourceSnapshot, 'scripts/package-release/verify.mjs'), '--from', candidate,
          '--product', join(specTest, 'ai-assistant'), '--built-product', join(development, 'development'),
          '--out', verification,
        ], { cwd: sourceSnapshot, env: makeEnv() })
        return 'Clean Spec2GDS profile installs passed.'
      }, { lane: 'spec2gds' })
      await stage('spec-acceptance', join(verification, 'application-assistant/summary.json'), async () => {
        await runCommand('Restore clean Spec2GDS test snapshot', options.git,
          ['reset', '--hard', options.specCommit], { cwd: specTest, env: makeEnv() })
        await runCommand('Remove untracked Spec2GDS test outputs', options.git,
          ['clean', '-fd'], { cwd: specTest, env: makeEnv() })
        verifyCloneCommit(specTest, options.specCommit, 'Spec2GDS')
        const testEnvironment = makeEnv({
          npm_config_cache: join(outputPath, 'npm-cache/spec2gds'),
          AI_ASSISTANT_UI_TEST_DEPS: join(specTest, 'circuit-designer'),
        })
        await runCommand('Install locked Spec Editor service dependencies', options.uv,
          ['sync', '--locked', '--all-packages', '--python', options.python], { cwd: specTest, env: testEnvironment })
        await runCommand('Install locked Circuit Designer dependencies', options.npm,
          ['ci', '--no-audit', '--no-fund'], { cwd: join(specTest, 'circuit-designer'), env: testEnvironment })
        await runCommand('Build Circuit Designer test UI', options.npm,
          ['run', 'build'], { cwd: join(specTest, 'circuit-designer'), env: testEnvironment })
        const args = [
          join(sourceSnapshot, 'scripts/package-release/acceptance.mjs'),
          '--from', candidate, '--consumer', specTest, '--development', development,
          '--verification', verification, '--mode', 'assistant', '--browser', options.browserModule,
        ]
        let commandError
        try {
          await runCommand('Run Assistant-focused Spec2GDS acceptance', options.node, args, {
            cwd: sourceSnapshot, env: testEnvironment,
          })
        } catch (error) { commandError = error }
        const summaryPath = join(verification, 'application-assistant/summary.json')
        if (!existsSync(summaryPath)) {
          if (commandError) throw commandError
          throw new Error('Assistant acceptance did not write its suite summary.')
        }
        const summary = JSON.parse(readFileSync(summaryPath, 'utf8'))
        const failed = summary.suites.filter(suite => suite.status === 'failed').map(suite => suite.id)
        if (summary.status === 'failed' || failed.length) {
          const failure = new Error(`Assistant-focused suites failed: ${failed.join(', ') || 'acceptance setup'}.`)
          failure.failureKind = summary.failureKind || 'setup'
          throw failure
        }
        if (commandError) throw commandError
        if (summary.status !== 'passed' || summary.incomplete) throw new Error('Assistant acceptance is incomplete.')
        return 'Assistant units, browser checks, and Assistant launch checks passed.'
      }, { lane: 'spec2gds' })
      await stage('spec-catalogue', join(verification, 'evaluation-catalogue'), async () => {
        const target = join(verification, 'evaluation-catalogue')
        mkdirSync(target, { recursive: true })
        const evidencePath = join(verification, 'verification.json')
        const evidence = JSON.parse(readFileSync(evidencePath, 'utf8'))
        let code = 0
        try {
          await runCommand('Check Assistant evaluation catalogue', options.npm,
            ['--prefix', join(specTest, 'ai-assistant'), 'run', 'eval', '--', '--output', target], {
              cwd: specTest, env: makeEnv(),
            })
        } catch (error) {
          code = 1
          state.steps[stepIndex.get('spec-catalogue')].detail = safeText(error.message)
        }
        evidence.records = evidence.records.filter(record => record.name !== 'evaluation-catalogue')
        evidence.records.push({ name: 'evaluation-catalogue', code, required: false,
          consumerCommit: options.specCommit, sourceDirty: false })
        writeFileSync(evidencePath, JSON.stringify(evidence, null, 2) + '\n')
        if (code) throw new Error('The Assistant evaluation catalogue check failed; release gating continues.')
        return 'Catalogue metadata and fixtures passed; this check is diagnostic only.'
      }, { lane: 'spec2gds', required: false })
      return undefined
    } catch (error) {
      return error
    }
  }

  const runSamLane = async () => {
    if (!needsSamAcceptance) {
      setStep(state, 'sam-tools', 'skipped', 'sam-flows is outside this release scope.', '', join(outputPath, 'sam-python'))
      setStep(state, 'sam-acceptance', 'skipped', 'sam-flows is outside this release scope.', '', join(evidenceRoot, 'sam-flows/approval.json'))
      return undefined
    }
    try {
      options.workflowPython = join(outputPath, 'sam-python/bin/python')
      await stage('sam-tools', join(outputPath, 'sam-python/bin/python'), async () => {
        const pythonDirectory = join(outputPath, 'sam-python')
        rmSync(pythonDirectory, { recursive: true, force: true })
        await runCommand('Create sam-flows Python environment', options.python,
          ['-m', 'venv', '--without-pip', pythonDirectory], { cwd: outputPath, env: makeEnv() })
        const pythonVersion = options.toolVersions.python.match(/^Python (\d+\.\d+)/)?.[1]
        if (!pythonVersion) throw new Error('Cannot determine the sam-flows Python site-packages path.')
        const sitePackages = join(pythonDirectory, 'lib', `python${pythonVersion}`, 'site-packages')
        mkdirSync(sitePackages, { recursive: true })
        await runCommand('Install sam-flows Python tools', options.python,
          ['-m', 'pip', 'install', '--target', sitePackages, `${join(samTest, 'python')}[log-analysis]`], {
            cwd: samTest, env: makeEnv(),
          })
        options.workflowPython = join(pythonDirectory, 'bin/python')
        return 'The sam-flows Python environment is ready.'
      }, { lane: 'sam-flows' })
      await stage('sam-acceptance', join(evidenceRoot, 'sam-flows/approval.json'), async () => {
        const output = join(evidenceRoot, 'sam-flows')
        retainOldAttempt(output)
        const approvalPath = join(output, 'approval.json')
        const args = [
          join(sourceSnapshot, 'scripts/package-release/sam-flows.mjs'),
          '--from', candidate, '--product', samTest, '--out', output,
          '--mode', options.checks['sam-flows'],
        ]
        if (options.checks['sam-flows'] === 'full') args.push('--browser', options.browserModule)
        let commandError
        try {
          await runCommand('Run sam-flows acceptance', options.node, args, {
            cwd: sourceSnapshot, env: makeEnv({
              WORKFLOW_PYTHON: options.workflowPython,
              npm_config_cache: join(outputPath, 'npm-cache/sam-flows'),
            }),
          })
        } catch (error) { commandError = error }
        if (!existsSync(approvalPath)) {
          if (commandError) throw commandError
          throw new Error('sam-flows acceptance did not write approval evidence.')
        }
        const approval = JSON.parse(readFileSync(approvalPath, 'utf8'))
        if (approval.status !== 'passed') {
          const failedStage = approval.failedStage ? ` at ${approval.failedStage}` : ''
          throw new Error(`sam-flows acceptance ${approval.status}${failedStage}.`)
        }
        if (commandError) throw commandError
        return `${approval.records.length} sam-flows evidence records passed.`
      }, { lane: 'sam-flows', failureKind: 'test' })
      return undefined
    } catch (error) {
      return error
    }
  }

  let [specFailure, samFailure] = await Promise.all([runSpecLane(), runSamLane()])
  if (specFailure && options.policy.scope === 'sam-flows' && options.policy.other === 'defer') {
    const summaryPath = join(verification, 'application-assistant/summary.json')
    const report = existsSync(summaryPath) ? JSON.parse(readFileSync(summaryPath, 'utf8')) : undefined
    const hasSuiteFailure = report?.suites?.some(suite => suite.status === 'failed')
    if (state.steps[stepIndex.get('spec-acceptance')].failureKind === 'test'
      && report?.status === 'failed' && report.failureKind === 'test' && hasSuiteFailure) {
      setStep(state, 'spec-acceptance', 'deferred',
        'Assistant-specific test failure is recorded for deferral.', options.policy.reason,
        summaryPath, { failureKind: 'test' })
      specFailure = undefined
    }
  }
  if (samFailure && options.policy.scope === 'spec2gds' && options.policy.other === 'defer'
    && options.checks['sam-flows'] === 'short') {
    const approvalPath = join(evidenceRoot, 'sam-flows/approval.json')
    const approval = existsSync(approvalPath) ? JSON.parse(readFileSync(approvalPath, 'utf8')) : undefined
    if (approval?.status === 'failed' && approval.failedStage === 'scripted' && approval.exitCode === 1) {
      setStep(state, 'sam-acceptance', 'deferred',
        'The sam-flows short check records its application-specific scripted failure.', options.policy.reason,
        approvalPath, { failureKind: 'test' })
      samFailure = undefined
    }
  }
  const failures = []
  if (specFailure) failures.push(`Spec2GDS: ${safeText(specFailure.message)}`)
  if (samFailure) failures.push(`sam-flows: ${safeText(samFailure.message)}`)
  if (failures.length) {
    const reason = failures.join(' | ')
    for (const id of ['bundle', 'spec-review', 'sam-review', 'complete']) {
      const step = state.steps[stepIndex.get(id)]
      if (step.status === 'pending') {
        step.status = 'blocked'
        step.blocker = reason
      }
    }
    savePage(state)
    throw new Error(`Downstream release checks failed. ${reason}`)
  }

  await stage('bundle', join(candidate, 'package-archives.tgz'), async () => {
    writeFileSync(join(verification, 'release-policy.json'), JSON.stringify(options.policy, null, 2) + '\n')
    await runCommand('Prepare local archive promotion', options.node, [
      join(sourceSnapshot, 'scripts/package-release/publish.mjs'),
      '--from', candidate, '--verification', verification, '--sam-verification', evidenceRoot, '--archive-only',
    ], { cwd: sourceSnapshot, env: makeEnv() })
    await runCommand('Create package archive bundle', options.python, [
      '-c', pythonArchiveScript(), join(candidate, 'packages'), join(candidate, 'package-archives.tgz'), 'packages',
    ], { cwd: outputPath, env: makeEnv() })
    await runCommand('Create verification bundle', options.python, [
      '-c', pythonArchiveScript(), join(candidate, 'consumer-verification'),
      join(candidate, 'consumer-verification.tgz'), 'consumer-verification',
    ], { cwd: outputPath, env: makeEnv() })
    const hash = (await runCommand('Hash local release bundle', options.python,
      [join(sourceSnapshot, 'scripts/package-release/verify-draft-release.py'), '--hash', candidate], {
        cwd: sourceSnapshot, env: makeEnv(),
      })).trim()
    await runCommand('Verify local release bundle', options.python, [
      join(sourceSnapshot, 'scripts/package-release/verify-draft-release.py'), candidate,
      options.releaseId, options.sourceCommit, options.specCommit, options.samCommit, hash,
    ], { cwd: sourceSnapshot, env: makeEnv() })
    options.bundleHash = hash
    return `Local archive and evidence bundles passed validation. SHA-256 ${hash}.`
  })

  if (options.manifest.samFlows && JSON.parse(readFileSync(join(candidate, 'promotion.json'), 'utf8')).approvals?.spec2gds?.status === 'approved') {
    await stage('spec-review', join(specReview, 'ai-assistant/harness.lock.json'), async () => {
      retainOldAttempt(specReview)
      await cloneAt(options.specPath, options.specCommit, specReview)
      await runCommand('Adopt candidate in Spec2GDS review snapshot', options.node, [
        join(specReview, 'ai-assistant/scripts/adopt-harness-release.mjs'), candidate,
        join(candidate, 'consumer-verification'),
      ], { cwd: specReview, env: makeEnv() })
      await runCommand('Install adopted Spec2GDS archives', options.npm,
        ['run', 'install:packages'], { cwd: join(specReview, 'ai-assistant'), env: makeEnv() })
      const diff = await runCommand('Summarize Spec2GDS review changes', options.git,
        ['status', '--short'], { cwd: specReview })
      if (!diff.trim()) throw new Error('Spec2GDS adoption produced no review changes.')
      return `Dependency changes are staged in ${specReview}; no commit was created.`
    })
  } else {
    setStep(state, 'spec-review', 'skipped', 'Spec2GDS does not have full approval in this run.', '', specReview)
  }

  if (options.manifest.samFlows && JSON.parse(readFileSync(join(candidate, 'promotion.json'), 'utf8')).approvals?.['sam-flows']?.status === 'approved') {
    await stage('sam-review', join(samReview, 'harness.lock.json'), async () => {
      retainOldAttempt(samReview)
      await cloneAt(options.samPath, options.samCommit, samReview)
      const applyOutput = join(outputPath, 'sam-adoption-verification')
      retainOldAttempt(applyOutput)
      await runCommand('Apply candidate in sam-flows review snapshot', options.node, [
        join(sourceSnapshot, 'scripts/package-release/sam-flows.mjs'),
        '--from', candidate, '--product', samReview, '--out', applyOutput,
        '--mode', 'published', '--apply',
      ], { cwd: sourceSnapshot, env: makeEnv({ WORKFLOW_PYTHON: options.workflowPython }) })
      const diff = await runCommand('Summarize sam-flows review changes', options.git,
        ['status', '--short'], { cwd: samReview })
      if (!diff.trim()) throw new Error('sam-flows adoption produced no review changes.')
      return `Dependency changes are staged in ${samReview}; no commit was created.`
    })
  } else {
    setStep(state, 'sam-review', 'skipped', 'sam-flows does not have full approval in this run.', '', samReview)
  }

  await stage('complete', outputPath, async () => {
    const commits = {
      dsh: options.sourceCommit, spec2gds: options.specCommit, samFlows: options.samCommit,
    }
    writeFileSync(join(outputPath, 'run-summary.json'), JSON.stringify({
      releaseId: options.releaseId, scope: options.scope, commits,
      bundleSha256: options.bundleHash, outputPath, toolVersions: options.toolVersions,
      reviewCheckouts: {
        spec2gds: state.steps[stepIndex.get('spec-review')].status === 'passed' ? specReview : null,
        samFlows: state.steps[stepIndex.get('sam-review')].status === 'passed' ? samReview : null,
      },
    }, null, 2) + '\n')
    return 'Release bundle and approved downstream review changes are ready locally.'
  })
  state.currentStage = 'Complete'
  state.blocker = ''
  savePage(state)
  process.stdout.write(`RELEASE_BUNDLE=${outputPath}\nBUNDLE_SHA256=${options.bundleHash}\n`)
}

async function run() {
  try {
    await main()
  } catch (error) {
    if (state.interrupted || error instanceof RunInterrupted) {
      process.exitCode ||= 130
      process.stdout.write(`Run stopped. Status page: ${state.statusPath}\n`)
      return
    }
    const message = safeText(error instanceof Error ? error.message : String(error))
    if (['running', 'pending'].includes(state.steps[stepIndex.get(activeStage)].status)) {
      setStep(state, activeStage, 'failed', 'This step failed.', message, state.steps[stepIndex.get(activeStage)].artifact)
      markBlockedAfter(state, activeStage, message)
    }
    process.stderr.write(`Release failed: ${message}\nStatus page: ${state.statusPath}\n`)
    process.exitCode = 1
  } finally {
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
    rmSync(executionTempPath, { recursive: true, force: true })
  }
}

run()
