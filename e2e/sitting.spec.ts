import { FakeSteamController, FakeXbox } from './controllers'
import { expect, test } from './game'
import { eyeHeight, goToBank, goToJetty, goToSeat, untilSitting } from './seat'

/** Seconds until the forest has got used to somebody who sits, and a little more. */
const USED_TO = 17
/** What can be done here. A tree may be in reach as well: the seat comes last. */
const hint = 'prompt'

test('Z sits down on a trunk, with the forest in front, and a step stands up again', async ({ game }) => {
  const { page } = game
  await game.open()
  await goToSeat(game)
  await expect(page.getByTestId(hint)).toHaveText(/Z Sit down$/)
  const [before, standing] = [await game.state(), await eyeHeight(game)]
  await page.keyboard.press('KeyZ')
  await untilSitting(game, true)
  await expect(page.getByTestId(hint)).toHaveText('')
  // The seat is behind the player now, who came to it at a slant, and the view went along.
  await expect.poll(async () => Math.cos((await game.state()).yaw - before.yaw), { timeout: 10_000 }).toBeLessThan(-0.4)
  await expect.poll(() => eyeHeight(game), { timeout: 10_000 }).toBeLessThan(standing - 0.15)
  await game.advance(USED_TO)
  expect((await game.state()).stillness).toBe(1)

  // By now the camera may hang over them: the first key would only bring it back.
  await page.keyboard.press('KeyQ')
  await page.keyboard.down('KeyW')
  await untilSitting(game, false)
  await page.keyboard.up('KeyW')
  await expect.poll(() => eyeHeight(game), { timeout: 10_000 }).toBeGreaterThan(standing - 0.08)
  await game.advance(2)
  expect((await game.state()).stillness).toBe(0)
})

test('Z sits down at the end of the jetty, with the lake ahead', async ({ game }) => {
  await game.open()
  await goToJetty(game)
  await expect(game.page.getByTestId(hint)).toHaveText(/Z Sit down$/)
  const [{ yaw }, standing] = [await game.state(), (await game.state()).camera!.y]
  await game.page.keyboard.press('KeyZ')
  await untilSitting(game, true)
  await expect.poll(async () => (await game.state()).camera!.y, { timeout: 10_000 }).toBeLessThan(standing - 0.7)
  // The lake was ahead before, and still is.
  expect(Math.cos((await game.state()).yaw - yaw)).toBeGreaterThan(0.99)
  await game.page.keyboard.press('KeyZ')
  await untilSitting(game, false)
  await expect.poll(async () => (await game.state()).camera!.y, { timeout: 10_000 }).toBeGreaterThan(standing - 0.05)
})

test('the bank is a seat for whoever looks at the ground there, and not for whoever looks across the water', async ({ game }) => {
  await game.open()
  await goToBank(game, -0.1)
  await expect(game.page.getByTestId(hint)).not.toContainText('Sit down')
  await goToBank(game, -0.6)
  await expect(game.page.getByTestId(hint)).toHaveText(/Z Sit down$/)
  await game.page.keyboard.press('KeyZ')
  await untilSitting(game, true)
  await expect.poll(() => eyeHeight(game), { timeout: 10_000 }).toBeLessThan(1.1)
  await game.page.keyboard.press('Space')
  await untilSitting(game, false)
})

test('Z does nothing where there is no seat', async ({ game }) => {
  await game.open()
  await game.openGround()
  await expect(game.page.getByTestId(hint)).not.toContainText('Sit down')
  await game.page.keyboard.press('KeyZ')
  await game.advance(1)
  expect((await game.state()).sitting).toBe(false)
})

test('a click of the right stick sits down and stands up again', async ({ game }) => {
  const pad = new FakeXbox(game.page)
  await pad.plugIn()
  await game.open()
  await goToSeat(game)
  // The first button only says that there is a controller in the hands.
  await pad.press('lb')
  await expect(game.page.getByTestId(hint)).toHaveText(/Right stick Sit down$/)
  await pad.press('lookStick')
  await untilSitting(game, true)
  await game.advance(2)
  await pad.press('lookStick')
  await untilSitting(game, false)
})

test('a click of the right pad of a Steam Controller does the same', async ({ game }) => {
  const steam = new FakeSteamController(game.page)
  await steam.plugIn(true)
  await game.open()
  await goToSeat(game)
  await steam.switchOn()
  await steam.fingers({ down: ['lb'] })
  await steam.fingers({})
  await expect(game.page.getByTestId(hint)).toHaveText(/Right pad Sit down$/)
  await steam.fingers({ down: ['rightPadTouch', 'rightPadClick'] })
  await steam.fingers({})
  await untilSitting(game, true)
})
