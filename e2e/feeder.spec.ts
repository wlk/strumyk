import { FEEDER, HIDE } from '../src/world/feeder'
import { placeIn } from '../src/world/site'
import { expect, test } from './game'
import { untilSitting } from './seat'

/** Between the bench and the screen of the hide, where somebody stands who has just come in, metres. */
const INSIDE = placeIn(HIDE, 0.2, 0.55)
/** The view from the hide to the feeder, radians. */
const TOWARD = Math.atan2(HIDE.x - FEEDER.x, HIDE.z - FEEDER.z)
/** So far from the middle of the feeder stands who eats out of the tray, metres. */
const AT_TRAY = 2.2

test('who sits down in the hide looks at the feeder, and sees deer eat out of it', async ({ game }) => {
  const { page } = game
  await game.open('&season=lateAutumn&weather=overcast')
  await page.evaluate(([[x, z], yaw]) => {
    const g = window.__strumyk!
    g.standAt(x, z)
    g.look(yaw + 2.5, -0.5)
    g.advance(1.2)
  }, [INSIDE, TOWARD] as const)
  await expect(page.getByTestId('map-caption')).toHaveText('Found: Deer feeder')
  await expect(page.getByTestId('prompt')).toHaveText(/Z Sit down$/)
  await page.keyboard.press('KeyZ')
  await untilSitting(game, true)
  await expect.poll(async () => Math.cos((await game.state()).yaw - TOWARD), { timeout: 10_000 }).toBeGreaterThan(0.98)

  // Some only pass by: the next ones are called until somebody is hungry.
  const guest = await page.evaluate(() => {
    const g = window.__strumyk!
    const eating = () => g.animals().find(({ action, look }) => action === 'feed' && look.startsWith('roe'))
    for (let n = 0; n < 12 && !eating(); n++) {
      g.summon('roeDeer')
      for (let t = 0; t < 60 && !eating(); t++) g.advance(1)
    }
    return eating() ?? null
  })
  expect(guest).not.toBeNull()
  expect(Math.hypot(guest!.x - FEEDER.x, guest!.z - FEEDER.z)).toBeLessThan(AT_TRAY)
  // It can be drawn that way: errors of the picture fail the test.
  await page.waitForTimeout(500)
  expect((await game.state()).sitting).toBe(true)
})

test('nobody walks through the feeder, and it is drawn with every quality', async ({ game }) => {
  const { page } = game
  await game.open('&season=winter&weather=clear')
  for (const quality of ['low', 'high'] as const) {
    await page.evaluate((value) => window.__strumyk!.set({ quality: value }), quality)
    await expect.poll(async () => (await game.state()).draw?.calls ?? 0).toBeGreaterThan(0)
    const [x, z] = placeIn(FEEDER, 0, -2)
    await page.evaluate(([px, pz, yaw]) => { const g = window.__strumyk!; g.standAt(px, pz); g.look(yaw, -0.1); g.advance(0.3) }, [x, z, Math.atan2(x - FEEDER.x, z - FEEDER.z)] as const)
    await page.keyboard.down('KeyW')
    await game.advance(2)
    await page.keyboard.up('KeyW')
    const { feet } = await game.state()
    expect(Math.hypot(feet.x - FEEDER.x, feet.z - FEEDER.z)).toBeGreaterThan(0.5)
  }
})
