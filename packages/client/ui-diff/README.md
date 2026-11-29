---
description: "Show recorded or proposed comparisons in the Web right sidebar."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-diff

English | [中文](README.zh.md)

## Summary

Compare text, code, and product-specific changes in the Web right sidebar.
Open comparisons from chat and select an entry to inspect it.

## Use this package

The Web bundle registers a Changes tab. Call `ctx.diffPanel.open(comparison)`
from a user action in the active session. Supply a stable ID, title, and ordered
entries with stable IDs. Each active pane shows one comparison at a time.

Use `text` or `code` for a payload with `before` and `after` sides. Set each
side to `present` with its text and optional first line number, `absent`, or
`unavailable`. A present side can contain an empty string.

For another format, register a session-scoped component in
`diff.panel.format` using the format as its key. The component receives the
entry and its JSON payload. The caller supplies the recorded comparison.

## Model Experience

None, as the browser renders comparisons for the user after request assembly.

#### KV Cache effect

Opening an entry uses zero model tokens and leaves provider requests intact.

## Known Limitations and Deferred Work

The tab holds navigation in memory. Open the comparison again from chat after
reloading the session. Large text comparisons show excerpts when the comparison
exceeds the display limit.

No runtime invariant companion is published. The sidebar owns tab navigation,
and this package keeps no independent copy.
