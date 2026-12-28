import { expect, test } from './game'

/** The bank of deep mud at 82.5 m: from here one walks along it. */
const MIRE = { x: 81, distance: -1.5 } as const
/** Shallow running water. */
const FORD = { x: 66, distance: 0 } as const

test('boots come out of deep mud brown, leave prints on a trunk, and the stream washes them', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  const { page } = game
  const dirt = async () => (await game.state()).dirt
  /** With the real key, always so far from the middle of the stream, which winds. */
  const walkAlong = async ({ x, distance }: { readonly x: number; readonly distance: number }, seconds: number) => {
    await page.evaluate(([at, away]) => { window.__strumyk!.teleport(at!, away!); window.__strumyk!.advance(0.3) }, [x, distance])
    await page.keyboard.down('KeyW')
    await page.evaluate(([away, time]) => {
      const api = window.__strumyk!
      for (let t = 0; t < time!; t += 0.25) {
        const { feet } = api.state()
        api.look(Math.atan2(-0.8, feet.z - api.zAt(feet.x + 0.8, away!)), -0.4)
        api.advance(0.25)
      }
    }, [distance, seconds])
    await page.keyboard.up('KeyW')
  }
  const before = await dirt()
  await walkAlong(MIRE, 1.6)
  await game.advance(1)
  expect((await dirt()).boots).toBeGreaterThan(before.boots + 0.15)

  // Every step leaves some of it on the bark.
  await page.evaluate(() => {
    const api = window.__strumyk!
    api.standOn(76.2, 8.5)
    api.advance(0.4)
    const { feet } = api.state()
    api.look(Math.atan2(feet.x - 82.3, feet.z - 12.2), -0.4)
  })
  await page.keyboard.down('KeyW')
  await game.advance(0.9)
  await page.keyboard.up('KeyW')
  const prints = await page.evaluate(() => window.__strumyk!.marks().filter(({ on, mud }) => on !== null && mud > 0.1))
  expect(prints.length).toBeGreaterThan(1)

  // Long enough for clean boots, wherever the first step went on a busy computer.
  await walkAlong(FORD, 8)
  await game.advance(2)
  const after = await dirt()
  expect(after.boots).toBeLessThan(before.boots - 0.15)
  expect(after.soaked).toBeGreaterThan(0.02)
})
