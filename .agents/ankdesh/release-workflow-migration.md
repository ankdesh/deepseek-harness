# Local package release workflow

The [local release guide](../../docs/package-release-flow.md) explains the DSH
candidate, status page, evidence files, and downstream review snapshots.

## Final release verification

1. Select exact DSH, Spec2GDS, and sam-flows commits. Choose a new package
   suffix and run `pnpm run release:local`.
2. Open the printed `status.html` link. Refresh it to track shared candidate
   checks and the parallel Spec2GDS and sam-flows lanes.
3. Require Spec2GDS profile installs and the `assistant-units`,
   `assistant-browser`, and `e2e-assistant` suites to pass. Keep the evaluation
   catalogue result as diagnostic evidence. Require the full sam-flows gate.
4. Review the manifest checksum, promotion receipt, package archives, consumer
   evidence, and each downstream review snapshot. The runner does not commit or
   upload these files.
5. Keep the prior app pins and verified bundle for rollback. Check saved-data
   compatibility before switching to an older package set.

The local coordinator does not call GitHub Actions or GitHub release APIs. It
does not create a draft or upload release assets. Dependency installation can
use the local machine's network connection.

## Retire the remote release jobs

Keep the two ankdesh-specific package release workflows until one clean local
final release verification passes for both downstream applications. Then remove
those two workflows in a separate reviewed change. Leave unrelated DSH
workflows in place.

## Test a dirty DSH change

Use `pnpm run release:quick -- --spec2gds PATH --suffix ankdesh.N` to build a
local candidate from uncommitted DSH changes and test it in an isolated clean
Spec2GDS snapshot. The command stages no pins and does not publish packages.
