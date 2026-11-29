---
description: "在 Web 右侧栏显示已记录或拟议的更改。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-diff

[English](README.md) | 中文

## 概述

在 Web 右侧栏比较文本、代码和产品专用格式。从对话打开比较，再选择条目。

## 目录

- [使用此包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

Web 配置注册“更改”标签页。在当前会话的用户操作中调用 `ctx.diffPanel.open(comparison)`。提供稳定的 ID、标题和有序的条目，条目也需要稳定的 ID。每个活动窗格一次显示一个比较。

用 `text` 或 `code` 比较 `before` 和 `after` 两侧。每侧可以是 `present`（提供文本和可选的首行行号）、`absent` 或 `unavailable`。`present` 可以包含空字符串。

其他格式可在会话范围内的 `diff.panel.format` 注册组件，并以格式名为键。组件接收条目及其 JSON 数据。调用方提供已记录的比较数据。

<a id="model-experience"></a>
## 模型体验

无；此包在浏览器中显示比较，模型请求在此之前已组装。

#### KV Cache 影响

打开条目使用零模型令牌，模型请求保持原样。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **仅内存保存的标签状态。** 标签页在内存中保留导航状态；重新加载后，可从对话中重新打开比较。
- **超大载荷回退摘录。** 超过显示上限时，文本比较只显示摘录。
- **不发布运行时不变量。** 侧栏管理导航状态，此包不保存独立副本。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
