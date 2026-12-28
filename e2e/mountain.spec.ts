import { fromTop, MOUNTAIN } from '../src/world/land/mountain'
import { expect, test } from './game'

test.beforeEach(async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
})

test('kicks send a rock from the top of the mountain down its slope', async ({ game }) => {
  const { page } = game
  await page.evaluate(({ x, z }) => { const g = window.__strumyk!; g.standAt(x, z); g.advance(2) }, MOUNTAIN)
  await expect(page.getByTestId('map-caption')).toHaveText('Found: Rocky top')
  const rocks = (await page.evaluate(() => window.__strumyk!.items().filter((item) => item.kind === 'rock' && item.mass > 3 && item.mass < 9)))
    .filter(({ x, z }) => fromTop(x, z) < 7)
  expect(rocks.length).toBeGreaterThan(3)
  // The closest one to the edge: nothing lies in its way.
  const { id, y: before } = rocks.toSorted((a, b) => fromTop(b.x, b.z) - fromTop(a.x, a.z))[0]!
  for (let kick = 0; kick < 6; kick++) {
    const { x, z, y } = await game.item(id)
    if (y < before - 1) break
    await page.evaluate(([rx, ry, rz, mx, mz]) => {
      const g = window.__strumyk!
      const away = Math.hypot(rx - mx, rz - mz)
      g.standAt(rx - ((rx - mx) / away) * 0.75, rz - ((rz - mz) / away) * 0.75)
      g.lookAt(rx, ry, rz)
      g.advance(0.4)
    }, [x, y, z, MOUNTAIN.x, MOUNTAIN.z] as const)
    await page.keyboard.press('KeyF')
    await game.advance(3)
  }
  await game.advance(6)
  expect((await game.item(id)).y).toBeLessThan(before - 4)
})

test('one can walk out of the valley', async ({ game }) => {
  const { page } = game
  await page.evaluate(() => { const g = window.__strumyk!; g.teleport(226, 6); g.look(Math.PI, 0); g.advance(0.3) })
  const { feet: from } = await game.state()
  await page.keyboard.down('KeyW')
  await game.advance(12)
  await page.keyboard.up('KeyW')
  const { feet } = await game.state()
  expect(feet.z - from.z).toBeGreaterThan(15)
})
