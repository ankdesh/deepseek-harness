/** English copy for the Changes sidebar comparison panel. */
export const en = {
  changes: 'Changes',
  emptyPanel: 'Select a diff in chat.',
  noChanges: 'No changes',
  previous: 'Previous change',
  next: 'Next change',
  select: 'Changed items',
  unsupported: 'This comparison format is unavailable.',
  before: 'Before',
  after: 'After',
  unified: 'Unified',
  split: 'Side by side',
  empty: 'Empty',
  absent: 'Not present',
  unavailable: 'Unavailable',
  tooLarge: 'This comparison exceeds the display limit. Showing excerpts.',
  context: 'Show {count} unchanged lines',
  newline: 'Final newline changed.',
} as const

/** Locale message keys owned by the `diffPanel` namespace. */
export type DiffKey = keyof typeof en

/** Chinese copy for the Changes sidebar comparison panel. */
export const zh = {
  changes: '更改',
  emptyPanel: '在对话中选择一个差异。',
  noChanges: '无更改',
  previous: '上一处更改',
  next: '下一处更改',
  select: '更改项',
  unsupported: '无法显示此格式的比较。',
  before: '更改前',
  after: '更改后',
  unified: '合并',
  split: '并排',
  empty: '空内容',
  absent: '不存在',
  unavailable: '不可用',
  tooLarge: '比较内容超出显示上限。以下是部分内容。',
  context: '显示 {count} 行未更改的内容',
  newline: '末尾换行符已更改。',
} satisfies Record<DiffKey, string>
