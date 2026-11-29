import { diffLines, diffWordsWithSpace } from 'diff'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { DiffSide, TextDiff } from './contract.ts'

const MAX_CHARS = 160_000
const MAX_LINES = 2_400
const EXCERPT_CHARS = 4_000
const MAX_EDIT_LENGTH = 256
const CONTEXT_LINES = 3

type Span = { text: string; changed: boolean }
/** One rendered line on the before or after side of a diff section. */
export type DiffLine = { text: string; number?: number; spans?: Span[] }
/** Paired or context row inside a comparison section. */
export type DiffRow = { kind: 'context' | 'change'; before?: DiffLine; after?: DiffLine }
/** Contiguous group of rows that can be folded when showing unchanged context. */
export type DiffSection = { rows: DiffRow[]; folded: boolean }

function side(data: JsonValue | undefined): DiffSide {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    if (data.state === 'absent') return { state: 'absent' }
    if (data.state === 'present' && typeof data.text === 'string') {
      const start = data.start
      return typeof start === 'number' && Number.isSafeInteger(start) && start > 0
        ? { state: 'present', text: data.text, start }
        : { state: 'present', text: data.text }
    }
  }
  return { state: 'unavailable' }
}

/**
 * Parse an untyped JSON payload into a validated {@link TextDiff}.
 * @param data - raw entry payload containing optional `before` and `after` sides.
 * @returns normalized text sides, falling back to `unavailable` for malformed entries.
 */
export function textPayload(data: JsonValue): TextDiff {
  const fields = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  return { before: side(fields.before), after: side(fields.after) }
}

function lines(text: string) {
  if (!text) return []
  const result = text.split('\n')
  if (result.at(-1) === '') result.pop()
  return result
}

function line(text: string, number: number | undefined): DiffLine {
  return number === undefined ? { text } : { text, number }
}

function changeSpans(before: DiffLine, after: DiffLine): void {
  if (before.text.length + after.text.length > 2_000 || before.text === after.text) return
  const words = diffWordsWithSpace(before.text, after.text, { maxEditLength: 64, timeout: 10 })
  if (!words?.some(word => !word.added && !word.removed && word.value.trim())) return
  before.spans = words.filter(word => !word.added).map(word => ({ text: word.value, changed: word.removed }))
  after.spans = words.filter(word => !word.removed).map(word => ({ text: word.value, changed: word.added }))
}

/**
 * Compute diff sections, intra-line changed spans, display-limit fallback, and newline change flags.
 * @param comparison - normalized before/after text comparison input.
 * @returns structured diff sections and summary flags for rendering.
 */
export function compareText(comparison: TextDiff): {
  sections: DiffSection[]
  limited: boolean
  changed: boolean
  newline: boolean
} {
  const { before, after } = comparison
  const oldText = before.state === 'present' ? before.text : ''
  const newText = after.state === 'present' ? after.text : ''
  const oldStart = before.state === 'present' ? before.start : undefined
  const newStart = after.state === 'present' ? after.start : undefined
  const changed = before.state !== after.state || oldText !== newText
  const newline = oldText.length > 0 && newText.length > 0 && oldText.endsWith('\n') !== newText.endsWith('\n')
  if (before.state === 'unavailable' || after.state === 'unavailable' || !changed) {
    return { sections: [], limited: false, changed, newline }
  }
  const tooLarge = oldText.length + newText.length > MAX_CHARS
    || lines(oldText).length + lines(newText).length > MAX_LINES
  const changes = tooLarge ? undefined
    : diffLines(oldText, newText, { maxEditLength: MAX_EDIT_LENGTH, timeout: 35 })
  if (!changes) return { sections: [], limited: true, changed, newline }

  let oldOffset = 0
  let newOffset = 0
  const sections: DiffSection[] = []
  let removed: DiffLine[] = []
  let added: DiffLine[] = []
  function flush() {
    const rows: DiffRow[] = []
    for (let index = 0; index < Math.max(removed.length, added.length); index++) {
      const left = removed[index]
      const right = added[index]
      if (left && right) changeSpans(left, right)
      rows.push({ kind: 'change', ...(left && { before: left }), ...(right && { after: right }) })
    }
    if (rows.length) sections.push({ rows, folded: false })
    removed = []
    added = []
  }

  for (const change of changes) {
    const values = lines(change.value)
    if (change.removed) {
      removed.push(...values.map(text => line(text, oldStart === undefined ? undefined : oldStart + oldOffset++)))
    } else if (change.added) {
      added.push(...values.map(text => line(text, newStart === undefined ? undefined : newStart + newOffset++)))
    } else {
      flush()
      const rows: DiffRow[] = values.map(text => ({
        kind: 'context',
        before: line(text, oldStart === undefined ? undefined : oldStart + oldOffset++),
        after: line(text, newStart === undefined ? undefined : newStart + newOffset++),
      }))
      if (rows.length <= CONTEXT_LINES * 2) {
        sections.push({ rows, folded: false })
      } else {
        if (sections.length) sections.push({ rows: rows.slice(0, CONTEXT_LINES), folded: false })
        const end = change === changes.at(-1) ? rows.length : rows.length - CONTEXT_LINES
        const start = sections.length ? CONTEXT_LINES : 0
        sections.push({ rows: rows.slice(start, end), folded: true })
        if (end < rows.length) sections.push({ rows: rows.slice(end), folded: false })
      }
    }
  }
  flush()
  return { sections, limited: false, changed, newline }
}

/**
 * Truncate text exceeding the excerpt character budget for oversized comparisons.
 * @param text - source side text to excerpt.
 * @returns bounded text with a trailing ellipsis when truncated.
 */
export function excerpt(text: string): string {
  return text.length > EXCERPT_CHARS ? text.slice(0, EXCERPT_CHARS) + '…' : text
}
