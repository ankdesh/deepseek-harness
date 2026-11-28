/** Validate the choice of checks and the evidence from the shared candidate. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const samStages = ['install', 'build', 'workflow-author-config', 'workflow-runner-config', 'workflow-runner-ai-config']
const samFull = [...samStages, 'unit', 'scripted', 'web', 'sample', 'bedrock-command', 'bedrock']
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

export function requiredChecks(policy) {
  const { scope, other, reason, pilot } = policy
  assert(['joint', 'spec2gds', 'sam-flows'].includes(scope), 'Invalid release scope.')
  assert(['check', 'unaffected', 'defer'].includes(other), 'Invalid check choice for the other application.')
  if (scope === 'joint') {
    assert(other === 'check', 'A joint release requires both applications.')
    return { spec2gds: 'full', 'sam-flows': 'full' }
  }
  assert(/^\d+\.\d+\.\d+-ankdesh\.\d+$/.test(pilot), 'A completed joint pilot is required.')
  if (other !== 'check') assert(typeof reason === 'string' && reason.trim(), 'Record the reason for the other application.')
  return {
    spec2gds: scope === 'spec2gds' ? 'full' : other === 'unaffected' ? 'unaffected' : 'short',
    'sam-flows': scope === 'sam-flows' ? 'full' : other === 'unaffected' ? 'unaffected' : 'short',
  }
}

export function validateSamApproval(directory, manifest, checksum, mode, policy) {
  const root = join(directory, 'sam-flows')
  const bytes = readFileSync(join(root, 'approval.json'))
  const result = JSON.parse(bytes)
  assert.equal(result.commit, manifest.samFlows.commit)
  assert.equal(result.releaseId, manifest.releaseId)
  assert.equal(result.releaseManifestSha256, checksum)
  assert.equal(result.mode, mode)
  assert.deepEqual([...result.profiles].sort(), Object.keys(manifest.samFlows.profiles).sort())
  const required = mode === 'full' ? samFull : samStages
  for (const name of required) assert(result.records.includes(name), `Missing sam-flows verification: ${name}`)
  if (result.status !== 'passed') {
    assert(mode === 'short' && policy.other === 'defer' && result.failedStage === 'scripted' && result.exitCode === 1,
      'sam-flows verification failed. Shared and unknown failures block publication.')
    return { ...result, status: 'deferred', reason: policy.reason, evidenceSha256: digest(bytes) }
  }
  assert(!(mode === 'short' && policy.other === 'defer'), 'Deferral requires a recorded application-specific failure.')
  assert(result.records.includes('scripted'), 'Missing scripted sam-flows verification.')
  const paths = Object.keys(result.verifiedFiles ?? {})
  for (const file of ['package.json', 'package-lock.json', 'harness.lock.json']) assert(paths.includes(file), `Missing verified sam-flows file: ${file}`)
  const versions = new Map(manifest.packages.map(pkg => [pkg.name, pkg]))
  for (const [file, checksum] of Object.entries(result.verifiedFiles)) {
    assert(/^(?:package(?:-lock)?\.json|harness\.lock\.json|profiles\/[\w-]+\/package\.json)$/.test(file), 'Invalid sam-flows artifact path.')
    const content = readFileSync(join(root, 'verified', file))
    assert.equal(digest(content), checksum, file)
    if (file === 'harness.lock.json') assert.deepEqual(JSON.parse(content), { releaseId: manifest.releaseId, releaseManifestSha256: result.releaseManifestSha256 })
    if (file === 'package-lock.json') {
      const lock = JSON.parse(content)
      for (const [location, value] of Object.entries(lock.packages)) {
        const name = location.split('node_modules/').at(-1)
        if (!name.startsWith('@ankdesh/')) continue
        const archive = versions.get(name)
        assert(archive && value.version === archive.version && value.integrity === archive.integrity && !value.link && !value.resolved, name)
      }
      for (const profile of Object.values(manifest.samFlows.profiles)) {
        for (const [name, version] of Object.entries(profile.roots)) {
          if (name.startsWith('@ankdesh/')) {
            const entry = lock.packages['node_modules/' + name]
            assert(entry?.version === version && entry.integrity === versions.get(name)?.integrity, name)
          }
        }
      }
    }
  }
  return { ...result, status: mode === 'full' ? 'approved' : 'checked', evidenceSha256: digest(bytes) }
}
