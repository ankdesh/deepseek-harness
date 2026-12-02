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

A **commit** identifies an exact snapshot of the source code. The release
workflow builds from a clean DSH commit and records the exact application commits
it tests. The result is a **candidate**, a set of packages waiting for approval.

The **release manifest** is the list of packages in the candidate. It records each
package name, version, archive filename, and checksum. A **checksum** is a
fingerprint calculated from a file's contents. A matching checksum verifies
that the downloaded file has the expected bytes.

```mermaid
flowchart TD
    A["Exact DSH commit"] --> B["Candidate archives and manifest"]
    B --> C["Spec2GDS tests the candidate"]
    B --> D["sam-flows tests the candidate"]
    C --> E{"Required checks pass?"}
    D --> E
    E -->|Yes| F["Publish the tested archives"]
    E -->|No| G["Investigate and review the failure"]
```

The first joint release requires full checks in both apps. After that, a release
requested by Spec2GDS requires full Spec2GDS checks. If the change affects shared
code or its impact is unclear, sam-flows runs a short check. A shared or
unexplained failure blocks publication. The runbook explains when a confirmed
app-specific failure can defer that app's adoption. [Release runbook](release.md#run-a-release)

## 3. Find the files after publication

A **registry** is a service that stores packages by name and version. GitHub
Packages is the registry for these DSH packages. The **private GitHub release**
is a separate release record with downloadable files and approval evidence.

```mermaid
flowchart TD
    A["Same tested package archives"] --> B["GitHub Packages"]
    A --> C["Private GitHub release"]
    B --> D["One archive per package version"]
    C --> E["One download named package-archives.tgz"]
    C --> F["Manifest and promotion receipt"]
    E --> G["Unpack to recover the original individual archives"]
```

The outer archive collects the individual files for a single download. Unpacking
it gives you the same files that the workflow tested. The **promotion receipt**
ties the published set to its verification results and records each app's
approval status. Later verification can use the original archives from the
private release. [Release runbook](release.md#approve-a-release-later)

## 4. Adopt the release in Spec2GDS

To **adopt** a release means to update an app to use the approved package set.
Spec2GDS puts the individual archives in `ai-assistant/vendor/harness/`. It
commits them with the manifest, the release pin, and the lockfiles. The **release
pin** selects an exact DSH release. An npm **lockfile** records the exact package
versions and integrity values npm uses for an install.

```mermaid
flowchart LR
    A["Download package-archives.tgz"] --> B["Unpack and verify"]
    B --> C["Commit individual .tgz files, manifest, pin, and lockfiles"]
    C --> D["Clean Web install"]
    C --> E["Clean headless install"]
    D --> F["Ship Spec2GDS"]
    E --> F
```

A **profile** is a named configuration. The Web profile includes the browser
interface. The headless profile runs without it. Each profile installs what its
lockfile specifies. A **clean install** starts in a fresh directory and checks
that the pinned files are sufficient. sam-flows installs from GitHub Packages
and can keep its current version until it approves the new one.
[Adoption steps](release.md#adopt-a-published-release)

## 5. Follow a small fix

If a fix changes only Spec2GDS, keep its approved DSH release pin. If it changes
DSH package contents, build and verify a new candidate before changing the pin.
The current packer gives the whole selected set a fresh suffix, so even a small
DSH fix can add many new archive files to the Spec2GDS Git history. The outer
download archive and the individual files in Git have separate roles.

A **rollback** switches back to a previous working release. Keep its package pin
and lockfiles. Before switching back, check that the earlier version can read
the saved application data. [Package release policy](constitution.md#package-releases)
