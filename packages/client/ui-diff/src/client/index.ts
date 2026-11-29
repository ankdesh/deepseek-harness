import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { Context } from '@deepseek-ai/cordis'
import { ComparisonTab } from './ComparisonTab.tsx'
import { TextComparison } from './TextComparison.tsx'
import { en, zh } from './locales.ts'
import type { DiffPanelFace } from './contract.ts'

export type { DiffComparison, DiffEntry, DiffPanelFace, DiffSide, TextDiff } from './contract.ts'

const id = '@deepseek-ai/dsh-client-ui-diff'
const locale = 'diffPanel'

/** Services used by the Changes tab and its format renderers. */
export const inject = ['sidebarRight', 'sidebarRightTabs', 'slots', 'locale']

/**
 * Register the Changes tab and the built-in text and code formats.
 * @param ctx - the Web client context.
 */
export function apply(ctx: Context): void {
  const t = ctx.locale.bind(locale)
  ctx.effect(() => ctx.locale.register(locale, { en, zh }))
  ctx.effect(() => ctx.sidebarRightTabs.register({ id, kind: 'diff', title: () => t('changes') }))
  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: id, locale,
    children: { 'diff.panel.format': { kind: 'keyed', scope: 'session' } },
  }, ComparisonTab))
  ctx.slots.inject('diff.panel.format', function* () {
    yield ctx.slots.register({ name: 'diff.panel.format', key: 'text', locale }, TextComparison)
    yield ctx.slots.register({ name: 'diff.panel.format', key: 'code', locale }, TextComparison)
  })
  const face: DiffPanelFace = {
    open: comparison => ctx.sidebarRight.openTab('diff', { params: { comparison } }),
  }
  const dispose = ctx.reflect.provide('diffPanel', face)
  ctx.effect(() => dispose)
}
