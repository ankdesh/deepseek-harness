---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-21-ankdesh-s-workflow-v4

English | [中文](2026-11-21-ankdesh-s-workflow-v4.zh.md)

## Summary

Record S-Workflow state and the event-system and native Flow model message sources in fresh V4 Sessions.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-21-ankdesh-s-workflow-v4
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-todo-reminder-source"
    after: "9241f2e2b5a45d059a3b9d72aba13a2bf53a57dd581fbc082e9524e289bbd242"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "446e492a50c18e00a653326a67a79743aa18e25a4ce25e7b630bab5c176bf3ff"
    decision: same-version
  - root: "event:s-workflow/change"
    previous: null
    after: "5832041181a54bc40c4df139806297cf3b2da4e6b6d3590f9da8b67a038134d9"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-todo-reminder-source"
    after: "7961a6b6d37e7b6716e5d45d730656347dc4d9a39e63e651cfbbd2feab399100"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "52484dfaaf5d7c3c85ac0e06f6ee9a2f7a70454171aa13d7003eecaf20b07d33"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The S-Workflow event is required to reconstruct workflow state. The message sources distinguish event relays from private Flow model notices. Use a fresh data directory for this release. Read old fork V3 records with the old runtime.

<a id="verification"></a>
## Verification

The persistence checker compares the generated event inventory with the recorded schema. The S-Workflow, event-system replay, and native Flow model tests cover the affected writers and readers.

<a id="dev-note"></a>
## Dev Note

None.
