import type { Page } from '@playwright/test'
import { expect, test } from './game'

/** What touches somebody who walks through the forest: drops on the lens, and twigs that give way. */

const marks = (page: Page) => page.evaluate(() => window.__strumyk!.lens()!.marks.map(({ kind }) => kind))

test('rain leaves a drop on the lens now and then', async ({ game, page }) => {
  await game.open('&season=autumn&weather=rain')
  await expect.poll(() => marks(page), { timeout: 20_000 }).toContain('water')
})

test('nothing sticks to the lens of a camera that flies over the forest', async ({ page, game }) => {
  await page.goto('/?test=1&walk=demo&weatherChanges=false&quality=low&weather=rain')
  await page.waitForFunction(() => (window.__strumyk?.ready ? window.__strumyk.state().flight?.seconds ?? 0 : 0) > 0, undefined, { timeout: 30_000 })
  const seen = await page.evaluate(() => {
    const lens = window.__strumyk!.lens()!
    lens.catch('water', { right: 0.5, up: 0.5 })
    return new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(lens.marks.length))))
  })
  expect(seen).toBe(0)
  expect(game.errors).toEqual([])
})

test('twigs give way to somebody who walks through a hazel', async ({ game, page }) => {
  await game.open('&season=autumn')
  await page.evaluate(() => {
    const g = window.__strumyk!
    g.standAt(14.8, -11)
    g.advance(0.3)
    g.look(Math.PI, 0)
  })
  expect(await page.evaluate(() => window.__strumyk!.bends().length)).toBeLessThanOrEqual(1)
  await page.keyboard.down('KeyW')
  // One place is around the body itself, and behind it twigs swing back.
  await expect.poll(() => page.evaluate(() => window.__strumyk!.bends().filter(({ alongX, alongZ }) => Math.hypot(alongX, alongZ) > 0.1).length), { timeout: 10_000 }).toBeGreaterThan(1)
  await page.keyboard.up('KeyW')
})
