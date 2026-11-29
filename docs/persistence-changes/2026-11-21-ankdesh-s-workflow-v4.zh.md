---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-21-ankdesh-s-workflow-v4

[English](2026-11-21-ankdesh-s-workflow-v4.md) | 中文

## 概述

在新的 V4 会话中记录 S-Workflow 状态，以及事件系统与原生流程模型的消息来源。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

重建工作流状态需要 S-Workflow 事件。消息来源可区分事件转发和仅供流程模型使用的通知。此版本使用新的数据目录。请用旧运行时读取旧分支的 V3 记录。

<a id="verification"></a>
## 验证

持久化检查器比较生成的事件清单和记录的架构。S-Workflow、事件系统回放和原生流程模型测试覆盖受影响的写入与读取。

<a id="dev-note"></a>
## 开发备注

无。
