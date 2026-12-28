import { expect, test, type GamePage } from './game'
import { besideIce, iceAt, iceStrengthAt } from './ice'

const marks = (game: GamePage) => game.page.evaluate(() => window.__strumyk!.marks())

/** No ice takes more kicks than this, and one more for a boot that came down beside the last one. */
const MOST_KICKS = 6

test('kicking the frozen stream cracks the ice, and after some kicks breaks it', async ({ game }) => {
  await game.open('&season=winter&weather=snow&effectsOn=true')
  const spot = await besideIce(game)
  expect(await iceAt(game, spot)).toBeGreaterThan(0.5)
  const whole = await iceStrengthAt(game, spot)

  await game.page.keyboard.press('KeyF')
  await expect.poll(() => game.particles('ice')).toBeGreaterThan(0)
  // Cracked ice takes less than it did.
  await expect.poll(() => iceStrengthAt(game, spot)).toBeLessThan(whole)
  let kicks = 1
  for (; kicks <= MOST_KICKS && await iceAt(game, spot) > 0.3; kicks++) {
    await game.page.keyboard.press('KeyX')
    await game.advance(0.7)
  }
  expect(await iceAt(game, spot)).toBeLessThan(0.3)
})

test('thick ice carries whoever walks out onto it, and stays whole', async ({ game }) => {
  // With sound: steps on ice have a sound of their own.
  await game.open('&season=winter&weather=snow&effectsOn=true')
  const spot = await besideIce(game)
  const whole = await iceStrengthAt(game, spot)
  expect((await game.state()).onIce).toBe(false)
  await game.page.keyboard.down('KeyW')
  await expect.poll(async () => (await game.state()).onIce).toBe(true)
  await game.page.keyboard.up('KeyW')
  await game.advance(0.5)
  const { onIce, feet, fromStream } = await game.state()
  expect(onIce).toBe(true)
  // Dry feet: on the ice, not under it.
  const { surface } = await game.page.evaluate(([x, distance]) => window.__strumyk!.water(x, distance), [feet.x, fromStream] as const)
  expect(feet.y).toBeGreaterThan(surface! - 0.01)
  expect(await iceAt(game, feet)).toBeGreaterThan(0.6)
  expect(await iceStrengthAt(game, spot)).toBeGreaterThanOrEqual(whole)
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
