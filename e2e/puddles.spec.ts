import { expect, test } from './game'

/** A hollow beside the stream that is under water after rain. */
const PUDDLE = { x: -0.8, z: -6.1 } as const

test('a jump in a puddle makes the water fly, wets the ground around and stirs up the mud', async ({ game }) => {
  await game.open('&season=autumn&weather=rain&intensity=0.6&wind=0')
  await game.page.evaluate(({ x, z }) => {
    const api = window.__strumyk!
    api.standAt(x, z)
    api.advance(1)
    api.look(0.6, -1)
  }, PUDDLE)
  const { feet } = await game.state()
  const marks = async () => (await game.wetMarks()).filter((mark) => Math.hypot(mark.x - feet.x, mark.z - feet.z) < 4)
  const mud = () => game.page.evaluate(({ x, z }) => window.__strumyk!.silt(x, z).here, PUDDLE)
  expect(await marks()).toHaveLength(0)
  await game.page.keyboard.press('Space', { delay: 60 })
  await expect.poll(() => game.particles('spray')).toBeGreaterThan(40)
  await expect.poll(async () => (await marks()).length).toBeGreaterThan(5)
  expect(await mud()).toBeGreaterThan(0.1)
})
