import { describe, expect, it } from 'vitest'
import { compareText, textPayload } from '../src/client/text-diff.ts'

describe('text diff', () => {
  it('keeps line numbers and marks the changed words', () => {
    const result = compareText({
      before: { state: 'present', text: 'assign q = a;', start: 24 },
      after: { state: 'present', text: 'assign q = b;', start: 29 },
    })
    expect(result.sections.flatMap(section => section.rows)).toEqual([{
      kind: 'change',
      before: { text: 'assign q = a;', number: 24, spans: [
        { text: 'assign q = ', changed: false }, { text: 'a', changed: true }, { text: ';', changed: false },
      ] },
      after: { text: 'assign q = b;', number: 29, spans: [
        { text: 'assign q = ', changed: false }, { text: 'b', changed: true }, { text: ';', changed: false },
      ] },
    }])
  })

  it('folds unchanged lines outside the change context', () => {
    const context = Array.from({ length: 12 }, (_, index) => `Line ${index}\n`).join('')
    const result = compareText({
      before: { state: 'present', text: context + 'old' },
      after: { state: 'present', text: context + 'new' },
    })
    expect(result.sections.map(section => [section.rows.length, section.folded])).toEqual([[9, true], [3, false], [1, false]])
  })

  it('distinguishes empty, absent, and unavailable sides', () => {
    expect(textPayload({ before: { state: 'absent' }, after: { state: 'present', text: '' } })).toEqual({
      before: { state: 'absent' }, after: { state: 'present', text: '' },
    })
    expect(textPayload({ before: {}, after: null })).toEqual({
      before: { state: 'unavailable' }, after: { state: 'unavailable' },
    })
  })

  it('bounds large comparisons and does not manufacture changes', () => {
    const large = 'line\n'.repeat(10_000)
    expect(compareText({
      before: { state: 'present', text: large }, after: { state: 'present', text: large },
    })).toMatchObject({ changed: false, limited: false, sections: [] })
    expect(compareText({
      before: { state: 'present', text: large }, after: { state: 'present', text: large + 'changed' },
    })).toMatchObject({ changed: true, limited: true, sections: [] })
  })
})
