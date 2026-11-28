/** Stage the spec2gds archive layout for a candidate without changing its approved release. */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function stageSpecCandidate(product, releaseDirectory, release, lock, checksum) {
  const { localizeHarnessLock, verifyHarnessArchives } = await import(pathToFileURL(join(product, 'scripts/harness-archives.mjs')))
  const archives = join(releaseDirectory, 'packages')
  verifyHarnessArchives(release, archives)
  const vendor = join(product, 'vendor/harness')
  mkdirSync(vendor, { recursive: true })
  for (const pkg of release.packages) cpSync(join(archives, pkg.file), join(vendor, pkg.file))
  const releases = join(product, 'releases')
  mkdirSync(releases, { recursive: true })
  cpSync(join(releaseDirectory, 'release-manifest.json'), join(releases, 'harness-release-manifest.json'))
  const pinFile = join(product, 'harness.lock.json')
  const pin = JSON.parse(readFileSync(pinFile))
  Object.assign(pin, { releaseId: release.releaseId, commit: release.sourceCommit, releaseManifestSha256: checksum, status: 'candidate' })
  writeFileSync(pinFile, JSON.stringify(pin, null, 2) + '\n')
  writeFileSync(join(product, 'package-lock.json'), JSON.stringify(localizeHarnessLock(lock, release), null, 2) + '\n')
}
