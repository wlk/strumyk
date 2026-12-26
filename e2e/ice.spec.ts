import { expect, test, type GamePage } from './game'

/** Stand on dry ground with ice in reach of a kick, and return where the boot will land. */
const besideIce = (game: GamePage) => game.page.evaluate(() => {
  const g = window.__strumyk!
  for (let x = 60; x < 100; x += 0.5) for (const side of [-1, 1]) for (let d = 0.8; d < 2.4; d += 0.1) {
    if (g.water(x, side * d).depth > 0.002) continue
    g.standAt(x, g.zAt(x, side * d))
    g.look(side > 0 ? 0 : Math.PI, -0.85)
    g.advance(0.05)
    const target = g.kickTarget()
    if (target?.type === 'ice') return target.position
  }
  throw new Error('no ice within reach of dry ground')
})
const iceAt = (game: GamePage, at: { readonly x: number; readonly z: number }) =>
  game.page.evaluate(({ x, z }) => window.__strumyk!.iceAt(x, z), at)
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
