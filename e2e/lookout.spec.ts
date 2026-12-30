import { FakeXbox } from './controllers'
import { expect, test, type GamePage } from './game'
import { eyeHeight, goToSeat, untilSitting } from './seat'

/** Metres above the boots: the eyes of somebody who sits, and a camera that hangs over them. */
const HIGH = { sits: 1.5, above: 5 } as const

/** Somebody sits and does nothing until the camera has risen. */
const untilAbove = async (game: GamePage): Promise<void> => {
  await untilSitting(game, true)
  // Time alone is not enough: the figure with its head is made while pictures are drawn.
  await expect.poll(async () => {
    await game.advance(2)
    return (await game.state()).lookout.on
  }, { timeout: 30_000 }).toBe(true)
  await game.advance(9)
  await expect.poll(() => eyeHeight(game)).toBeGreaterThan(HIGH.above)
}
const untilBack = (game: GamePage): Promise<void> => expect.poll(() => eyeHeight(game), { timeout: 10_000 }).toBeLessThan(HIGH.sits)
const wholeFigure = (game: GamePage): Promise<boolean> => game.page.evaluate(() => window.__strumyk!.seenWhole())

test('somebody who sits and does nothing is seen from above, until a key is pressed', async ({ game }) => {
  const { page } = game
  await game.open()
  await goToSeat(game)
  await page.keyboard.press('KeyZ')
  await untilSitting(game, true)
  await expect(page.getByTestId('lookout')).toBeHidden()
  await untilAbove(game)
  await expect(page.getByTestId('lookout')).toBeVisible()
  await expect(page.getByTestId('lookout')).toContainText('go back to the game')
  expect(await wholeFigure(game)).toBe(true)

  // The key only brings the camera back.
  await page.keyboard.press('KeyW')
  await untilBack(game)
  await expect.poll(() => wholeFigure(game)).toBe(false)
  expect(await game.state()).toMatchObject({ sitting: true, playing: true })
  await expect(page.getByTestId('lookout')).toBeHidden()

  await page.keyboard.down('KeyW')
  await untilSitting(game, false)
  await page.keyboard.up('KeyW')
})

test('a click, Escape and Tab bring the camera back as well, and open nothing', async ({ game }) => {
  const { page } = game
  await game.open()
  await goToSeat(game)
  await page.keyboard.press('KeyZ')
  // The place of the first thing in the bar, too, which nobody can see from above.
  const bar = (await page.getByTestId('slot-1').boundingBox())!
  for (const act of [() => page.mouse.click(400, 300), () => page.mouse.click(bar.x + bar.width / 2, bar.y + bar.height / 2), () => page.keyboard.press('Escape'), () => page.keyboard.press('Tab')]) {
    await untilAbove(game)
    await act()
    await untilBack(game)
    expect(await game.state()).toMatchObject({ sitting: true, playing: true })
  }
  // The keys still reach the game.
  await page.keyboard.press('KeyI')
  expect((await game.state()).playing).toBe(false)
})

test('a button of a controller brings the camera back', async ({ game }) => {
  const pad = new FakeXbox(game.page)
  await pad.plugIn()
  await game.open()
  await goToSeat(game)
  await pad.press('lb')
  await pad.press('lookStick')
  await untilAbove(game)
  await expect(game.page.getByTestId('lookout').getByText('any button')).toBeVisible()
  await pad.press('a')
  await untilBack(game)
  expect(await game.state()).toMatchObject({ sitting: true, playing: true })
})
