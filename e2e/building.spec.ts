import { expect, test } from './game'

test.beforeEach(async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&shovel=2')
})

test('a stick can be stood up with a key, and is there again after a reload', async ({ game }) => {
  const id = await game.presentItem('stick')
  await game.page.keyboard.press('KeyE')
  await expect(game.page.getByTestId('hand')).toHaveAttribute('data-kind', 'stick')
  await game.advance(1)
  await game.page.evaluate(() => { const g = window.__strumyk!; g.look(g.state().yaw, -0.9); g.advance(0.1) })
  await expect(game.page.getByTestId('hand-keys')).toContainText('stand')
  await game.page.keyboard.press('KeyV')
  const standing = () => game.page.evaluate(() => window.__strumyk!.built().standing)
  await expect.poll(standing).toContain(id)
  const before = await game.item(id)
  // The walk is saved when the page is left.
  await game.page.reload()
  await game.started()
  expect(await standing()).toContain(id)
  const after = await game.item(id)
  expect(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z)).toBeLessThan(0.02)
})

test('soil from the shovel sticks to a trunk and is drawn there', async ({ game }) => {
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
  await game.page.keyboard.press('KeyE')
  await expect(game.page.getByTestId('hand')).toHaveAttribute('data-kind', 'shovel')
  await game.openGround()
  await game.page.evaluate(() => { const g = window.__strumyk!; g.look(-Math.PI / 2, -0.85); g.advance(0.05) })
  await game.hold('KeyF', 1600)
  await expect.poll(async () => (await game.state()).backpack.soil).toBeGreaterThan(0.02)
  // The body comes up again after digging.
  await game.advance(1.5)
  await game.faceTree(1.3)
  await game.page.evaluate(() => { const g = window.__strumyk!; g.look(g.state().yaw, -0.35); g.advance(0.1) })
  await expect(game.page.getByTestId('hand-keys')).toContainText('plaster')
  await game.page.keyboard.press('KeyG')
  await expect.poll(() => game.page.evaluate(() => window.__strumyk!.built().lumps.length)).toBe(1)
  await expect.poll(() => game.page.evaluate(() => window.__strumyk!.mudDrawn())).toBeGreaterThan(100)
  // A tap during a stroke is not a new one.
  await game.advance(1.2)
  await game.page.keyboard.press('KeyF')
  await expect.poll(() => game.page.evaluate(() => window.__strumyk!.built().lumps.length)).toBe(0)
  await expect.poll(() => game.page.evaluate(() => window.__strumyk!.mudDrawn())).toBe(0)
})
