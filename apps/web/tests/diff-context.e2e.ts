/** Replay file edits through the Changes sidebar. */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { expandTurnProcesses, newEnglishPage, saveFailureShot } from './support.ts'

const ROOT = fileURLToPath(new URL('../../../snapshots', import.meta.url))
const MODE = webSnapshotMode()

const CASES = [
  { name: 'diff-context', source: 'session/fs-edit/session.v3.jsonl', shared: 'level=info', limited: false, inventory: ['ui.expected.md'] },
  { name: 'diff-bounded', source: 'web/diff-bounded/session.v3.jsonl', shared: 'shared heading', limited: true, inventory: ['session.v3.jsonl', 'ui.expected.md'] },
]

describe.skipIf(MODE === 'record').each(CASES)('web e2e: $name', (scenario) => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    const source = await readFile(`${ROOT}/${scenario.source}`, 'utf8')
    await seedSession(scaffold, source, scenario.name)
    await seedSession(scaffold, source, `${scenario.name}-other`)
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  })

  afterAll(async () => {
    try {
      await browser?.close()
    } finally {
      await scaffold?.close()
    }
  })

  it('opens an isolated comparison from the recorded edit', async () => {
    onTestFailed(() => saveFailureShot(page, `web-e2e-${scenario.name}`))
    const group = page.locator('[role="treeitem"]').first()
    await group.waitFor({ timeout: 15_000 })
    await group.click()
    const sessions = page.locator('[role="treeitem"]')
    await sessions.nth(1).click()
    await page.getByText('DONE', { exact: true }).waitFor({ timeout: 15_000 })
    await expandTurnProcesses(page)
    const edit = page.locator('[data-variant="edit"]')
    const view = edit.getByRole('button', { name: 'View diff', exact: true })
    await view.click()
    const panel = page.getByRole('region', { name: 'Changes' })
    await panel.waitFor()
    expect(await edit.locator('[data-diff]').count()).toBe(0)
    expect(await panel.getByText(scenario.shared, { exact: !scenario.limited }).count()).toBe(scenario.limited ? 2 : 1)
    if (scenario.limited) {
      expect(await panel.getByRole('status').textContent()).toContain('Showing excerpts.')
    } else {
      await panel.getByRole('button', { name: 'Side by side' }).click()
      expect(await panel.getByRole('button', { name: 'Side by side' }).getAttribute('aria-pressed')).toBe('true')
    }
    await sessions.nth(2).click()
    await panel.waitFor({ state: 'hidden' })
    await sessions.nth(1).click()
    await panel.waitFor()
    const snapshotDir = `${ROOT}/web/${scenario.name}`
    await compareOrRefreshGolden(`${snapshotDir}/ui.expected.md`,
      await captureStableAria(page, 'section[aria-label="Changes"]', scaffold.workspaceCwd), MODE)
    await assertFixtureInventory(snapshotDir, scenario.inventory)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  })
})
