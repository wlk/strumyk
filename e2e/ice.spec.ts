import { expect, test, type GamePage } from './game'
import { besideIce, iceAt } from './ice'

const marks = (game: GamePage) => game.page.evaluate(() => window.__strumyk!.marks())

test('kicking the frozen stream breaks the ice', async ({ game }) => {
  await game.open('&season=winter&weather=snow')
  const spot = await besideIce(game)
  const before = await iceAt(game, spot)
  expect(before).toBeGreaterThan(0.5)

  await game.page.keyboard.press('KeyF')
  await expect.poll(() => game.particles('ice')).toBeGreaterThan(0)
  await expect.poll(() => iceAt(game, spot)).toBeLessThan(before)
  for (let i = 0; i < 4; i++) {
    await game.page.keyboard.press('KeyX')
    await game.advance(0.7)
  }
  expect(await iceAt(game, spot)).toBeLessThan(0.3)
})

test('boots leave marks in snow, left and right in turn', async ({ game }) => {
  await game.open('&season=winter&weather=clear')
  await game.openGround()
  const before = (await marks(game)).length
  await game.hold('KeyW', 2500)
  await expect.poll(async () => (await marks(game)).length).toBeGreaterThan(before + 2)
  // The feet come together at the end: only the steps in between take turns.
  const made = (await marks(game)).slice(before, before + 3)
  for (const mark of made) expect(mark.snow).toBeGreaterThan(0.5)
  for (const [i, mark] of made.slice(1).entries()) expect(mark.side).not.toBe(made[i]!.side)
})
