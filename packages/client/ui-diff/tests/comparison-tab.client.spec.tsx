// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { expect, it } from 'vitest'
import { ComparisonTab } from '../src/client/ComparisonTab.tsx'
import type { DiffComparison } from '../src/client/contract.ts'
import { en } from '../src/client/locales.ts'

type Props = ComponentProps<typeof ComparisonTab>

function props(comparison: DiffComparison, revision: number): Props {
  return {
    t: (key: keyof typeof en) => en[key],
    useTabInfo: () => ({ tab: { navigation: { params: { comparison }, revision } } }),
    renderSlot: (_slot: string, _owner: object, options: { fallback: unknown }) => options.fallback,
  } as unknown as Props
}

it('navigates entries and resets the selection when another comparison opens', () => {
  const comparison = {
    id: 'proposal-1',
    title: 'Timer proposal',
    entries: [
      { id: 'a', label: 'Description', format: 'uninstalled', data: null },
      { id: 'b', label: 'SystemVerilog', format: 'uninstalled', data: null },
    ],
  }
  const view = render(<ComparisonTab {...props(comparison, 1)} />)
  expect(screen.getByRole('heading', { name: 'Description' })).toBeTruthy()
  expect(screen.getByText(en.unsupported)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: en.next }))
  expect(screen.getByRole('heading', { name: 'SystemVerilog' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: en.previous }))
  expect(screen.getByRole('heading', { name: 'Description' })).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '1' } })
  expect(screen.getByRole('heading', { name: 'SystemVerilog' })).toBeTruthy()

  view.rerender(<ComparisonTab {...props({ ...comparison, id: 'proposal-2', title: 'Updated proposal' }, 2)} />)
  expect(screen.getByRole('heading', { name: 'Updated proposal' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Description' })).toBeTruthy()
})
