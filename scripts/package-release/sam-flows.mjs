/** Verify the sam-flows profiles against a candidate, or reinstall its published lock. */
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { archiveRegistry } from './registry.mjs'
import { candidateManifest } from './consumer-manifest.mjs'

const { values } = parseArgs({ options: {
  from: { type: 'string' }, product: { type: 'string' }, out: { type: 'string' },
  mode: { type: 'string' }, live: { type: 'boolean' }, browser: { type: 'string' }, existing: { type: 'boolean' }, apply: { type: 'boolean' },
} })
const { from, product, out, mode = 'full', browser } = values
const npmBin = process.env.DSH_RELEASE_NPM || 'npm'
assert(from && product && out && ['full', 'short', 'published'].includes(mode), 'Supply --from, --product, --out and --mode full|short|published.')
const output = resolve(out)
assert(!existsSync(output), 'Use a new verification output directory.')
const releaseDirectory = resolve(from)
const manifestBytes = readFileSync(join(releaseDirectory, 'release-manifest.json'))
const release = JSON.parse(manifestBytes)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const checksum = digest(manifestBytes)
assert.equal(checksum, readFileSync(join(releaseDirectory, 'release-manifest.sha256'), 'utf8').trim())
assert(release.samFlows && !release.measurementOnly)
assert(process.platform === 'linux' && process.arch === 'x64' && process.report.getReport().header.glibcVersionRuntime, 'Use Linux x86-64 with glibc.')
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number)
assert(nodeMajor === 24 && nodeMinor >= 9, 'Use Node 24.9 or later in the Node 24 line.')
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: product, encoding: 'utf8' }).trim()
assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: product, encoding: 'utf8' }).trim(), '')
const published = mode === 'published'
const promotion = published ? JSON.parse(readFileSync(join(releaseDirectory, 'promotion.json'))) : null
const publicArchives = promotion?.distribution === 'release-assets'
assert(!values.apply || published, 'Apply only an approved published release.')
if (!published && !values.existing) assert.equal(commit, release.samFlows.commit)
const publishedRegistry = 'https://npm.pkg.github.com'
const install = join(output, 'install')
mkdirSync(install, { recursive: true })
for (const file of execFileSync('git', ['ls-files', '-z'], { cwd: product, encoding: 'utf8' }).split('\0').filter(Boolean)) {
  const target = join(install, file)
  mkdirSync(dirname(target), { recursive: true })
  cpSync(join(product, file), target)
}
const read = file => JSON.parse(readFileSync(join(install, file)))
const write = (file, value) => writeFileSync(join(install, file), JSON.stringify(value, null, 2) + '\n')
const recipe = read('harness.product.json')
const profiles = Object.keys(recipe.profiles)
assert.deepEqual(profiles.sort(), Object.keys(release.samFlows.profiles).sort())
assert.deepEqual(profiles, ['workflow-author', 'workflow-runner', 'workflow-runner-ai'])
const dependencies = Object.assign({}, ...Object.values(release.samFlows.profiles).map(profile => profile.roots))
const packages = new Map(release.packages.map(pkg => [pkg.name, pkg]))
const record = { releaseId: release.releaseId, releaseManifestSha256: checksum, commit, profiles, mode, node: process.versions.node, platform: process.platform, arch: process.arch, records: [] }
const pin = { releaseId: release.releaseId, releaseManifestSha256: checksum }
let adoptionFiles
if (!published) {
  const app = read('package.json')
  const sdk = packages.get('@ankdesh/dsh-sdk-app').version
  write('package.json', { ...app, dependencies: { ...app.dependencies, ...dependencies },
    devDependencies: { ...app.devDependencies, '@ankdesh/dsh-sdk-app': sdk } })
  const versions = new Map(release.packages.map(pkg => [pkg.name, pkg.version]))
  for (const path of new Set(Object.values(recipe.profiles).flatMap(profile => profile.localBundles))) {
    write(join(path, 'package.json'), candidateManifest(read(join(path, 'package.json')), versions))
  }
  write('harness.lock.json', pin)
} else {
  const bundledEvidence = join(releaseDirectory, 'consumer-verification/sam-flows')
  const evidenceRoot = existsSync(bundledEvidence) ? bundledEvidence : join(releaseDirectory, 'sam-flows')
  const evidence = readFileSync(join(evidenceRoot, 'approval.json'))
  assert.equal(promotion.releaseId, release.releaseId)
  assert.equal(promotion.releaseManifestSha256, checksum)
  assert.equal(promotion.approvals?.['sam-flows']?.status, 'approved')
  assert.equal(promotion.approvals['sam-flows'].evidenceSha256, digest(evidence))
  const receipt = JSON.parse(evidence)
  assert.equal(receipt.releaseManifestSha256, checksum)
  assert.equal(receipt.commit, commit)
  assert.equal(receipt.mode, 'full')
  const verified = join(evidenceRoot, 'verified')
  assert.deepEqual(Object.keys(receipt.verifiedFiles ?? {}).sort(), [
    'harness.lock.json', 'package-lock.json', 'package.json',
    ...new Set(Object.values(recipe.profiles).flatMap(profile => profile.localBundles.map(path => join(path, 'package.json')))),
  ].sort())
  for (const [file, expected] of Object.entries(receipt.verifiedFiles)) {
    assert.equal(digest(readFileSync(join(verified, file))), expected)
    cpSync(join(verified, file), join(install, file))
  }
  adoptionFiles = Object.keys(receipt.verifiedFiles)
  assert.deepEqual(read('harness.lock.json'), pin)
}
if (!published || publicArchives) for (const pkg of release.packages) {
  assert.match(pkg.file, /^[a-z0-9][a-z0-9._-]*\.tgz$/, pkg.name)
  const archive = readFileSync(join(releaseDirectory, 'packages', pkg.file))
  assert.equal(digest(archive), pkg.sha256, pkg.name)
  assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), pkg.integrity, pkg.name)
}
const registry = published ? null : await archiveRegistry(release, join(releaseDirectory, 'packages'))
const env = { ...process.env, npm_config_cache: process.env.npm_config_cache ?? join(output, '.npm-cache'),
  ...(!published ? { NODE_AUTH_TOKEN: 'local-candidate-only' } : {}),
  DSH_TELEMETRY_DISABLED: '1', WORKFLOW_DSH_HOME: join(install, '.dsh'), WORKFLOW_STATE: join(install, '.runs'),
  WORKFLOW_WORKSPACE: join(install, '.workspace') }
const bedrockModel = env.WORKFLOW_MODEL_NAME
delete env.WORKFLOW_MODEL_PROVIDER
delete env.WORKFLOW_MODEL_NAME
const logs = join(output, 'logs')
mkdirSync(logs)
const execute = promisify(execFile)
const run = async (name, command, args) => {
  let result
  try {
    result = await execute(command, args, { cwd: install, env, encoding: 'utf8', timeout: 900_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 })
  } catch (error) {
    result = error
  }
  for (const [kind, message] of [['stdout', result.stdout], ['stderr', result.stderr]]) {
    writeFileSync(join(logs, name + '.' + kind + '.log'), (message ?? '').replace(/([?&](?:token|access_token|api_key|key|auth)=)[^&\s"'<>]+/gi, '$1[REDACTED]'))
  }
  if (result instanceof Error) {
    record.failedStage = name
    record.exitCode = typeof result.code === 'number' && !result.killed ? result.code : null
    throw new Error(`${name} failed. See ${logs}.`)
  }
  record.records.push(name)
  return result.stdout
}
const node = (name, args) => run(name, process.execPath, args)
try {
  if (!publicArchives) writeFileSync(join(install, '.npmrc'), `@ankdesh:registry=${registry?.url ?? publishedRegistry}\n`)
  if (!published) await run('resolve', npmBin, ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'])
  const lock = read('package-lock.json')
  const seen = new Set()
  for (const [location, value] of Object.entries(lock.packages)) {
    const name = location.split('node_modules/').at(-1)
    if (!name.startsWith('@ankdesh/')) continue
    const archive = packages.get(name)
    assert(archive && value.version === archive.version && value.integrity === archive.integrity && !value.link, name)
    if (!published) {
      assert(value.resolved?.startsWith(registry.url + '/'), name)
      delete value.resolved
    } else if (publicArchives) {
      assert(!value.resolved, name)
      const file = join('vendor/harness', archive.file)
      mkdirSync(join(install, 'vendor/harness'), { recursive: true })
      cpSync(join(releaseDirectory, 'packages', archive.file), join(install, file))
      value.resolved = 'file:' + file
      adoptionFiles.push(file)
    } else if (value.resolved) {
      assert.equal(new URL(value.resolved).origin, publishedRegistry, name)
    }
    seen.add(name)
  }
  assert(seen.has('@ankdesh/dsh-sdk-app'), 'Missing packaged SDK smoke dependency.')
  for (const name of Object.keys(dependencies).filter(name => name.startsWith('@ankdesh/'))) assert(seen.has(name), name)
  if (!published || publicArchives) write('package-lock.json', lock)
  await run('install', npmBin, ['ci', '--ignore-scripts', '--no-audit', '--no-fund'])
  await run('build', npmBin, ['run', 'build'])
  for (const profile of profiles) await node(profile + '-config', ['scripts/launch.mjs', profile, '--dump-config'])
  if (mode === 'full') {
    await run('unit', npmBin, ['test'])
    await node('scripted', ['scripts/smoke-dsh.mjs'])
    assert(browser && existsSync(browser), 'Supply --browser with the Playwright module path.')
    await node('web', [join(import.meta.dirname, 'web-smoke.mjs'), install, resolve(browser)])
    const fixture = 'applications/log-analysis/workflows/log-report'
    const report = JSON.parse(await node('sample', ['scripts/launch.mjs', 'workflow-runner', 'run', fixture + '/resolved.yaml', '--inputs', fixture + '/normal.inputs.json']))
    assert.equal(report.status, 'succeeded')
    assert(report.executions?.some(step => step.outputs?.reportPath || step.outputs?.file || /Failed requests/i.test(step.outputs?.text ?? '')), 'Missing log report output.')
    if (values.live) {
      assert(env.AWS_REGION && bedrockModel, 'Configure the Bedrock region and model.')
      env.WORKFLOW_MODEL_PROVIDER = 'amazon-bedrock'
      env.WORKFLOW_MODEL_NAME = bedrockModel
      const bedrockPatch = join(output, 'bedrock.patch.yml')
      writeFileSync(bedrockPatch, '- id: llm-pi-ai\n  config:\n    providers:\n      amazon-bedrock: {}\n')
      const model = JSON.parse(await node('bedrock-command', ['scripts/launch.mjs', 'workflow-runner-ai', '--patch', bedrockPatch, 'run', fixture + '/model-smoke.resolved.yaml']))
      assert.equal(model.status, 'succeeded')
      assert(model.executions?.some(step => typeof step.outputs?.text === 'string' && step.outputs.text.trim()), 'Missing Bedrock response text.')
      record.records.push('bedrock')
    }
  }
  if (mode === 'short') await node('scripted', ['scripts/smoke-dsh.mjs'])
  if (!published) {
    record.verifiedFiles = {}
    for (const path of ['package.json', 'package-lock.json', 'harness.lock.json',
      ...new Set(Object.values(recipe.profiles).flatMap(profile => profile.localBundles.map(path => join(path, 'package.json'))))]) {
      const target = join(output, 'verified', path)
      mkdirSync(dirname(target), { recursive: true })
      cpSync(join(install, path), target)
      record.verifiedFiles[path] = digest(readFileSync(target))
    }
  }
  if (values.apply) {
    assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: product, encoding: 'utf8' }).trim(), commit)
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: product, encoding: 'utf8' }).trim(), '')
    for (const file of new Set(adoptionFiles)) {
      mkdirSync(dirname(join(product, file)), { recursive: true })
      cpSync(join(install, file), join(product, file))
    }
  }
  record.status = 'passed'
} finally {
  writeFileSync(join(output, 'approval.json'), JSON.stringify({ ...record, status: record.status ?? 'failed' }, null, 2) + '\n')
  await registry?.close()
}
