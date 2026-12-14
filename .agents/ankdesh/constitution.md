# ankdesh-dsh constitution

## Rules for both agents

- Start Codex and Antigravity at the fork root. Read this file and the applicable nested instructions before editing. Use short sentences and consistent terms. Follow ASD-STE100 where practical.
- Record the owner's decisions here through normal review. Give a fork exception its scope, rationale, and verification. Follow upstream rules in other cases.
- Put new behavior in Cordis plugins, bundles, and named dsh profiles. Record each necessary upstream edit in its own focused commit and link the owning Agent Note. Keep product configuration and deployment in the product repository.

## Feature worktrees

Use one branch and one Git worktree for each independent feature. Start the branch from `ankdesh-dsh`. Use a different base only when the feature needs changes from that branch.

Agents can work in parallel. Assign one editing agent to each worktree. That agent edits, tests, and commits in its assigned worktree. Coordinate updates to shared branches and merge one feature at a time. If tests run at the same time, give each worktree its own state directory and ports as needed.

Before handing over a worktree, make a local commit. In that worktree's `handoff.local.md` beside this file, record the branch, commit, check results, open issues, and next action. The incoming agent compares the record with `git status` and `HEAD` before editing. Resolve differences with the outgoing agent or the owner. Keep credentials out of the handoff. Record durable decisions here or in the owning Agent Note.

## Upstream updates

Use master as the upstream-only reference. Fetch upstream and select an exact release tag or commit. Start a sync branch from ankdesh-dsh and merge the selected commit. Review the existing fork edits, preserve the root instruction link, update the upstream commit in the framework package recipe, and run package release verification before merging. After acceptance, fast-forward master to the selected upstream commit. Keep task changes in separate pull requests.

The framework package recipe may record one full upstream commit SHA in its `upstreamCommit` field. The release workflow checks ancestry for that exact commit. The repository reference check still applies to all other fields and prose.

## Package releases

- Release DSH when an application needs a package change. Group related commits. Build one shared candidate from an exact local fork commit. Use a fresh version when the contents change.
- For Spec2GDS, require clean profile installs and the Assistant unit, browser, and editor-launch suites. Run the evaluation catalogue check for diagnostic evidence; it does not block approval. Keep the sam-flows full suite as its release gate.
- After candidate provenance passes, run Spec2GDS and sam-flows checks in parallel. An application failure does not stop the other application. A shared candidate failure blocks both. Record each result and blocker in the local status page.
- Reuse a passed step only when its saved input fingerprint and output marker match. Use `release:quick` to test dirty DSH changes in isolated snapshots without publishing or changing downstream pins.
- Call a run final release verification when it checks the exact candidate for release. Block approval for a shared or unexplained failure. Record why a confirmed application-specific failure defers its upgrade.
- Approve each application separately. Verify a clean install before shipping. Pin the release, manifest checksum, and lockfiles. Keep the previous working version and check saved data before rollback. Follow the [release runbook](release.md) and [local release flow](../../docs/package-release-flow.md).
