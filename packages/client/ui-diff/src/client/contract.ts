import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DiffKey } from './locales.ts'

/** One named comparison in the order the caller wants it reviewed. */
export interface DiffComparison {
  id: string
  title: string
  entries: readonly DiffEntry[]
}

/** A JSON value delivered to the renderer registered for this format. */
export interface DiffEntry {
  id: string
  label: string
  format: string
  data: JsonValue
}

/** An explicit side of a text or code comparison. */
export type DiffSide = { state: 'present'; text: string; start?: number }
  | { state: 'absent' | 'unavailable' }

/** Payload for the built-in text and code formats. */
export type TextDiff = { before: DiffSide; after: DiffSide }

/** Controller registered on `ctx.diffPanel` for opening comparisons in the right sidebar. */
export interface DiffPanelFace {
  /**
   * Open or select the Changes tab in the current session's active pane.
   * @param comparison - the recorded or proposed content to compare.
   */
  open(comparison: DiffComparison): void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    diffPanel: DiffPanelFace
  }
}

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    diff: { comparison: DiffComparison }
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    diffPanel: DiffKey
  }

  interface SlotMap {
    /**
     * Register a renderer under the key that matches an entry's `format`.
     * The component receives the full `entry`, including its JSON payload.
     * Only the active registration for that key renders. If the key has no
     * registration, the panel shows the entry label and an unavailable message.
     */
    'diff.panel.format': { kind: 'keyed'; scope: 'session'; owner: { entry: DiffEntry } }
  }
}
