import type { Page } from '@playwright/test'
import { FakeXbox } from './controllers'
import { expect, GamePage, test } from './game'

/** Without `walk=`: the player is asked how to begin. Rooms need the relay: the development server starts it, see tools/devRelay.ts. */
const ASKING = '/?test=1&quality=low&season=lateAutumn&weather=overcast&wind=0'
/** The forest has to grow first. */
const GROWN = { timeout: 30_000 }

const asked = async (page: Page, query = ''): Promise<void> => {
  await page.goto(`${ASKING}${query}`)
  await expect(page.getByTestId('start-alone')).toBeVisible(GROWN)
  await expect(page.getByTestId('loading')).toBeHidden()
}

test('the forest waits behind the question how to begin, and one click walks alone', async ({ game }) => {
  const { page } = game
  await asked(page, '&effectsOn=true')
  await expect(page.getByTestId('start-alone')).toHaveText(/Walk alone/)
  await expect(page.getByTestId('start-together')).toHaveText(/Walk together/)
  // Nothing of the walk yet: no keys to read, nothing in the hands, and W leads nowhere.
  await expect(page.getByTestId('hotbar')).toBeHidden()
  await expect(page.getByTestId('notice')).toBeEmpty()
  const waiting = await game.state()
  expect(waiting.playing).toBe(false)
  await game.hold('KeyW', 300)
  const still = await game.state()
  expect(Math.hypot(still.feet.x - waiting.feet.x, still.feet.z - waiting.feet.z)).toBeLessThan(0.01)
  // The forest itself does not wait.
  expect(still.time).toBeGreaterThan(waiting.time)

  await page.getByTestId('start-alone').click()
  await game.started()
  await expect(page.getByTestId('start')).toBeHidden()
  await expect(page.getByTestId('play')).toBeHidden()
  await expect(page.getByTestId('notice')).toContainText('settings and all keys')
  expect((await game.state()).room).toMatchObject({ status: 'alone', problem: null })
  expect(page.url()).not.toContain('room=')
  // The same click was what the browser wanted to see before it lets the game sound.
  await expect.poll(async () => (await game.state()).soundRunning).toBe(true)
  await game.hold('KeyW', 400)
  const { feet } = await game.state()
  expect(Math.hypot(feet.x - still.feet.x, feet.z - still.feet.z)).toBeGreaterThan(0.2)
})

test('one click walks together: a room opens, its address is shown, and who opens it is asked nothing', async ({ game, browser }) => {
  test.setTimeout(120_000)
  const { page } = game
  await asked(page)
  await page.getByTestId('start-together').click()
  await expect(page.getByTestId('start')).toBeHidden()
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it')
  await expect(page.getByTestId('room-address')).toBeInViewport({ ratio: 1 })
  const address = (await page.getByTestId('room-address').textContent())!
  expect(address).toMatch(/\?room=[a-z]+-[a-z]+-[a-z]+$/)
  // The walk waits while the address is passed on.
  expect(await game.state()).toMatchObject({ playing: false, room: { status: 'together', players: 1, isHost: true } })
  await expect(page.getByTestId('room-copy')).toBeVisible()

  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  await other.page.goto(`${address}&test=1&quality=low`)
  await other.started()
  await expect(other.page.getByTestId('start')).toBeHidden()
  await expect.poll(async () => (await other.state()).room?.status).toBe('together')
  await expect(page.getByTestId('room-current')).toContainText('2 of 4 walkers')

  // The keys are explained when the walk begins, not behind the settings.
  await page.getByTestId('play').click()
  await game.started()
  await expect(page.getByTestId('notice')).toContainText('settings and all keys')
  expect((await game.state()).companions).toHaveLength(1)
  expect(other.errors).toEqual([])
  await context.close()
})

test('the keyboard chooses as well: Enter walks alone, an arrow and Enter together', async ({ game }) => {
  const { page } = game
  await asked(page)
  await expect(page.getByTestId('start-alone')).toBeFocused()
  // A click into the forest takes the focus away. The keys still find the choices.
  await page.mouse.click(500, 120)
  await expect(page.getByTestId('start-alone')).not.toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('start-alone')).toBeFocused()
  await page.mouse.click(500, 120)
  await page.keyboard.press('Enter')
  await game.started()
  expect((await game.state()).room?.status).toBe('alone')

  await asked(page)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('start-together')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('start-alone')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('start-together')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it')
  // Enter once more is the walk: the settings open with their first button ready.
  await expect(page.getByTestId('play')).toBeFocused()
  await page.keyboard.press('Enter')
  await game.started()
  expect((await game.state()).room?.status).toBe('together')
})

test('whoever begins another walk in the settings is not asked again, but at the next visit', async ({ game }) => {
  const { page } = game
  await asked(page)
  await page.getByTestId('start-alone').click()
  await game.started()
  await game.menu()
  await page.getByTestId('walks').click()
  await Promise.all([page.waitForEvent('load'), page.getByTestId('walk-new').click()])
  await game.started()
  await expect(page.getByTestId('start')).toBeHidden()
  await expect(page.getByTestId('notice')).toContainText('settings and all keys')
  // That was said for one load only.
  await page.reload()
  await expect(page.getByTestId('start-alone')).toBeVisible(GROWN)
  expect((await game.state()).playing).toBe(false)
})

test('a controller chooses as well', async ({ game }) => {
  const { page } = game
  const pad = new FakeXbox(page)
  await pad.plugIn()
  await asked(page)
  await pad.press('right')
  await expect(page.getByTestId('start-together')).toBeFocused()
  await pad.press('left')
  await expect(page.getByTestId('start-alone')).toBeFocused()
  await pad.press('a')
  await game.started()
  await expect(page.getByTestId('start')).toBeHidden()
})

test('the address can answer: with walk=together the room opens by itself', async ({ game }) => {
  const { page } = game
  await page.goto(`${ASKING}&walk=together`)
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it', GROWN)
  await expect(page.getByTestId('start')).toBeHidden()
  // Loaded again, the address leads back into the room, and still nobody is asked.
  await page.reload()
  await game.started()
  await expect.poll(async () => (await game.state()).room?.status).toBe('together')
  await expect(page.getByTestId('start')).toBeHidden()
})

test('when the rooms cannot be reached, the reason stands where the address would be', async ({ game }) => {
  const { page } = game
  await page.routeWebSocket(/\/rooms\//, (socket) => socket.close())
  await asked(page)
  await page.getByTestId('start-together').click()
  await expect(page.getByTestId('room-status')).toContainText('You walk alone')
  await expect(page.getByTestId('room-status')).toBeInViewport({ ratio: 1 })
  await page.getByTestId('play').click()
  await game.started()
  expect((await game.state()).room?.status).toBe('alone')
  // The browser reports the closed connection itself.
  game.errors.splice(0)
})
