import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { requiredChecks, samStages, validateSamApproval } from '../release-policy.mjs'

const pilot = '0.2.2-ankdesh.1'
const checksum = 'example-candidate-checksum'
const profile = 'workflow-runner'
const manifest = {
  releaseId: '0.2.2-ankdesh.2',
  packages: [],
  samFlows: { commit: 'consumer-commit', profiles: { [profile]: { roots: {} } } },
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function evidence(t, changes = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-release-policy-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = join(directory, 'sam-flows')
  const verified = join(root, 'verified')
  mkdirSync(verified, { recursive: true })
  const files = {
    'package.json': {},
    'package-lock.json': { packages: {} },
    'harness.lock.json': { releaseId: manifest.releaseId, releaseManifestSha256: checksum },
  }
  const verifiedFiles = {}
  for (const [path, value] of Object.entries(files)) {
    const bytes = JSON.stringify(value)
    writeFileSync(join(verified, path), bytes)
    verifiedFiles[path] = digest(bytes)
  }
  const report = {
    status: 'passed', mode: 'full', releaseId: manifest.releaseId, releaseManifestSha256: checksum,
    commit: manifest.samFlows.commit, profiles: [profile], verifiedFiles,
    records: [...samStages, 'unit', 'scripted', 'web', 'sample', 'bedrock-command', 'bedrock'],
    ...changes,
  }
  writeFileSync(join(root, 'approval.json'), JSON.stringify(report))
  return directory
}

test('the first release requires both full checks', () => {
  assert.deepEqual(requiredChecks({ scope: 'joint', other: 'check' }), { spec2gds: 'full', 'sam-flows': 'full' })
  assert.throws(() => requiredChecks({ scope: 'joint', other: 'defer' }), /requires both/)
  assert.throws(() => requiredChecks({ scope: 'sam-flows', other: 'check' }), /completed joint pilot/)
})

test('a later release checks the other application unless it is unaffected', () => {
  assert.deepEqual(requiredChecks({ scope: 'sam-flows', other: 'check', pilot }), { spec2gds: 'short', 'sam-flows': 'full' })
  assert.throws(() => requiredChecks({ scope: 'sam-flows', other: 'unaffected', pilot }), /Record the reason/)
  assert.deepEqual(requiredChecks({ scope: 'sam-flows', other: 'unaffected', reason: 'sam-flows only', pilot }),
    { spec2gds: 'unaffected', 'sam-flows': 'full' })
})

test('full sam-flows approval requires the Bedrock result and the original candidate checksum', t => {
  const policy = { other: 'check' }
  assert.equal(validateSamApproval(evidence(t), manifest, checksum, 'full', policy).status, 'approved')
  assert.throws(() => validateSamApproval(evidence(t), manifest, 'other-candidate', 'full', policy))
  const withoutBedrock = evidence(t, { records: [...samStages, 'unit', 'scripted', 'web', 'sample', 'bedrock-command'] })
  assert.throws(() => validateSamApproval(withoutBedrock, manifest, checksum, 'full', policy), /Missing sam-flows verification: bedrock/)
})

test('deferral requires a completed shared install and a classified application-specific smoke failure', t => {
  const policy = { other: 'defer', reason: 'Known sam-flows issue' }
  const smoke = { mode: 'short', status: 'failed', records: samStages, failedStage: 'scripted', exitCode: 1 }
  assert.equal(validateSamApproval(evidence(t, smoke), manifest, checksum, 'short', policy).status, 'deferred')
  assert.throws(() => validateSamApproval(evidence(t, smoke), manifest, checksum, 'short', { other: 'check' }), /block publication/)
  assert.throws(() => validateSamApproval(evidence(t, { ...smoke, failedStage: 'install' }), manifest, checksum, 'short', policy), /block publication/)
  assert.throws(() => validateSamApproval(evidence(t, { ...smoke, exitCode: null }), manifest, checksum, 'short', policy), /block publication/)
})
