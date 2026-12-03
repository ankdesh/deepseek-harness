# Move the package release workflow to the DSH fork

The [release runbook](release.md) describes the replacement workflow on
`ankdesh-dsh`. Use this checklist for the first cutover to public release
assets. The first public release also verifies that both apps can install
from the new download.

## Keep the current packages

Leave all published package versions in GitHub Packages. A lockfile can refer
to a version that an app no longer uses in production. That version may still
be needed to reinstall an older app or roll back. Keep the old release
manifests, approval records, and any original archives as well. Keep the
Spec2GDS copies of the archives that its supported releases use.

Treat deletion as a separate task. Before retiring any version, check
production pins, supported branches, rollback targets, and retention needs.
Leave the version in place if you cannot confirm who uses it.

## Set up the replacement

1. Enable the [public workflow](release.md#set-up-the-public-workflow) on
   the fork.
2. Use public GitHub release assets for credential-free downloads. Keep
   older registry access for installs that still use it.
3. Review the package contents before public publication. Publish the manifest,
   checksums, a public approval summary, and any lockfiles needed for public
   installation. Keep credentials, private application data, and raw logs out
   of those files. The public record must contain enough information to identify
   and verify the tested release.
4. Keep the combined archive on the public DSH release.
   Download it without credentials and verify every individual archive against
   the manifest. This gives both applications a durable source for the exact
   files that passed testing.
5. Check whether a completed joint pilot has durable approval and rollback
   evidence. If that evidence is unavailable, run a joint pilot in the
   replacement workflow.

## Rehearse and cut over

1. Pin the exact DSH, Spec2GDS, and sam-flows commits. Select an unused package
   suffix. Run the joint rehearsal and keep the local tested archives and verification.
2. Run full acceptance in both apps for the cutover. Spec2GDS must pass both
   profile checks and its full regression checks. sam-flows must pass its
   full profile and workflow checks, including a live Bedrock result.
3. Review the results. Stage the reviewed assets in a GitHub draft. Start the
   publisher with the reviewed checksum so it can publish the same files. Retrieve the release from its
   public release page and verify its manifest and archive checksums.
4. Verify clean installs for both apps. Rehearse a rollback using a copy of
   saved data. Record the exact versions and where to find the evidence.
5. After these checks pass, stop using the old workflow. If access to the old
   repository becomes available, retain it as a historical archive. Confirm
   that the replacement works on its own before removing obsolete workflow
   credentials. Preserve package access for both apps.

The release maintainer needs to review the draft before starting the publisher. Preserve older
private package versions for rollback until their consumers can reinstall from
a supported release. A new public release does not require a visibility change
for any existing package.
