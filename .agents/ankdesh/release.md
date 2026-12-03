# ankdesh-dsh releases

The [fork constitution](constitution.md#package-releases) defines when to
release. The public fork runs the workflow and stores the tested package
archives and install records as GitHub release assets. Start with the
[package release tutorial](package-release-tutorial.md) for diagrams and
definitions. Use the [cutover checklist](release-workflow-migration.md)
for the first public release.

## Set up the public workflow

Use the [rehearsal](../../.github/workflows/ankdesh-package-release.yml) and
[publisher](../../.github/workflows/ankdesh-package-publish.yml) workflows on
`ankdesh-dsh`. GitHub must see the workflow files on the default branch
before it can accept a manual run. Set `ankdesh-dsh` as the fork's default
branch. Keep `master` as the upstream-only reference.

The `ankdesh` account starts the publisher on `ankdesh-dsh` after reviewing
the draft and checksum. Starting the workflow is the approval to publish.
The publisher uses the run's `GITHUB_TOKEN` with `contents: write`.
The rehearsal token has read access. Give `package-release-rehearsal` the
model credentials needed for hosted checks. If a consumer repository
is private, give the rehearsal `RELEASE_CONSUMER_READ_TOKEN` with read access.

Set `OPENAI_API_KEY` for Spec2GDS. Set `RELEASE_BEDROCK_ACCESS_KEY_ID` and
`RELEASE_BEDROCK_SECRET_ACCESS_KEY` for sam-flows. Set
`RELEASE_BEDROCK_SESSION_TOKEN` if the credentials require it. The Bedrock
defaults are `us-east-1` and the Claude Sonnet 4.6 US inference profile.
Set `RELEASE_BEDROCK_REGION` and `RELEASE_BEDROCK_MODEL` to use other values.

## Run a release

1. Choose an unused `ankdesh.N` suffix and pin exact clean commits for DSH,
   Spec2GDS, and sam-flows. For the first release, use `joint` and run both full
   suites locally. Use the commands from the rehearsal workflow. Keep the
   tested archives and verification directory. The hosted rehearsal also
   runs the checks, but its runner keeps no release bundle for later use.
2. Prepare the public files with the commands below. The first command checks
   the complete evidence, including live results, against the candidate and
   writes the promotion receipt and verified install files.
3. Check clean installs for both approved apps using those files. For
   Spec2GDS, run the adoption command with the staged receipt in a disposable
   checkout, then run the archive install and both clean profile installs.
   For sam-flows, run its archive install in a disposable checkout. Keep
   evidence and logs locally. Review the five proposed public assets before
   uploading them.
4. Create a draft in the public DSH repository with tag
   `harness-v<release-id>`. Set its target to the exact tested DSH commit and
   upload the five files listed below. Run **Publish tested ankdesh DSH
   packages** with the release ID, three tested commit IDs, and the checksum
   printed locally. The job checks the draft and publishes those files
   as soon as the checks pass. It then downloads and compares each public asset.
5. Rehearse rollback on a copy of saved data. Keep the prior install or record
   how to recreate it. Check whether the earlier release can read the data.
   After the first joint release and rollback rehearsal, set
   `JOINT_PILOT_RELEASE` to its ID.

```sh
node scripts/package-release/publish.mjs --from TEMP_release \
  --verification TEMP_verification --archive-only
tar -C TEMP_release -czf TEMP_release/package-archives.tgz packages
tar -C TEMP_release -czf TEMP_release/consumer-verification.tgz consumer-verification
python3 scripts/package-release/verify-draft-release.py --hash TEMP_release
```

The five public files are `release-manifest.json`, `release-manifest.sha256`,
`promotion.json`, `package-archives.tgz`, and `consumer-verification.tgz`.
Use the locally printed checksum as the approval input. A change to any
asset requires a new checksum and approval. Package byte changes require
a fresh candidate and tests.

After the pilot, select the requesting app in `release_scope`. Leave
`other_check` on `check` for shared changes or unclear impact. Select
`unaffected` with a reason when the change affects only the requesting app.
Select `defer` with a reason after confirming a short-check failure belongs
only to the other app. The requesting app's full checks and common checks
still apply.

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
