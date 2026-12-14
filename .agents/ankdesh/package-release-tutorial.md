# Your first ankdesh-dsh package release

Follow one set of DSH packages from the source code to a clean Spec2GDS install.
You can read this guide without running commands or having access to the private
release repository.

## 1. Start with one package

DSH is the framework that runs the Spec2GDS AI Assistant. A **package** is a
named unit of code that an application can install. A **version** identifies one
edition of that package. A **dependency** is another package that it needs.

The build puts each npm package into its own **archive**, a file that contains
the files for that package. A `.tgz` is an archive compressed with gzip.
**npm** is the tool that reads and installs these packages.

```mermaid
flowchart LR
    A["DSH source code"] --> B["Build and pack"]
    B --> C["One .tgz per package"]
    C --> D["npm installs the packages an app needs"]
```

## 2. Test one set of archives

A **commit** identifies an exact snapshot of the source code. Final release
verification builds from clean DSH, Spec2GDS, and sam-flows commits and records
all three IDs. The result is a **candidate**, a set of packages waiting for checks.

The **release manifest** is the list of packages in the candidate. It records each
package name, version, archive filename, and checksum. A **checksum** is a
fingerprint calculated from a file's contents. A matching checksum verifies
that the downloaded file has the expected bytes.

```mermaid
flowchart TD
    A["Exact DSH commit"] --> B["Candidate archives and manifest"]
    B --> C["Spec2GDS Assistant gate"]
    B --> D["sam-flows full gate"]
    C --> E{"Required checks pass?"}
    D --> E
    E -->|Yes| F["Create the local release bundle"]
    E -->|No| G["Review both application results"]
```

After the shared candidate passes provenance and integrity checks, the runner
executes Spec2GDS and sam-flows in parallel. A failure in one application does
not cancel the other. A shared candidate failure blocks both applications.

Spec2GDS requires clean profile installs and the `assistant-units`,
`assistant-browser`, and `e2e-assistant` suites. The last suite checks Assistant
launch from both editors. The evaluation catalogue check records diagnostic
evidence and does not block approval. sam-flows keeps its full deterministic
gate. [Release runbook](release.md#run-a-release)

## 3. Find the local release files

The local run folder contains the package archives, manifest, checksum,
promotion receipt, and consumer verification evidence. The runner does not
create a GitHub draft or publish package files.

```mermaid
flowchart TD
    A["Tested package archives"] --> B["Local release folder"]
    B --> C["package-archives.tgz"]
    B --> D["Manifest, checksums, and approval record"]
    C --> E["Unpack to recover the original individual archives"]
```

The outer archive collects the individual package files. Unpacking it gives you
the same files that final release verification tested. The **promotion receipt**
ties those files to the verification results and records each app's approval
status. Keep the run folder as the local source for later review and rollback.
[Release runbook](release.md#review-local-artifacts)

## 4. Review downstream app updates

To **adopt** a release means to update an app to use the approved package set.
The local runner stages Spec2GDS and sam-flows changes in review snapshots under
the run folder. It does not commit those changes to either application's
checkout. The **release pin** selects an exact DSH release. An npm **lockfile**
records the exact package versions and integrity values npm uses for an install.

```mermaid
flowchart LR
    A["Read package-archives.tgz"] --> B["Unpack and verify"]
    B --> C["Review staged archives, manifest, pin, and lockfiles"]
    C --> D["Clean Web install"]
    C --> E["Clean headless install"]
    D --> F["Ship Spec2GDS"]
    E --> F
```

A **profile** is a named configuration. The Web profile includes the browser
interface. The headless profile runs without it. Each profile installs what its
lockfile specifies. A **clean install** starts in a fresh directory and checks
that the pinned files are sufficient. sam-flows can use the same approved
archive set after its full gate passes.
[Adoption steps](release.md#review-downstream-updates)

## 5. Follow a small fix

If a fix changes only Spec2GDS, keep its approved DSH release pin. If it changes
DSH package contents, use `pnpm run release:quick -- --spec2gds PATH --suffix ankdesh.N`
to test the dirty change in an isolated Spec2GDS snapshot. Run final release
verification before you change any downstream pin.

A new candidate gives the selected packages a fresh suffix. Even a small DSH
fix can add many archive files to an app repository after adoption. The outer
archive bundles those files for local transfer; the app lockfiles retain exact
package versions and integrity values.

A **rollback** switches back to a previous working release. Keep its package pin
and lockfiles. Before switching back, check that the earlier version can read
the saved application data. [Package release policy](constitution.md#package-releases)
