import { expect, test, type GamePage } from './game'

/** Walk up to the shovel, wherever it was left this time, and take it. */
const takeShovel = async (game: GamePage): Promise<void> => {
  await game.page.evaluate(() => {
    const g = window.__strumyk!
    const shovel = g.items().find((i) => i.id === g.state().shovelId)!
    const side = [0, 1, 2, 3, 4, 5].map((n) => (n * Math.PI) / 3).find((angle) =>
      g.trees().every((t) => Math.hypot(t.x - shovel.x - Math.cos(angle) * 1.2, t.z - shovel.z - Math.sin(angle) * 1.2) > 0.9))!
    g.standAt(shovel.x + Math.cos(side) * 1.2, shovel.z + Math.sin(side) * 1.2)
    g.advance(0.3)
    g.lookAt(shovel.x, shovel.y, shovel.z)
    g.advance(0.05)
  })
  await expect(game.page.getByTestId('prompt')).toContainText('Take the shovel')
  await game.page.keyboard.press('KeyE')
  await expect(game.page.getByTestId('hand')).toHaveAttribute('data-kind', 'shovel')
}

test.beforeEach(async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&shovel=2')
})

test('the shovel can be found, and digs a hole whose soil makes a heap', async ({ game }) => {
  await takeShovel(game)
  await expect(game.page.getByTestId('notice')).toContainText('You have a shovel')
  await game.openGround()
  await game.page.evaluate(() => { const g = window.__strumyk!; g.look(-Math.PI / 2, -0.85); g.advance(0.05) })
  await expect(game.page.getByTestId('hand-keys')).toContainText('dig')
  await expect(game.page.getByTestId('hand-keys')).toContainText('put down')
  const spot = (await game.state()).digSpot!
  await game.hold('KeyF', 1600)
  const change = (x: number, z: number) => game.page.evaluate(([px, pz]) => window.__strumyk!.dugAt(px!, pz!), [x, z] as const)
  // One stroke of the shovel is twelve centimetres deep. A busy computer finishes no second one in this time.
  await expect.poll(() => change(spot.x, spot.z)).toBeLessThan(-0.1)
  const { soil } = (await game.state()).backpack
  expect(soil).toBeGreaterThan(0.02)
  await expect(game.page.getByTestId('soil')).toContainText('Soil')

  await game.page.evaluate(() => { const g = window.__strumyk!; g.look(0, -0.85); g.advance(0.05) })
  const heap = (await game.state()).digSpot!
  await game.page.keyboard.press('KeyG')
  await expect.poll(() => change(heap.x, heap.z)).toBeGreaterThan(0.03)
  expect((await game.state()).backpack.soil).toBeLessThan(soil)
})

test('opening the settings stops digging, even if the key is let go there', async ({ game }) => {
  await takeShovel(game)
  await game.openGround()
  await game.page.evaluate(() => { const g = window.__strumyk!; g.look(-Math.PI / 2, -0.85); g.advance(0.05) })
  await game.page.keyboard.down('KeyF')
  await expect.poll(async () => (await game.state()).backpack.soil).toBeGreaterThan(0)
  await game.page.keyboard.press('Tab')
  await game.page.keyboard.up('KeyF')
  await game.advance(1)
  const { soil } = (await game.state()).backpack
  await game.advance(3)
  expect((await game.state()).backpack.soil).toBe(soil)
})

test('a dam of soil holds the stream back, and the stream wears it down again', async ({ game }) => {
  const levels = await game.page.evaluate(() => {
    const g = window.__strumyk!
    const x = 20
    const upstream = () => g.water(x - 1.2, 0).depth
    const before = upstream()
    for (let d = -1.5; d <= 1.5; d += 0.2) g.heap(x, d, 0.012)
    g.advance(12)
    const dammed = upstream()
    const height = () => Math.min(...Array.from({ length: 13 }, (_, i) => g.dugAt(x, g.zAt(x, (i - 6) * 0.1))))
    const top = height()
    g.advance(35)
    return { before, dammed, top, later: height() }
  })
  expect(levels.dammed).toBeGreaterThan(levels.before + 0.03)
  expect(levels.later, 'the overflow carries soil away').toBeLessThan(levels.top - 0.01)
})
