import type { Page } from '@playwright/test'
import { FakeXbox } from './controllers'
import { expect, test } from './game'

/** An address that somebody has sent. Nobody else is in the room as long as every test has one of its own: they run at the same time. */
const invitationTo = (room: string): string => `/?room=${room}&test=1&quality=low&season=lateAutumn&weather=overcast&wind=0`
const RELAY = /\/rooms\//
/** The forest has to grow first. */
const GROWN = { timeout: 30_000 }

const closeTheWay = (page: Page): Promise<void> => page.routeWebSocket(RELAY, (socket) => socket.close())

test('an invitation leads into its room, and nothing is asked', async ({ game }) => {
  const { page } = game
  await page.goto(invitationTo('quiet-mossy-brook'))
  await game.started()
  expect((await game.state()).room).toMatchObject({ status: 'together', name: 'quiet-mossy-brook', problem: null })
  await expect(page.getByTestId('closed-door')).toBeHidden()
})

test('whoever is invited into a room that cannot be reached reads so before the walk, and can try again', async ({ game }) => {
  const { page } = game
  let reachable = false
  await page.routeWebSocket(RELAY, (socket) => { if (reachable) socket.connectToServer(); else socket.close() })
  await page.goto(invitationTo('late-foggy-alder'))
  const popup = page.getByTestId('closed-door')
  await expect(popup).toBeVisible(GROWN)
  await expect(page.getByTestId('loading')).toBeHidden()
  await expect(popup).toContainText('The rooms cannot be reached at the moment. You walk alone.')
  await expect(popup).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: 'test-results/invitation-closed-door.png' })

  // It does not fade like other messages, and nobody walks behind it.
  const waiting = await game.state()
  expect(waiting.playing).toBe(false)
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(5000)
  await page.keyboard.up('KeyW')
  await expect(popup).toBeVisible()
  const { feet } = await game.state()
  expect(Math.hypot(feet.x - waiting.feet.x, feet.z - waiting.feet.z)).toBeLessThan(0.01)

  // The way is open again: the same address leads into the room.
  reachable = true
  await Promise.all([page.waitForEvent('load'), page.getByTestId('door-again').click()])
  await game.started()
  await expect(popup).toBeHidden()
  expect((await game.state()).room).toMatchObject({ status: 'together', name: 'late-foggy-alder' })
})

test('behind a room that cannot be reached one can walk alone, with a click, the keys or a controller', async ({ game }) => {
  test.setTimeout(90_000)
  const { page } = game
  const alone = page.getByTestId('door-alone')
  const invited = async (): Promise<void> => {
    await page.goto(invitationTo('cold-silent-heron'))
    await expect(alone).toBeVisible(GROWN)
    await expect(page.getByTestId('loading')).toBeHidden()
  }
  const walksAlone = async (): Promise<void> => {
    await game.started()
    await expect(page.getByTestId('closed-door')).toBeHidden()
    expect((await game.state()).room).toMatchObject({ status: 'alone', problem: 'unreachable' })
  }
  await closeTheWay(page)
  await invited()
  await alone.click()
  await walksAlone()
  await expect(page.getByTestId('notice')).toContainText('settings and all keys')

  await invited()
  await expect(page.getByTestId('door-again')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(alone).toBeFocused()
  await page.keyboard.press('Enter')
  await walksAlone()

  const pad = new FakeXbox(page)
  await pad.plugIn()
  await invited()
  await pad.press('right')
  await expect(alone).toBeFocused()
  await pad.press('a')
  await walksAlone()
})
