"""Verify the exact assets of a maintainer-approved DSH release draft."""

import hashlib
import json
import re
import sys
import tarfile
from pathlib import Path


ASSETS = (
    "release-manifest.json",
    "release-manifest.sha256",
    "promotion.json",
    "package-archives.tgz",
    "consumer-verification.tgz",
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def bundle_hash(root):
    inventory = []
    for name in ASSETS:
        with (root / name).open("rb") as source:
            inventory.append([name, hashlib.file_digest(source, "sha256").hexdigest()])
    return sha256(json.dumps(inventory, separators=(",", ":")).encode())


def scan_archive(path, prefix, entries):
    """Hash regular files without extracting paths or following links."""
    seen = set()
    with tarfile.open(path, "r|gz") as archive:
        for entry in archive:
            if entry.isdir():
                require(entry.name == prefix or (
                    entry.name.startswith(prefix + "/")
                    and any(name.startswith(entry.name + "/") for name in entries)
                ), f"Unexpected archive directory: {entry.name}")
                continue
            require(entry.isfile() and entry.name in entries and entry.name not in seen,
                    f"Unexpected archive entry: {entry.name}")
            with archive.extractfile(entry) as source:
                digest = hashlib.file_digest(source, "sha256").hexdigest()
            seen.add(entry.name)
            expected = entries[entry.name]
            require(expected is None or digest == expected,
                    f"Archive checksum differs: {entry.name}")
    require(seen == entries.keys(), f"Missing entries in {path.name}")


def archive_file(path, name):
    with tarfile.open(path, "r|gz") as archive:
        for entry in archive:
            if entry.name == name:
                require(entry.isfile(), f"Expected a regular file: {name}")
                with archive.extractfile(entry) as source:
                    return source.read()
    raise ValueError(f"Missing archive file: {name}")


def verify(root, release_id, source, spec, sam, expected_hash):
    require(bundle_hash(root) == expected_hash, "Draft assets differ from the approved bundle")
    raw = (root / "release-manifest.json").read_bytes()
    checksum = sha256(raw)
    require((root / "release-manifest.sha256").read_text().strip() == checksum,
            "Manifest checksum differs")
    manifest = json.loads(raw)
    receipt = json.loads((root / "promotion.json").read_bytes())
    require(manifest["releaseId"] == receipt["releaseId"] == release_id
            and manifest["sourceCommit"] == receipt["sourceCommit"] == source
            and manifest["consumerCommit"] == spec and manifest["samFlows"]["commit"] == sam
            and manifest["sourceDirty"] is False and manifest["consumerDirty"] is False
            and manifest["samFlows"]["dirty"] is False and manifest["measurementOnly"] is False,
            "Release identity differs from the approved commits")
    require(receipt["distribution"] == "release-assets" and receipt["existing"] is False
            and receipt["releaseManifestSha256"] == checksum, "Invalid promotion receipt")
    scope = receipt["scope"]
    require(scope in ("joint", "spec2gds", "sam-flows"), "Invalid release scope")
    approvals = receipt["approvals"]
    files = {}
    for app, commit in (("spec2gds", spec), ("sam-flows", sam)):
        approval = approvals[app]
        status = approval["status"]
        if scope in ("joint", app):
            require(status == "approved", f"Full approval missing for {app}")
        else:
            require(status in ("checked", "unaffected", "deferred"), f"Invalid approval for {app}")
        if status != "unaffected":
            require(approval["commit"] == commit, f"Approval commit differs for {app}")
    stages = ("application-fast", "application-integration", "application-release")
    if approvals["spec2gds"]["status"] != "unaffected":
        files["verification.json"] = receipt["verificationSha256"]
        require(approvals["spec2gds"]["evidenceSha256"] == receipt["verificationSha256"],
                "Spec2GDS evidence checksum differs")
    if approvals["spec2gds"]["status"] in ("approved", "deferred"):
        records = {row["name"]: row for row in receipt["testResults"]}
        mode = approvals["spec2gds"].get("mode", "full")
        if mode == "assistant":
            stage = "application-assistant"
            row = records.get(stage)
            expected_code = 0 if approvals["spec2gds"]["status"] == "approved" else 1
            require(row and row["code"] == expected_code and row["consumerCommit"] == spec
                    and row["sourceDirty"] is False,
                    "Assistant-focused Spec2GDS checks did not pass")
            report_digest = receipt["testReports"].get(stage)
            require(report_digest and row.get("reportSha256") == report_digest,
                    "Assistant report checksum differs")
            report_bytes = archive_file(root / "consumer-verification.tgz",
                                        "consumer-verification/application-assistant/summary.json")
            require(sha256(report_bytes) == report_digest, "Assistant report is missing or has a different checksum")
            files["application-assistant/summary.json"] = report_digest
            report = json.loads(report_bytes)
            required_suites = {"assistant-units", "assistant-browser", "e2e-assistant"}
            suite_results = {suite["id"]: suite["status"] for suite in report["suites"]}
            if approvals["spec2gds"]["status"] == "approved":
                require(report["status"] == "passed" and report["incomplete"] is False
                        and required_suites.issubset({suite_id for suite_id, status in suite_results.items()
                                                      if status == "passed"}),
                        "Assistant acceptance is incomplete")
            else:
                require(report["status"] == "failed" and report["incomplete"] is True
                        and report.get("failureKind") == "test"
                        and required_suites.issubset(suite_results.keys())
                        and all(suite_results[suite_id] in ("passed", "failed") for suite_id in required_suites)
                        and row.get("failureKind") == "test",
                        "Deferred Assistant evidence does not contain a completed test failure")
        else:
            for stage in (*stages, "application-headless"):
                row = records[stage]
                require(row["code"] == 0 and row["consumerCommit"] == spec and row["sourceDirty"] is False,
                        f"Spec2GDS check did not pass: {stage}")
                if stage in stages:
                    require(row["reportSha256"] == receipt["testReports"][stage],
                            f"Spec2GDS report checksum differs: {stage}")
        require(set(receipt["productionLocks"]) == set(manifest["profiles"]),
                "Spec2GDS profile locks differ")
        for profile, locks in {"development": receipt["developmentLock"],
                               **receipt["productionLocks"]}.items():
            require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", profile)
                    and set(locks) == {"package.json", "package-lock.json"},
                    f"Invalid verified lock paths for {profile}")
            files.update({f"{profile}/{name}": digest for name, digest in locks.items()})
    sam_status = approvals["sam-flows"]["status"]
    if sam_status != "unaffected":
        files["sam-flows/approval.json"] = approvals["sam-flows"]["evidenceSha256"]
    # Read the verified sam-flows approval to discover its approved lock paths.
    approval_path = "consumer-verification/sam-flows/approval.json"
    if sam_status == "approved":
        with tarfile.open(root / "consumer-verification.tgz", "r|gz") as archive:
            for entry in archive:
                if entry.name == approval_path:
                    require(entry.isfile(), "Expected a sam-flows approval file")
                    with archive.extractfile(entry) as reader:
                        approval_bytes = reader.read()
                    break
            else:
                raise ValueError("Missing sam-flows approval file")
        require(sha256(approval_bytes) == files["sam-flows/approval.json"],
                "sam-flows evidence checksum differs")
        approval = json.loads(approval_bytes)
        require(approval["commit"] == sam and approval["releaseId"] == release_id
                and approval["releaseManifestSha256"] == checksum
                and approval["status"] == "passed" and approval["mode"] == "full"
                and {"install", "build", "workflow-author-config", "workflow-runner-config",
                     "workflow-runner-ai-config", "unit", "scripted", "web", "sample"}.issubset(approval["records"]),
                "sam-flows full verification is incomplete")
        locks = approval["verifiedFiles"]
        require({"package.json", "package-lock.json", "harness.lock.json"} <= locks.keys(),
                "Missing sam-flows lockfiles")
        for name, digest in locks.items():
            require(re.fullmatch(r"package(?:-lock)?\.json|harness\.lock\.json|profiles/[\w-]+/package\.json", name),
                    f"Invalid sam-flows lock path: {name}")
            files[f"sam-flows/verified/{name}"] = digest
    scan_archive(root / "consumer-verification.tgz", "consumer-verification",
                 {f"consumer-verification/{name}": digest for name, digest in files.items()})
    packages = {}
    for package in manifest["packages"]:
        name = package["file"]
        require(re.fullmatch(r"[a-z0-9][a-z0-9._-]*\.tgz", name)
                and f"packages/{name}" not in packages, f"Invalid package filename: {name}")
        packages[f"packages/{name}"] = package["sha256"]
    require(packages, "Release contains no packages")
    scan_archive(root / "package-archives.tgz", "packages", packages)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--hash":
        print(bundle_hash(Path(sys.argv[2])))
    else:
        verify(Path(sys.argv[1]), *sys.argv[2:])
        print("Approved release assets and commit IDs match.")
