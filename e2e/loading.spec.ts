import type { Page } from '@playwright/test'
import { expect, test, TEST_PAGE } from './game'

/** Keeps the game from starting until the returned function is called. */
const holdUp = async (page: Page): Promise<() => void> => {
  let load = (): void => undefined
  const wait = new Promise<void>((resolve) => { load = resolve })
  await page.route('**/textures/leaves.webp', async (route) => { await wait; await route.continue() })
  return load
}

/** The season that covers all others at the moment, or null while two of them blend. */
const seasonShown = (page: Page): Promise<string | null> => page.evaluate(() => {
  const pictures = [...document.querySelectorAll<HTMLImageElement>('[data-testid="loading"] img')]
  const visible = pictures.filter((picture) => Number(getComputedStyle(picture).opacity) > 0)
  const top = visible.at(-1)
  return top && Number(getComputedStyle(top).opacity) === 1 ? top.dataset.season! : null
})

test('while loading, the seasons follow each other, beginning with that of the walk', async ({ game }) => {
  const { page } = game
  const load = await holdUp(page)
  await page.goto(`${TEST_PAGE}&quality=low&season=autumn`)
  // How the year ends and begins again is shown in tests/seasonsTurn.test.ts, without waiting for it.
  for (const season of ['autumn', 'lateAutumn', 'winter'])
    await expect.poll(() => seasonShown(page), { message: season, intervals: [100], timeout: 15_000 }).toBe(season)
  load()
  await game.started()
  // Five pictures as large as the screen would stay in memory for the whole walk.
  await expect(page.locator('[data-testid="loading"] img')).toHaveCount(0)
})

test('one picture that does not come holds up neither the other seasons nor the game', async ({ game }) => {
  const { page } = game
  const load = await holdUp(page)
  await page.route('**/seasons/winter-*', () => undefined) // no answer, as on a bad connection
  await page.goto(`${TEST_PAGE}&quality=low&season=autumn`, { waitUntil: 'commit' }) // the page never counts as loaded then
  for (const season of ['autumn', 'lateAutumn', 'spring'])
    await expect.poll(() => seasonShown(page), { message: season, intervals: [100], timeout: 15_000 }).toBe(season)
  load()
  await game.started()
})

test('the game starts without the pictures of the seasons', async ({ game }) => {
  await game.page.route('**/seasons/*', (route) => route.abort())
  await game.open()
  expect(game.errors.splice(0).filter((text) => !/Failed to load resource/.test(text))).toEqual([])
})

test('says so when the game itself does not arrive', async ({ game }) => {
  await game.page.route('**/src/main.ts*', (route) => route.abort())
  await game.page.goto(`${TEST_PAGE}&quality=low`)
  await expect(game.page.getByTestId('status')).toContainText('check the connection')
  expect(game.errors.splice(0)).not.toEqual([])
})

test('the graphics card has the programs for whatever comes later from the beginning, so that the picture does not stop then', async ({ game }) => {
  const { page } = game
  await page.addInitScript(() => {
    const own = WebGL2RenderingContext.prototype.shaderSource
    const lit = { programs: 0 }
    WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
      // What only draws shadows is small, and is built when it is needed.
      if (text.includes('#define STANDARD') && text.includes('gl_Position')) lit.programs++
      own.call(this, shader, text)
    }
    Object.assign(window, { lit })
  })
  const programs = (): Promise<number> => page.evaluate(() => (window as unknown as { readonly lit: { readonly programs: number } }).lit.programs)
  await game.open()
  const before = await programs()
  expect(before).toBeGreaterThan(20)
  await page.evaluate(async () => {
    const g = window.__strumyk!
    const pictures = async (): Promise<void> => { for (let n = 0; n < 3; n++) await new Promise(requestAnimationFrame) }
    const { x, y, z } = g.state().feet
    // Mud on wood, a deer, a raven, and at last the walls of the canyon.
    g.lookAt(x + 1, y + 0.2, z)
    g.plaster({ x: x + 1, y: y + 0.2, z }, { x: 0, y: 1, z: 0 }, 0.01)
    await pictures()
    g.summon('roeDeer')
    g.summonBirds('raven', 'over')
    g.advance(1)
    await pictures()
    g.teleport(-362, -2)
    g.advance(0.5)
    await pictures()
  })
  expect(await programs()).toBe(before)
})

test('the game starts where the browser refuses to start a worker', async ({ game }) => {
  await game.page.addInitScript(() => {
    window.Worker = class { constructor() { throw new DOMException('Not on this page', 'SecurityError') } } as unknown as typeof Worker
  })
  await game.open()
  expect((await game.state()).draw?.triangles ?? 0).toBeGreaterThan(100_000)
})
