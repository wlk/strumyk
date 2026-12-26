import { expect, test } from './game'

/** One spot in every kind of place, from the source to the lake: x and distance from the stream. */
const SPOTS = [[-458, 3], [-390, 3], [-290, 4], [-215, 6], [-110, 3], [130, 7], [220, 5], [308, 2.5], [390, 4], [480, 5], [560, 6], [630, -10]] as const

test.describe('the long stream', () => {
  test('every place from the source to the lake is there', async ({ game }) => {
    await game.open()
    for (const [x, distance] of SPOTS) {
      const seen = await game.page.evaluate(async ([at, d]) => {
        const g = window.__strumyk!
        g.teleport(at, d)
        g.look(d > 0 ? 0.5 : Math.PI - 0.5, -0.2)
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
        const { feet, draw } = g.state()
        return { x: feet.x, y: feet.y, triangles: draw?.triangles ?? 0, water: g.water(at, 0).surface }
      }, [x, distance] as const)
      expect(Math.abs(seen.x - x), `stands at ${x}`).toBeLessThan(1.5)
      expect(seen.triangles, `something to see at ${x}`).toBeGreaterThan(100_000)
      expect(Number.isFinite(seen.y)).toBe(true)
    }
  })

  test('walking against a small log rolls it away', async ({ game }) => {
    await game.open()
    await game.openGround()
    const id = await game.page.evaluate(() => {
      const g = window.__strumyk!
      const { feet } = g.state()
      const log = g.items().filter(({ kind }) => kind === 'log').sort((a, b) => a.mass - b.mass)[0]!
      g.moveItem(log.id, feet.x + 1.4, feet.y + 0.3, feet.z)
      g.advance(1.5)
      return log.id
    })
    const before = await game.item(id)
    await game.hold('KeyW', 1500)
    const after = await game.item(id)
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.25)
  })
})
