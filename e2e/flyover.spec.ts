import { FakeXbox } from './controllers'
import { expect, test } from './game'

/** Without `walk=alone`: here the player chooses how to begin. */
const START_PAGE = '/?test=1&quality=low'

const flight = (page: import('@playwright/test').Page) => page.evaluate(() => window.__strumyk!.state().flight)
const aloft = (page: import('@playwright/test').Page) =>
  page.waitForFunction(() => (window.__strumyk?.ready ? window.__strumyk.state().flight?.seconds ?? 0 : 0) > 0, undefined, { timeout: 30_000 })

test.describe('the flight over the forest', () => {
  test('begins with a button before the walk, over the lake, and names what it shows', async ({ game, page }) => {
    await page.goto(START_PAGE)
    await page.getByTestId('start-demo').click()
    await aloft(page)
    await expect(page.getByTestId('flight')).toBeVisible()
    await expect(page.getByTestId('start')).toBeHidden()
    const before = await game.state()
    expect(before.playing).toBe(false)
    // The camera is over the lake, at the lower end of the stream. The player waits where the walk begins.
    expect(before.camera!.x).toBeGreaterThan(600)
    expect(Math.abs(before.feet.x - 9.3)).toBeLessThan(0.5)
    expect(before.camera!.y - before.feet.y).toBeLessThan(0)
    // Somebody is beside its way already.
    expect(await page.evaluate(() => window.__strumyk!.animals().filter(({ x }) => x > 540).length)).toBeGreaterThan(0)
    await game.advance(9)
    const after = await game.state()
    expect(after.flight!.seconds).toBeGreaterThan(before.flight!.seconds + 8)
    expect(after.camera!.x).toBeLessThan(before.camera!.x - 25)
    expect(Math.abs(after.feet.x - before.feet.x)).toBeLessThan(0.01)
    expect(after.discovered).toEqual(before.discovered)
    // Ten seconds after its beginning the camera has turned to the first place on its way. Asked in one go, because
    // the flight goes on between two questions.
    const shown = await page.evaluate(async () => {
      const g = window.__strumyk!
      g.skipFlight(10)
      g.advance(0.2)
      for (let picture = 0; picture < 2; picture++) await new Promise(requestAnimationFrame)
      return { place: g.state().flight!.place, words: document.querySelector('[data-testid=flight-place]')!.textContent }
    })
    expect(shown).toEqual({ place: 'Fallen giant', words: 'Fallen giant' })
  })

  test('ends with any key, and the walk can begin', async ({ game, page }) => {
    await page.goto(START_PAGE)
    await page.getByTestId('start-demo').click()
    await aloft(page)
    await page.keyboard.press('Space')
    await expect(page.getByTestId('start-alone')).toBeVisible()
    await expect(page.getByTestId('flight')).toBeHidden()
    expect(await flight(page)).toBeNull()
    await page.getByTestId('start-alone').click()
    await game.started()
    const { camera, feet } = await game.state()
    expect(Math.hypot(camera!.x - feet.x, camera!.z - feet.z)).toBeLessThan(1)
    // The forest is alive again where the player stands: a step forward is a step.
    await game.hold('KeyW', 600)
    expect(Math.hypot((await game.state()).feet.x - feet.x, (await game.state()).feet.z - feet.z)).toBeGreaterThan(0.3)
  })

  test('ends with a click, which begins no walk and moves nobody', async ({ game, page }) => {
    await page.goto(START_PAGE)
    await page.getByTestId('start-demo').click()
    await aloft(page)
    const { feet } = await game.state()
    // Keys of the browser are not for the flight: the full screen may be asked for while it goes on.
    await page.keyboard.press('Shift')
    await page.keyboard.press('F8')
    await game.advance(0.5)
    expect(await flight(page)).not.toBeNull()
    await page.mouse.click(500, 320)
    await expect(page.getByTestId('start-alone')).toBeVisible()
    const after = await game.state()
    expect(after.playing).toBe(false)
    expect(after.flight).toBeNull()
    expect(Math.hypot(after.feet.x - feet.x, after.feet.z - feet.z)).toBeLessThan(0.01)
    // And it can be watched again.
    await page.getByTestId('start-demo').click()
    await aloft(page)
    expect((await game.state()).camera!.x).toBeGreaterThan(600)
  })

  test('ends with a button of a controller', async ({ game, page }) => {
    const pad = new FakeXbox(page)
    await pad.plugIn()
    await page.goto(START_PAGE)
    await page.getByTestId('start-demo').click()
    await aloft(page)
    await expect(page.getByTestId('flight')).toContainText('Press any key or click to end the flight')
    await pad.press('b')
    await expect(page.getByTestId('start-alone')).toBeVisible()
    await expect(page.getByTestId('flight')).toBeHidden()
    const { playing, flight: flying } = await game.state()
    expect(playing).toBe(false)
    expect(flying).toBeNull()
  })

  test('turns round at the spring, and over the lake, and goes on without end', async ({ game, page }) => {
    await page.goto(`${START_PAGE}&walk=demo`)
    await aloft(page)
    const { round } = (await flight(page))!
    /** Lets the camera fly from so many seconds before the middle or the end of a round until as many after it. */
    const pass = async (at: number): Promise<readonly [before: number, there: number, after: number]> => {
      await page.evaluate((seconds) => window.__strumyk!.skipFlight(seconds), at - 14)
      await game.advance(0.2)
      const before = (await game.state()).camera!.x
      await game.advance(13)
      const there = (await game.state()).camera!.x
      await game.advance(18)
      return [before, there, (await game.state()).camera!.x]
    }
    const spring = await pass(round / 2)
    expect(spring[1]).toBeLessThan(-440)
    expect(spring[0]).toBeGreaterThan(spring[1] + 5)
    expect(spring[2]).toBeGreaterThan(spring[1] + 5)
    const lake = await pass(round)
    expect(lake[1]).toBeGreaterThan(640)
    expect(lake[0]).toBeLessThan(lake[1] - 5)
    expect(lake[2]).toBeLessThan(lake[1] - 5)
    // Nobody has asked for an end.
    expect((await flight(page))!.seconds).toBeGreaterThan(round)
    await expect(page.getByTestId('flight')).toBeVisible()
    await expect(page.getByTestId('start-demo')).toBeHidden()
  })
})
