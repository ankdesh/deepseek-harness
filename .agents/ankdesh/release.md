# ankdesh-dsh releases

The [fork constitution](constitution.md#package-releases) defines when to release. The public fork stores the package recipe and release scripts. The private release repository runs the workflow and stores the original archives and approvals.

Start with the [package release tutorial](package-release-tutorial.md) for diagrams and definitions.

## Set up the private workflow

Install [the workflow template](private-release-workflow.yml) as `.github/workflows/package-release.yml` on the private release repository's main branch. Set required reviewers on the `package-release` environment. Give the workflow permission to publish the scoped packages. For private consumer repositories, configure `RELEASE_CONSUMER_READ_TOKEN` with read access. Keep untrusted pull requests outside jobs that use package or model credentials.

Set `OPENAI_API_KEY` for spec2gds. Set `RELEASE_BEDROCK_ACCESS_KEY_ID` and `RELEASE_BEDROCK_SECRET_ACCESS_KEY` for sam-flows. Set `RELEASE_BEDROCK_SESSION_TOKEN` if the credentials require it. The defaults are `us-east-1` and the Claude Sonnet 4.6 US inference profile. Set `RELEASE_BEDROCK_REGION` and `RELEASE_BEDROCK_MODEL` to select the test account's profile.

## Run a release

1. Choose the next unused `ankdesh.N` suffix. Supply full commit IDs for the fork (`source_ref`), spec2gds (`consumer_ref`), and sam-flows (`sam_flows_ref`). Use clean commits. The first V4 candidate needs spec2gds profile declarations that use the new package names and settings interfaces.
2. Select `joint` and leave `publish` off for the first rehearsal. A sync branch can run verification with publication off. After the fork changes merge, select the exact release commit and enable publication. Both apps must pass against the same archives. sam-flows requires one live Bedrock result.
3. Review the results before approving the publish job. If npm publication stops partway, retry the publish job in the same run. If a version conflicts with the recorded bytes, use a fresh suffix and verify again.
4. Check that the locked reinstall job passes for both apps. Keep their prior working installs or record how to recreate them. Rehearse switching back with a copy of representative saved data. Check that the old release can read it. Record which data to restore if it cannot. Set the private repository variable `JOINT_PILOT_RELEASE` to the completed joint release ID after the reinstall and rollback checks pass.
5. After the pilot, select the requesting app in `release_scope`. Leave `other_check` on `check` for a shared change or when impact is unclear. Select `unaffected` with a reason for a change that affects only the requesting app. Select `defer` with a reason after reviewing a short-check failure and confirming it belongs only to the other app. The common checks and the requesting app's full checks must pass. The other app keeps its previous pin until it earns approval.

## Adopt a published release

Use the release manifest and promotion receipt from the private GitHub release. Check that the receipt lists the application as approved. Use the same approved application commit.

- **sam-flows** uses GitHub Packages. Extract `consumer-verification.tgz`. Put its `sam-flows` folder beside `release-manifest.json`, `release-manifest.sha256`, and `promotion.json`. Configure npm read access for the `@ankdesh` scope. Run the fork's `node scripts/package-release/sam-flows.mjs --from RELEASE --product SAM_CHECKOUT --out NEW_OUTPUT --mode published --apply`. The command verifies the locks, runs a clean registry install, and copies the approved pin and manifests into the application checkout after the checks pass. Commit those files and the npm lockfile.
- **spec2gds** uses verified local archives. Extract `package-archives.tgz` and put the `.tgz` files beside the release manifest. Extract `consumer-verification.tgz`. Run `node ai-assistant/scripts/adopt-harness-release.mjs RELEASE CONSUMER_VERIFICATION` in the application checkout. Run the archive install and clean installs for `spec2gds-web` and `spec2gds-headless` before shipping.

## Approve a release later

Download the published release assets and extract `package-archives.tgz` so the original files are in `RELEASE/packages/`. Verify the new clean consumer commit against these files. Use the same full checks as the corresponding workflow job. For sam-flows, pass `--existing` to its full verifier. For spec2gds, use the development, profile, and full acceptance commands from the workflow, with the new checkout.

Place the verification results in the same layout as the workflow. In that directory, record `release-policy.json` with `scope` set to the application, `other` set to `unaffected`, a `reason` of `Existing release adoption`, `pilot` set to the completed pilot release ID, `existing` set to true, and `consumerCommit` set to the new exact application commit. Run `node scripts/package-release/publish.mjs --from RELEASE --verification VERIFICATION --approve-existing --receipt-out NEW_RECEIPT`. This checks registry integrity and creates a separate approval receipt. Use the new receipt and its consumer verification files for adoption. Preserve the original release and its receipt.
