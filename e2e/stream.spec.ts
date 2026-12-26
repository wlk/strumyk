import { expect, test } from './game'

test.beforeEach(async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast')
})

test('a stick dropped into the stream drifts away with the water', async ({ game }) => {
  const id = await game.page.evaluate(() => {
    const g = window.__strumyk!
    const stick = g.items().filter((i) => i.kind === 'stick').sort((a, b) => a.mass - b.mass)[0]!
    const water = g.water(20, 0)
    g.moveItem(stick.id, 20, (water.surface ?? water.bed) + 0.25, water.z)
    return stick.id
  })
  await game.advance(6)
  expect((await game.item(id)).x).toBeGreaterThan(20.8)
})

test('a dam of rocks holds the water back until it flows over', async ({ game }) => {
  const levels = await game.page.evaluate(() => {
    const g = window.__strumyk!
    const x = 20
    const before = g.water(x - 0.8, 0).depth
    const rocks = g.items().filter((i) => i.kind === 'rock' && i.mass > 9 && i.mass < 19).slice(0, 26)
    rocks.forEach((rock, n) => {
      const layer = Math.floor(n / 9)
      const d = ((n % 9) - 4) * 0.2 + (layer % 2) * 0.09
      g.moveItem(rock.id, x + (layer % 2) * 0.05, g.water(x, d).bed + 0.15 + layer * 0.24, g.zAt(x, d))
    })
    g.advance(6)
    const early = g.water(x - 0.8, 0)
    g.advance(24)
    return { before, early: early.depth, after: g.water(x - 0.8, 0).depth, below: g.water(x + 2, 0).depth }
  })
  expect(levels.before).toBeGreaterThan(0.02)
  expect(levels.after).toBeGreaterThan(levels.before * 1.6)
  expect(levels.below, 'water still gets past the dam').toBeGreaterThan(0.004)
})
