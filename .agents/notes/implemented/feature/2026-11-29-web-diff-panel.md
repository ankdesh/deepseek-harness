# Agent Note: Compare changes in the Web sidebar

Status: implemented

English | [中文](2026-11-29-web-diff-panel.zh.md)

## Problem

An inline diff competes with the transcript for space. Products also need to compare changes such as circuit topology in their own format.

## Decision

Chat keeps the operation and review controls. The Changes tab holds the comparison. Its format slot lets products render a recorded JSON value with their own component. The sidebar keeps the navigation within the viewed session and pane.

File tools record hunk offsets and the write operation in their existing presentation metadata. Older records can omit these fields. The panel uses bounded text comparison and shows excerpts when the exact patch exceeds the limit. The [inline diff](../../archived/bug-fix/2026-09-14-web-diff-context.md) remains available in profiles that omit the panel.

## Alternatives considered

An inline card keeps each comparison near its tool call. A side panel gives large text and paired schematics more room while preserving their chat entry.

## Consequences

The Web replay exercises the panel from a recorded tool result. The text model tests cover line numbers, changed spans, unchanged context, and the display limit. Tool result tests cover write outcomes.
