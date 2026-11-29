import { Fragment, useMemo, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DiffSide } from './contract.ts'
import { compareText, excerpt, textPayload, type DiffLine, type DiffRow } from './text-diff.ts'
import css from './diff.module.css'

type TextProps = PropsRuntime<'diff.panel.format'> & PropsLocale<'diffPanel'>

function Line({ line, sign }: { line?: DiffLine | undefined; sign?: '+' | '-' }) {
  if (!line) return <div className={css.line} />
  return (
    <div className={css.line} data-change={sign}>
      <span className={css.number}>{line.number}</span>
      <span className={css.sign}>{sign}</span>
      <span className={css.content}>{line.spans?.map((span, index) => span.changed
        ? <mark key={index}>{span.text}</mark>
        : <Fragment key={index}>{span.text}</Fragment>) ?? line.text}</span>
    </div>
  )
}

function Rows({ rows, split }: { rows: DiffRow[]; split: boolean }) {
  return rows.map((row, index) => row.kind === 'context'
    ? <div key={index} className={split ? css.pair : undefined}>
      <Line line={row.before} />
      {split && <Line line={row.after} />}
    </div>
    : <div key={index} className={split ? css.pair : undefined}>
      {(split || row.before) && <Line line={row.before} sign="-" />}
      {(split || row.after) && <Line line={row.after} sign="+" />}
    </div>)
}

function SideValue({ side, t }: { side: DiffSide; t: TextProps['t'] }) {
  if (side.state !== 'present') return <span>{t(side.state)}</span>
  return side.text ? <pre className={css.excerpt}>{excerpt(side.text)}</pre> : <span>{t('empty')}</span>
}

export function TextComparison({ entry, t }: TextProps) {
  const [split, setSplit] = useState(false)
  const payload = useMemo(() => textPayload(entry.data), [entry.data])
  const { before, after } = payload
  const result = useMemo(() => compareText(payload), [payload])
  const shown = result.sections.length > 0
  const beforeLabel = before.state === 'present' && before.text ? t('before') : `${t('before')} · ${t(before.state === 'present' ? 'empty' : before.state)}`
  const afterLabel = after.state === 'present' && after.text ? t('after') : `${t('after')} · ${t(after.state === 'present' ? 'empty' : after.state)}`
  return (
    <div className={css.text} data-format={entry.format}>
      {shown && (
        <div className={css.controls}>
          <button type="button" aria-pressed={!split} onClick={() => setSplit(false)}>{t('unified')}</button>
          <button type="button" aria-pressed={split} onClick={() => setSplit(true)}>{t('split')}</button>
        </div>
      )}
      {result.limited && <p role="status">{t('tooLarge')}</p>}
      {result.newline && <p>{t('newline')}</p>}
      {shown ? (
        <div className={css.comparison}>
          <div className={split ? css.pair : css.controls}>
            <strong>{beforeLabel}</strong><strong>{afterLabel}</strong>
          </div>
          {result.sections.map((section, index) => section.folded
            ? <details key={index} className={css.fold}>
              <summary>{t('context', { count: section.rows.length })}</summary>
              <Rows rows={section.rows} split={split} />
            </details>
            : <Rows key={index} rows={section.rows} split={split} />)}
        </div>
      ) : before.state === 'unavailable' || after.state === 'unavailable' || result.changed ? (
        <div className={css.pair}>
          <div><strong>{t('before')}</strong><div><SideValue side={before} t={t} /></div></div>
          <div><strong>{t('after')}</strong><div><SideValue side={after} t={t} /></div></div>
        </div>
      ) : <p>{t('noChanges')}</p>}
    </div>
  )
}
