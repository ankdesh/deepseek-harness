import { useState } from 'react'
import type { PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DiffComparison } from './contract.ts'
import css from './diff.module.css'

type TabProps = PropsRuntime<'sidebar.right.pane.tab'>
  & PropsRenderSlots<'diff.panel.format'> & PropsLocale<'diffPanel'>

export function ComparisonTab({ useTabInfo, renderSlot, t }: TabProps) {
  const { tab } = useTabInfo()
  const { params, revision } = tab.navigation
  const comparison = params && 'comparison' in params ? params.comparison : undefined
  if (!comparison) return <p className={css.empty}>{t('emptyPanel')}</p>
  return <Comparison key={revision} comparison={comparison} renderSlot={renderSlot} t={t} />
}

function Comparison({ comparison, renderSlot, t }: Pick<TabProps, 'renderSlot' | 't'> & { comparison: DiffComparison }) {
  const [index, setIndex] = useState(0)
  const { title, entries } = comparison
  const entry = entries[index]
  return (
    <section className={css.panel} aria-label={t('changes')}>
      <header className={css.header}>
        <h2>{title}</h2>
        {entries.length > 1 && (
          <div className={css.controls}>
            <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>{t('previous')}</button>
            <button type="button" disabled={index + 1 === entries.length} onClick={() => setIndex(index + 1)}>{t('next')}</button>
            <select aria-label={t('select')} value={index} onChange={event => setIndex(Number(event.target.value))}>
              {entries.map((item, position) => <option key={item.id} value={position}>{item.label}</option>)}
            </select>
          </div>
        )}
      </header>
      {entry ? (
        <section key={entry.id} className={css.entry}>
          {entry.label !== title && <h3>{entry.label}</h3>}
          {renderSlot('diff.panel.format', { entry }, { entryKey: entry.format, fallback: <p>{t('unsupported')}</p> })}
        </section>
      ) : <p className={css.empty}>{t('noChanges')}</p>}
    </section>
  )
}
