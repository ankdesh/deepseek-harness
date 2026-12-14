# DSH Package Release Flow

English | [中文](package-release-flow.zh.md)

## Summary

This tutorial shows how to build and verify a shared DSH package release for Spec2GDS and sam-flows on a local Linux machine.

The local runner uses exact Git commits, creates a release bundle, and stages approved downstream dependency changes in separate review checkouts.

The runner does not use GitHub Actions or GitHub release APIs; dependency installation can still use network access from the local machine.

## Table of Contents

- [Before you start](#before-you-start)
- [Run the local flow](#run-the-local-flow)
- [Read the status page](#read-the-status-page)
- [Understand the release files](#understand-the-release-files)
- [Review downstream changes](#review-downstream-changes)
- [Configuration and limits](#configuration-and-limits)
- [Further exploration](#further-exploration)

## Before you start

The release checks require Linux x64 with glibc and Node 24.22.3 or later in the Node 24 line.

The checks also use pnpm, npm, Python, Playwright, browser system libraries, and network access for dependencies; configure tool paths when local names differ.

Provide local DSH, Spec2GDS, and sam-flows Git checkouts with the commits that you want to test.

The runner reads the selected commit from each checkout and creates clean local snapshots; uncommitted checkout edits are not part of the release.

## Run the local flow

Copy [release.local.example.json](../release.local.example.json) to the ignored file `release.local.json` and set the three checkout paths and an unused package suffix.

Alternatively, pass the checkout paths and suffix as command-line options; command-line values override environment values, which override local config values.

Run `pnpm run release:local -- --suffix ankdesh.22` from the DSH checkout, or pass `--release-id 0.2.3-ankdesh.22` when you know the full release ID.

The runner selects the DSH base version from the chosen source commit and checks that the release ID matches that version and suffix.

For a joint release, use the default `joint` scope. Spec2GDS runs its Assistant-focused gate. sam-flows runs its full deterministic gate.

For a later app-specific release, pass a local promotion receipt with `--pilot-receipt PATH`; the runner checks that the receipt records a completed joint release with both apps approved.

The local flow follows this sequence:

```mermaid
flowchart TD
  A[Select exact local commits] --> B[Check host, tools, and release policy]
  B --> C[Create clean local snapshots]
  C --> D[Install DSH dependencies and build]
  D --> E[Run focused DSH checks]
  E --> F[Pack shared candidate archives]
  F --> G[Verify Spec2GDS profiles and Assistant suites]
  F --> H[Verify sam-flows profiles and full suite]
  G --> I[Create archive-only promotion receipt]
  H --> I
  I --> J[Create and verify local release bundle]
  J --> K[Stage approved app updates in review checkouts]
```

The same candidate manifest ties the archive bytes to the DSH commit and the two consumer commits.

After the shared candidate passes provenance and integrity checks, the runner executes the Spec2GDS and sam-flows lanes in parallel.

A failure in one application lane does not cancel the other lane; a shared candidate or provenance failure blocks both lanes.

An application failure can be deferred only when its selected test suite completed and reported a test failure. Setup, tool, install, and provenance failures block release approval.

The Spec2GDS gate runs `assistant-units`, `assistant-browser`, and `e2e-assistant`; the last suite checks Assistant launch from both editors.

The evaluation-catalogue check records metadata and fixture validation as diagnostic evidence; it does not block release approval.

## Read the status page

At run start, the command prints a `file://` link to `status.html` in the run folder.

Open that file in a browser and refresh it to see each step as pending, running, passed, failed, blocked, skipped, or interrupted.

The page groups shared steps, Spec2GDS steps, sam-flows steps, and final bundle steps; the two application groups run in parallel.

The page shows the current stage, a short error or blocker, artifact paths, and the last update time; it does not show or link to execution output.

Each status update writes a complete temporary file and then replaces `status.html`, so a refresh does not show a partial page.

The runner stores execution output in separate files under the run folder's `logs/` directory.

## Understand the release files

The release directory contains the manifest, its checksum, the promotion receipt, package archives, and consumer verification evidence.

| File | Meaning in this release flow |
| --- | --- |
| `release-manifest.json` | Lists each DSH package archive, version, SHA-256, integrity value, Spec2GDS profile roots, sam-flows profile roots, platform, and the three tested commit IDs. |
| `release-manifest.sha256` | SHA-256 of the exact manifest bytes; the promotion receipt and adoption checks use the same value. |
| `promotion.json` | Records the release ID, source commit, manifest checksum, check scope, app approvals, verified lock checksums, test report checksums, and evidence summaries. |
| `package-archives.tgz` | Contains the `.tgz` package files whose hashes and integrity values appear in the manifest. |
| `consumer-verification.tgz` | Contains the verification record, Assistant summary and verified Spec2GDS development/profile locks, plus sam-flows approval record and locks for apps that passed. |

The release files carry package bytes and structured evidence; they do not replace the full test output stored separately under `logs/` and the verification folders.

For example, Spec2GDS evidence records clean profile installs and an `application-assistant` summary for `assistant-units`, `assistant-browser`, and `e2e-assistant` against the Spec2GDS commit in the manifest.

The Spec2GDS development lock files and Assistant summary are included with their checksums in `promotion.json` and the consumer verification bundle.

The catalogue result has `required: false`; it remains visible in the evidence record but does not change the approval result.

For sam-flows, `approval.json` records the tested commit, release manifest checksum, profiles, completed install/build/config/test stages, and checksums for the verified application lock files.

The promotion receipt records whether each app is approved, checked, deferred, or unaffected; an app receives review changes only when its approval is full.

The bundle checksum covers the exact five release files; `verify-draft-release.py` checks this checksum and confirms that the archive contents match the manifest and evidence.

## Review downstream changes

The runner stages Spec2GDS updates under `review/spec2gds` and sam-flows updates under `review/sam-flows` inside the run folder.

These review checkouts contain the app's package manifest and lockfile updates plus the verified local DSH archives where that app's adopter uses them.

The runner does not commit these changes; inspect the Git diff in each review checkout before copying or committing the app updates.

The root `run-summary.json` records the tested commits, bundle checksum, and review checkout paths.

## Configuration and limits

The runner accepts checkout paths, exact commits, release ID or suffix, check scope, output folder, pilot receipt, and tool paths from CLI options, environment variables, or `release.local.json`.

CLI options take priority over environment variables; environment variables take priority over local config values.

The `--out` path must not exist; without it, each run uses a new timestamped folder under `TEMP_local_package_releases/`.

Use `pnpm run release:local -- --resume PATH` to continue an existing run. Preflight runs again. The runner reuses a passed step only when its saved fingerprint and output marker match the selected commits, policy, tool versions, and candidate checksum.

Use `pnpm run release:quick -- --spec2gds PATH --suffix ankdesh.N` for a local DSH change that is not committed yet.

The quick command copies the DSH diff and non-ignored untracked files into an isolated run snapshot, builds changed package projects with their TypeScript reference dependencies, and uses the full build when a shared build file changed or selected outputs are missing.

The quick candidate records the DSH commit and a SHA-256 fingerprint of the dirty source diff; the command installs it in a clean Spec2GDS snapshot and runs the selected Assistant suites.

The quick command does not create a release approval, change pins, or publish packages.

The local flow creates the archive-only promotion receipt and verified bundle; it does not upload a release or create a GitHub draft.

The release checks target Linux x64 with glibc and Node 24.22.3 or later; dependency setup may require network access and installed browser system libraries.

## Further exploration

- [Local release runner](../scripts/package-release/local-release.mjs)
- [Quick local candidate runner](../scripts/package-release/quick-release.mjs)
- [Archive packer](../scripts/package-release/pack.mjs)
- [Spec2GDS acceptance runner](../scripts/package-release/acceptance.mjs)
- [sam-flows verification runner](../scripts/package-release/sam-flows.mjs)
- [Local promotion and evidence writer](../scripts/package-release/publish.mjs)
- [Release runbook](../.agents/ankdesh/release.md)
- [Package release constitution](../.agents/ankdesh/constitution.md#package-releases)
