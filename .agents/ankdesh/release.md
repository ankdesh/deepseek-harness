# ankdesh-dsh releases

The [fork constitution](constitution.md#package-releases) defines release policy.
Use the [local release flow](../../docs/package-release-flow.md) to understand
the build, evidence files, status page, and downstream review checkouts.

## Configure local checkouts

For final release verification, use local Git checkouts for DSH, Spec2GDS, and sam-flows.
The runner checks exact Git commits and builds clean snapshots from those
commits; uncommitted changes are not included.

Copy [release.local.example.json](../../release.local.example.json) to the
ignored file `release.local.json` and set the checkout paths, package suffix,
and any local tool paths.
Command-line options override environment variables, which override values in
`release.local.json`.

## Run a release

Choose an unused `ankdesh.N` suffix and run final release verification for the
candidate.

```sh
pnpm run release:local -- --suffix ankdesh.22
```

The command prints a link to `status.html` before preflight starts.
Open the page in a browser and refresh it to see the shared candidate steps,
the parallel Spec2GDS and sam-flows lanes, each blocker, and artifact paths.
The page does not display or link to command output; the runner stores output
separately in the run folder.

Spec2GDS approval requires clean profile installs and the `assistant-units`,
`assistant-browser`, and `e2e-assistant` suites. The evaluation catalogue check
is diagnostic evidence and does not block approval. sam-flows keeps its full
suite. A failure in one application lane does not cancel the other lane.
Shared candidate or provenance failures block both applications.

For a later app-specific release, pass `--scope spec2gds` or `--scope sam-flows`
and a local `promotion.json` from a completed joint release with
`--pilot-receipt PATH`.
Keep `--other-check check` when the impact is shared or unclear.
Use `--other-check unaffected --other-reason TEXT` only when the change affects
one application.
Use `--other-check defer --other-reason TEXT` only when the selected check has
a confirmed application-specific test failure. Shared candidate, install, and
setup failures block release approval.

The `--out PATH` option selects a new run folder; it must not already exist.
Without this option, the runner creates a unique folder under
`TEMP_local_package_releases/`.

Use `--resume PATH` to continue a run after you fix a local setup problem.
Preflight runs again. The runner reuses a passed step only when its saved input
fingerprint and output marker match the current commits, policy, tool versions,
and candidate checksum.

Use `pnpm run release:quick -- --spec2gds PATH --suffix ankdesh.N` to test a
dirty DSH change. The command copies the change into a run snapshot, builds the
changed package projects and their TypeScript reference dependencies, then
falls back to the full build for shared build changes or missing outputs. It
installs the candidate into a clean Spec2GDS snapshot and runs the selected
Assistant suites. It does not publish packages or change pins.

## Review local artifacts

After all required steps pass, inspect `run-summary.json`, `release/`, and the
two archive bundles in the run folder.
The bundle contains the manifest, manifest checksum, promotion receipt,
package archive bundle, and consumer verification bundle.
Use `promotion.json` to review approval status, tested commit IDs, and evidence
checksums.

The coordinator does not run GitHub Actions, query GitHub releases, create a
GitHub draft, or upload release assets.
Any later distribution step must use the locally verified bundle and remain
separate from this release run.

## Review downstream updates

When an app has full approval, inspect its staged changes under
`review/spec2gds/` or `review/sam-flows/`.
The runner creates no commits in these review checkouts.
Review each diff and run the application's normal checks before you commit its
dependency pin, lockfiles, and local archives.

Keep the prior app pin and release bundle for rollback.
Check saved-data compatibility before you switch back to an earlier package.

## Host requirements

The release checks target Linux x64 with glibc and Node 24.22.3 or later in the
Node 24 line.
The checks also need pnpm, npm, Python, Playwright, browser system libraries,
and network access for dependency installation.
