import { expect, test } from './game'
import { pixelsOf } from './pixels'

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

test('below a steep bank the water shows its earth and not the sky behind it', async ({ page }) => {
  await page.keyboard.down('KeyC')
  await page.evaluate(() => {
    const g = window.__strumyk!
    g.teleport(4, 0)
    g.look(Math.PI / 2, -0.2)
    g.advance(1)
  })
  await page.waitForTimeout(500)
  // Nothing but water along the foot of the bank. Its waves had white flecks where the mirror image shows the sky through the earth.
  const pixels = await pixelsOf(page, { clip: { x: 400, y: 325, width: 100, height: 150 } })
  const pale = await pixels.evaluate((values) => values.filter((_, i) => i % 4 === 0 && Math.min(values[i]!, values[i + 1]!, values[i + 2]!) > 150).length / (values.length / 4))
  await page.keyboard.up('KeyC')
  expect(pale).toBeLessThan(0.01)
})
