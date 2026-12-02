# ankdesh-dsh releases

The [fork constitution](constitution.md#package-releases) defines when to
release. The public fork runs the workflow and stores the tested package
archives and install records as GitHub release assets. Start with the
[package release tutorial](package-release-tutorial.md) for diagrams and
definitions. Use the [cutover checklist](release-workflow-migration.md)
for the first public release.

## Set up the public workflow

Use [Publish ankdesh DSH packages](../../.github/workflows/ankdesh-package-release.yml)
on `ankdesh-dsh`. GitHub must see the workflow on the fork's default branch
before it can accept a manual run. Set `ankdesh-dsh` as the fork's default
branch. Keep `master` as the upstream-only reference.

Configure the `package-release` environment to allow `ankdesh-dsh` and require
release approval. Add `RELEASE_PUBLISH_TOKEN` to that environment with write
access to the fork's release contents. The verification job keeps its default
token read-only. The publish token is available only to the final publication
step. Give `package-release-rehearsal` the model credentials it needs for a
rehearsal. For private consumer checkouts, configure `RELEASE_CONSUMER_READ_TOKEN`
with read access. If you approve the release yourself, keep self-approval
available for the protected environment.

Set `OPENAI_API_KEY` for Spec2GDS. Set `RELEASE_BEDROCK_ACCESS_KEY_ID` and
`RELEASE_BEDROCK_SECRET_ACCESS_KEY` for sam-flows. Set
`RELEASE_BEDROCK_SESSION_TOKEN` if the credentials require it. The Bedrock
defaults are `us-east-1` and the Claude Sonnet 4.6 US inference profile.
Set `RELEASE_BEDROCK_REGION` and `RELEASE_BEDROCK_MODEL` to use other values.

## Run a release

1. Choose an unused `ankdesh.N` suffix. Supply the full commit IDs for the
   fork (`source_ref`), Spec2GDS (`consumer_ref`), and sam-flows
   (`sam_flows_ref`). Use clean commits.
2. Select `joint` and leave `publish` off for the first rehearsal. Both apps
   must pass full acceptance against the same archives. sam-flows requires a
   live Bedrock result. A `sync/*` branch can run verification with
   publication disabled.
3. Review the rehearsal. Run with `publish` enabled from the exact fork
   commit and approve the protected run. It reruns the checks and verifies
   clean installs from the approved archives before publishing those files.
   The workflow then downloads the public assets without credentials and
   compares them with its own files. If the bytes conflict with a published
   release, use a fresh suffix and verify again.
4. Rehearse switching back with a copy of representative saved data. Keep
   the prior install or record how to recreate it. Check that the older
   release can read the data. Record which data to restore if it cannot.
   After a completed first joint release, set `JOINT_PILOT_RELEASE` to its ID.
5. After the pilot, select the requesting app in `release_scope`. Leave
   `other_check` on `check` for a shared change or when impact is unclear.
   Select `unaffected` with a reason for a change that affects only the
   requesting app. Select `defer` with a reason after reviewing a short-check
   failure and confirming it belongs only to the other app. The requesting
   app's full checks and the common checks must pass.

## Adopt a published release

Download the manifest, checksum, promotion receipt, `package-archives.tgz`,
and `consumer-verification.tgz` from the public DSH release. Check that the
receipt lists your app as approved. Use the same approved application commit.

- **Spec2GDS.** Extract the archives and put the individual `.tgz` files beside
  the manifest. Extract `consumer-verification.tgz`. Run
  `node ai-assistant/scripts/adopt-harness-release.mjs RELEASE CONSUMER_VERIFICATION`
  in the app checkout. Check the archive install and clean installs for
  `spec2gds-web` and `spec2gds-headless` before shipping.
- **sam-flows.** Extract the archives into `RELEASE/packages/`. Extract
  `consumer-verification.tgz` and put its `sam-flows` folder beside the
  manifest and promotion receipt. Run
  `node scripts/package-release/sam-flows.mjs --from RELEASE --product SAM_CHECKOUT --out NEW_OUTPUT --mode published --apply`
  from the fork. It checks the archives and verified lock, tests a clean
  install, and updates the app with the pin, lockfiles, and required archives.

Commit the app's new pin, npm lockfiles, package manifests, and local archives.
Keep access to earlier private registry versions for any installs that still
use them.

## Approve a release later

Use the original release assets. Extract the archives into
`RELEASE/packages/` and run the workflow's full commands for the new clean
consumer commit. For sam-flows, pass `--existing` to its full verifier.

In the verification output, record `release-policy.json` with the requesting
app as `scope`, `other` set to `unaffected`, `reason` set to
`Existing release adoption`, the completed pilot ID as `pilot`, `existing`
set to true, and the new app commit as `consumerCommit`. Run
`node scripts/package-release/publish.mjs --from RELEASE --verification VERIFICATION --archive-only --approve-existing --receipt-out NEW_RECEIPT`.
Keep the original record and use the new receipt and verification files for
adoption. For an older registry release, omit `--archive-only`.
