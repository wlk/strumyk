import type { Page } from '@playwright/test'
import { Fingers } from './fingers'
import { expect, GamePage, test, TEST_PAGE } from './game'
import { besideIce, iceAt } from './ice'
import { intoLeaves, leavesInMotion } from './leaves'
import { brightnessOf } from './pixels'
import { eyeHeight, goToSeat, untilSitting } from './seat'

const LOOK = '&season=lateAutumn&weather=overcast&wind=0&shovel=2'
/** Upright and lying, from the smallest phones to a tablet. */
const SCREENS = [[360, 640], [393, 659], [568, 320], [734, 343], [932, 430], [820, 1180]] as const
/** Without `touch-prop`: it takes the place of `touch-secondary`, and there is never both. */
const CONTROLS = [
  'stick', 'touch-menu', 'touch-backpack', 'touch-use', 'touch-primary', 'touch-secondary', 'touch-kick', 'touch-drop', 'touch-stow', 'touch-sit', 'touch-jump', 'touch-crouch',
  'hotbar', 'map', 'map-caption',
] as const

const at = (page: Page, across: number, down: number): readonly [number, number] => {
  const { width, height } = page.viewportSize()!
  return [width * across, height * down]
}
const distance = (a: { readonly x: number; readonly z: number }, b: { readonly x: number; readonly z: number }): number => Math.hypot(a.x - b.x, a.z - b.z)

const takeShovel = async (game: GamePage): Promise<void> => {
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
  await expect(game.page.getByTestId('touch-use')).toHaveText('Take')
  await game.page.getByTestId('touch-use').tap()
  await expect(game.page.getByTestId('hand')).toHaveAttribute('data-kind', 'shovel')
}

test('starts ready for fingers', async ({ game }) => {
  const { page } = game
  await page.goto(TEST_PAGE)
  await game.started()
  expect((await game.state()).settings.quality).toBe('low')
  await expect(page.getByTestId('touch')).toBeVisible()
  await expect(page.getByTestId('notice')).toContainText('Left thumb')
  // With the focus in a text field a phone would bring up its keyboard.
  await expect(page.getByTestId('keyboard')).not.toBeFocused()
  const picture = await page.locator('#view').screenshot()
  expect(picture.byteLength).toBeGreaterThan(60_000)
})

test('the left thumb walks and runs, the right one looks around at the same time', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  await game.openGround()
  const start = await game.state()
  const [x, y] = at(page, 0.2, 0.7)
  await fingers.down(1, x, y)
  await fingers.move(1, x, y - 50)
  await expect.poll(async () => (await game.state()).speed).toBeGreaterThan(1)
  const [lookX, lookY] = at(page, 0.7, 0.4)
  await fingers.down(2, lookX, lookY)
  await fingers.move(2, lookX - 60, lookY + 20)
  const turned = await game.state()
  expect(turned.yaw).toBeGreaterThan(start.yaw + 0.2)
  expect(turned.pitch).toBeLessThan(start.pitch - 0.05)
  expect(turned.speed).toBeGreaterThan(1)
  await fingers.up(2)
  await game.openGround()
  await fingers.move(1, x, y - 160)
  await expect(page.getByTestId('stick')).toHaveClass(/run/)
  await expect.poll(async () => (await game.state()).speed).toBeGreaterThan(2.6)
  await fingers.up(1)
  await expect.poll(async () => (await game.state()).speed).toBeLessThan(0.05)
  expect(distance((await game.state()).feet, start.feet)).toBeGreaterThan(0.5)
})

test('things are picked up, put away, taken again and thrown', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  await expect(page.getByTestId('touch-primary')).toBeHidden()
  const id = await game.presentItem('rock')
  await expect(page.getByTestId('touch-use')).toHaveText('Pick up')
  await page.getByTestId('touch-use').tap()
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
  await page.getByTestId('touch-stow').tap()
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', '')
  await page.getByTestId('slot-1').tap()
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
  await game.openGround()
  const { feet } = await game.state()
  await fingers.hold(1, 'touch-primary')
  await expect(page.getByTestId('power')).toBeVisible()
  await page.waitForTimeout(600)
  await fingers.up(1)
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', '')
  await game.advance(1.5)
  expect(distance(await game.item(id), feet)).toBeGreaterThan(2)
})

test('drags a branch while the button is held, and the same thumb turns the view', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  const id = await game.presentItem('branch')
  await expect(page.getByTestId('touch-use')).toHaveText('Hold to drag')
  const { x, y } = await fingers.hold(1, 'touch-use')
  expect((await game.state()).hands).toMatchObject({ mode: 'dragging', itemId: id })
  const from = await game.item(id)
  const { yaw } = await game.state()
  const [walkX, walkY] = at(page, 0.2, 0.7)
  await fingers.down(2, walkX, walkY)
  await fingers.move(2, walkX, walkY + 50)
  await expect.poll(async () => distance(await game.item(id), from), { timeout: 10_000 }).toBeGreaterThan(0.6)
  await fingers.move(1, x - 20, y)
  expect((await game.state()).yaw).toBeGreaterThan(yaw + 0.05)
  expect((await game.state()).hands.mode).toBe('dragging')
  await fingers.up(1)
  expect((await game.state()).hands.mode).toBe('empty')
  await fingers.up(2)
})

test('pushes a rock while the button is held, and the same thumb says where to', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  await game.openGround()
  const id = await page.evaluate(() => {
    const g = window.__strumyk!
    const { feet } = g.state()
    const rock = g.items().filter(({ kind, mass }) => kind === 'rock' && mass > 8 && mass < 16)[0]!
    g.moveItem(rock.id, feet.x + 0.75, feet.y + 0.3, feet.z)
    g.advance(1.5)
    const { x, y, z } = g.items().find((item) => item.id === rock.id)!
    g.lookAt(x, y, z)
    g.advance(0.1)
    return rock.id
  })
  const from = await game.item(id)
  await expect(page.getByTestId('touch-kick')).toHaveText('Kick / push')
  const { x, y } = await fingers.hold(1, 'touch-kick')
  await game.advance(2)
  expect(distance(await game.item(id), from)).toBeGreaterThan(0.3)
  const { yaw } = await game.state()
  await fingers.move(1, x - 30, y)
  expect((await game.state()).yaw).toBeGreaterThan(yaw + 0.05)
  await fingers.up(1)
  await game.advance(1)
  const left = await game.item(id)
  await game.advance(1)
  expect(distance(await game.item(id), left)).toBeLessThan(0.05)
})

test('digs while the button is held, and the same thumb turns the view', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  await takeShovel(game)
  await game.openGround()
  await page.evaluate(() => { const g = window.__strumyk!; g.look(-Math.PI / 2, -0.85); g.advance(0.05) })
  const { x, y } = await fingers.hold(1, 'touch-primary')
  await expect.poll(async () => (await game.state()).backpack.soil).toBeGreaterThan(0.02)
  const { yaw } = await game.state()
  await fingers.move(1, x - 40, y)
  expect((await game.state()).yaw).toBeGreaterThan(yaw + 0.1)
  await fingers.up(1)
  await game.advance(1)
  const { soil } = (await game.state()).backpack
  await game.advance(2)
  expect((await game.state()).backpack.soil).toBe(soil)
  await page.getByTestId('touch-secondary').tap()
  await expect.poll(async () => (await game.state()).backpack.soil).toBeLessThan(soil)
})

test('kicks the ice open, with empty and with full hands', async ({ game }) => {
  const { page } = game
  const kick = page.getByTestId('touch-kick')
  await game.open('&season=winter&weather=snow&shovel=2')
  await game.openGround()
  await expect(kick).toBeHidden()
  await game.presentItem('rock')
  await page.getByTestId('touch-use').tap()
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
  const spot = await besideIce(game)
  const before = await iceAt(game, spot)
  await kick.tap()
  await expect.poll(() => iceAt(game, spot)).toBeLessThan(before)
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
  await page.getByTestId('touch-stow').tap()
  await game.advance(0.7)
  const cracked = await iceAt(game, spot)
  await kick.tap()
  await expect.poll(() => iceAt(game, spot)).toBeLessThan(cracked)
})

test('kicks fallen leaves, where there are any', async ({ game }) => {
  const kick = game.page.getByTestId('touch-kick')
  await game.open(LOOK)
  await intoLeaves(game)
  await expect(kick).toHaveText('Kick')
  await kick.tap()
  await expect.poll(() => leavesInMotion(game), { intervals: [30] }).toBeGreaterThan(8)
  // In the stream lie no leaves that a boot could reach, but logs do: a place without any.
  await game.page.evaluate(() => {
    const g = window.__strumyk!
    const items = g.items()
    g.teleport(Array.from({ length: 80 }, (_, i) => 54 + i * 0.5).find((x) => items.every((item) => Math.hypot(item.x - x, item.z - g.zAt(x, 0)) > 2.5))!, 0)
  })
  await expect(kick).toBeHidden()
})

test('jumps and crouches', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.openGround()
  const { y } = (await game.state()).feet
  await page.getByTestId('touch-jump').tap()
  await expect.poll(async () => (await game.state()).feet.y, { intervals: [30] }).toBeGreaterThan(y + 0.15)
  await page.getByTestId('touch-crouch').tap()
  await expect.poll(async () => (await game.state()).crouching).toBe(true)
  await page.getByTestId('touch-crouch').tap()
  await expect.poll(async () => (await game.state()).crouching).toBe(false)
})

test('sits down where there is a seat, looks around there, and stands up again', async ({ game }) => {
  const { page } = game
  const [sit, fingers] = [page.getByTestId('touch-sit'), new Fingers(page)]
  await game.open(LOOK)
  await game.openGround()
  await expect(sit).toBeHidden()
  await goToSeat(game)
  await expect(sit).toHaveText('Sit down')
  const standing = await eyeHeight(game)
  await sit.tap()
  await untilSitting(game, true)
  await expect(sit).toHaveText('Stand up')
  await expect(page.getByTestId('touch-jump')).toBeHidden()
  await game.advance(2)
  await expect.poll(() => eyeHeight(game), { timeout: 10_000 }).toBeLessThan(standing - 0.15)
  const { yaw } = await game.state()
  const [x, y] = at(page, 0.7, 0.4)
  await fingers.down(1, x, y)
  await fingers.move(1, x - 60, y)
  await fingers.up(1)
  expect((await game.state()).yaw).toBeGreaterThan(yaw + 0.2)
  expect((await game.state()).sitting).toBe(true)
  await sit.tap()
  await untilSitting(game, false)
  await expect(page.getByTestId('touch-jump')).toBeVisible()
})

test('a tap brings the camera back that rose over somebody who sat there and did nothing', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await goToSeat(game)
  await page.getByTestId('touch-sit').tap()
  await untilSitting(game, true)
  await expect.poll(async () => {
    await game.advance(2)
    return (await game.state()).lookout.on
  }, { timeout: 40_000 }).toBe(true)
  await game.advance(9)
  await expect(page.getByTestId('lookout').getByText('Tap to go back')).toBeVisible()
  // Where the button to stand up was, or that for the settings: they are not what the tap is for.
  for (const button of ['touch-sit', 'touch-menu']) {
    await expect.poll(async () => {
      await game.advance(4)
      return eyeHeight(game)
    }, { timeout: 40_000 }).toBeGreaterThan(4)
    await page.getByTestId(button).tap({ force: true })
    await expect.poll(() => eyeHeight(game), { timeout: 10_000 }).toBeLessThan(1.5)
    expect(await game.state()).toMatchObject({ sitting: true, playing: true })
  }
})

test('settings and backpack open and close with a tap, and a held thumb does not walk on', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  await game.openGround()
  const [x, y] = at(page, 0.2, 0.7)
  await fingers.down(1, x, y)
  await fingers.move(1, x, y - 50)
  await page.getByTestId('touch-menu').tap()
  await expect(page.getByTestId('play')).toBeVisible()
  await expect(page.getByTestId('touch')).toBeHidden()
  await expect(page.getByText('Left thumb', { exact: true })).toBeVisible()
  await expect(page.getByText('W A S D', { exact: true })).toBeHidden()
  await page.getByTestId('season-winter').tap()
  expect((await game.state()).settings.season).toBe('winter')
  await page.getByTestId('play').tap()
  await expect(page.getByTestId('touch')).toBeVisible()
  await expect.poll(async () => (await game.state()).speed).toBeLessThan(0.05)
  await page.getByTestId('touch-backpack').tap()
  await expect(page.getByTestId('backpack')).toContainText('Nothing yet')
  await page.getByTestId('backpack-close').tap()
  expect((await game.state()).playing).toBe(true)
  await expect(page.getByTestId('keyboard')).not.toBeFocused()
})

test('a tap on the picture beside the settings goes on, but not the thumb that still walks when they open', async ({ game }) => {
  const { page } = game
  // Upright, the settings cover the whole screen of a phone.
  await page.setViewportSize({ width: 844, height: 390 })
  const fingers = new Fingers(page)
  await game.open(LOOK)
  const [x, y] = at(page, 0.44, 0.7)
  await fingers.down(1, x, y)
  await page.getByTestId('touch-menu').tap()
  await expect(page.getByTestId('play')).toBeVisible()
  await fingers.up(1, x, y)
  await expect(page.getByTestId('play')).toBeVisible()
  await fingers.down(2, x, y)
  await fingers.up(2, x, y)
  await expect(page.getByTestId('play')).toBeHidden()
  expect((await game.state()).playing).toBe(true)
  await expect.poll(async () => (await game.state()).speed).toBeLessThan(0.05)
})

test('a room is opened, shown as a code, locked and left again with taps alone', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await page.getByTestId('touch-menu').tap()
  // Nothing to type into: that would bring up the keyboard of the phone and move the page.
  await expect(page.getByTestId('room-name')).toBeHidden()
  // The same for the own name: it is read, and another one is made up with a tap.
  await expect(page.getByTestId('player-name')).toBeHidden()
  const name = (await page.getByTestId('player-name-shown').textContent())!
  expect(name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  await page.getByTestId('player-name-new').tap()
  await expect(page.getByTestId('player-name-shown')).not.toHaveText(name)
  expect((await game.state()).settings.name).toBe(await page.getByTestId('player-name-shown').textContent())
  await page.getByTestId('room-start').tap()
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it')
  await page.getByTestId('room-code').tap()
  await expect(page.getByTestId('room-qr')).toBeVisible()
  await page.getByTestId('room-lock').tap()
  await expect(page.getByTestId('room-password')).toContainText(/[a-z]+(-[a-z]+){3}/)
  await expect(page.getByTestId('room-address')).toContainText('#key=')
  const { width } = page.viewportSize()!
  for (const name of ['player-name-shown', 'player-name-new', 'room-address', 'room-copy', 'room-code', 'room-qr', 'room-password', 'room-lock', 'room-leave']) {
    await page.getByTestId(name).scrollIntoViewIfNeeded()
    const box = (await page.getByTestId(name).boundingBox())!
    expect(box.x, name).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, name).toBeLessThanOrEqual(width)
  }
  await page.getByTestId('room-leave').tap()
  await expect(page.getByTestId('room-start')).toBeVisible()
  expect((await game.state()).room?.status).toBe('alone')
  await expect(page.getByTestId('keyboard')).not.toBeFocused()
})

test('everything fits on every screen, lying and upright', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await takeShovel(game)
  // Close to a known place its name stays below the map.
  await page.evaluate(() => { const g = window.__strumyk!; g.teleport(69, 1); g.advance(0.5) })
  await expect(page.getByTestId('map-caption')).toContainText('Old oaks')
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    // The most crowded case: all buttons, all slots in use.
    await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-testid=touch]')!
      for (const button of root.querySelectorAll<HTMLElement>('.actions button')) { button.classList.add('down'); button.hidden = false }
      for (const slot of document.querySelectorAll('.slot')) slot.classList.remove('empty')
    })
    const boxes = await Promise.all(CONTROLS.map(async (name) => ({ name, ...(await page.getByTestId(name).boundingBox())! })))
    for (const box of boxes) {
      expect(box.x, `${box.name} at ${width} × ${height}`).toBeGreaterThanOrEqual(0)
      expect(box.y, `${box.name} at ${width} × ${height}`).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, `${box.name} at ${width} × ${height}`).toBeLessThanOrEqual(width)
      expect(box.y + box.height, `${box.name} at ${width} × ${height}`).toBeLessThanOrEqual(height)
      for (const other of boxes) {
        if (other.name <= box.name) continue
        const apart = box.x + box.width <= other.x || other.x + other.width <= box.x || box.y + box.height <= other.y || other.y + other.height <= box.y
        expect(apart, `${box.name} and ${other.name} at ${width} × ${height}`).toBe(true)
      }
    }
    // The picture fills the screen and is not stretched.
    const canvas = await page.locator('#view').evaluate((view: HTMLCanvasElement) => ({ drawn: view.width / view.height, shown: view.clientWidth / view.clientHeight, width: view.clientWidth }))
    expect(canvas.width).toBe(width)
    expect(canvas.drawn).toBeCloseTo(canvas.shown, 1)
  }
})

test('the settings lead to the cheats, and a tap brings a heap of stones', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.openGround()
  await page.evaluate(() => {
    const g = window.__strumyk!
    const { feet } = g.state()
    g.lookAt(feet.x + 2.5, feet.y, feet.z)
    g.advance(0.05)
  })
  const stones = () => page.evaluate(() => {
    const g = window.__strumyk!
    const { shovelId } = g.state()
    return g.items().filter(({ id }) => id > shovelId).length
  })
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    await page.getByTestId('touch-menu').tap()
    await page.getByTestId('cheats').tap()
    await expect(page.getByTestId('terminal')).toBeVisible()
    // A text field with the focus would bring up the keyboard of the phone.
    await expect(page.getByTestId('terminal-line')).toBeHidden()
    for (const name of ['cheat-give-me-stones', 'terminal-close']) {
      const box = (await page.getByTestId(name).boundingBox())!
      expect(Math.min(box.x, box.y, width - box.x - box.width, height - box.y - box.height), `${name} at ${width} × ${height}`).toBeGreaterThanOrEqual(0)
      expect(Math.round(box.height), name).toBeGreaterThanOrEqual(44)
    }
    // The place under the crosshair stays in sight.
    expect((await page.getByTestId('cheat-give-me-stones').boundingBox())!.y, `${width} × ${height}`).toBeGreaterThan(height / 2)
    await page.getByTestId('terminal-close').tap()
    await expect(page.getByTestId('terminal')).toBeHidden()
  }
  expect(await stones()).toBe(0)
  await page.getByTestId('touch-menu').tap()
  await page.getByTestId('cheats').tap()
  await page.getByTestId('cheat-give-me-stones').tap()
  await expect(page.getByTestId('terminal')).toBeHidden()
  await game.advance(3)
  expect(await stones()).toBeGreaterThan(8)
})

test('the ways to begin fit on every screen, and a tap begins the walk', async ({ game }) => {
  const { page } = game
  // Without `walk=`: the player is asked.
  await page.goto(`/?test=1&quality=low${LOOK}`)
  const choices = page.getByTestId('start').getByRole('button')
  await expect(choices.first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('loading')).toBeHidden()
  expect(await choices.count()).toBeGreaterThan(1)
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    const boxes = await choices.evaluateAll((buttons) => buttons.map((button) => {
      const { left, top, right, bottom } = button.getBoundingClientRect()
      // Text that does not fit into its button is cut off or runs out of it.
      return { name: button.textContent, left, top, right, bottom, fits: button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight }
    }))
    const title = (await page.getByTestId('start').getByRole('heading').boundingBox())!
    for (const box of boxes) {
      const where = `${box.name} at ${width} × ${height}`
      expect(box.fits, where).toBe(true)
      expect(box.left, where).toBeGreaterThanOrEqual(0)
      expect(box.right, where).toBeLessThanOrEqual(width)
      expect(box.bottom, where).toBeLessThanOrEqual(height)
      // Below the name of the game, which is still on the screen.
      expect(title.y, where).toBeGreaterThanOrEqual(0)
      expect(box.top, where).toBeGreaterThanOrEqual(title.y + title.height)
      // Large enough for a thumb.
      expect(box.bottom - box.top, where).toBeGreaterThanOrEqual(44)
      expect(box.right - box.left, where).toBeGreaterThanOrEqual(120)
      for (const other of boxes) {
        if (other === box) continue
        const apart = box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top
        expect(apart, `${where} and ${other.name}`).toBe(true)
      }
    }
  }
  await expect(page.getByTestId('touch')).toBeHidden()
  await page.getByTestId('start-alone').tap()
  await game.started()
  await expect(page.getByTestId('start')).toBeHidden()
  await expect(page.getByTestId('touch')).toBeVisible()
  await expect(page.getByTestId('notice')).toContainText('Left thumb')
})

test('why a room cannot be reached fits on every screen, and a tap walks alone', async ({ game }) => {
  const { page } = game
  await page.routeWebSocket(/\/rooms\//, (socket) => socket.close())
  await page.goto(`/?room=quiet-mossy-brook&test=1&quality=low${LOOK}`)
  const popup = page.getByTestId('closed-door')
  await expect(popup).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('loading')).toBeHidden()
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    const [text, again, alone] = await Promise.all([popup.getByRole('paragraph'), page.getByTestId('door-again'), page.getByTestId('door-alone')].map(async (part) => (await part.boundingBox())!))
    for (const [name, box] of Object.entries({ text: text!, again: again!, alone: alone! })) {
      const where = `${name} at ${width} × ${height}`
      expect(box.x, where).toBeGreaterThanOrEqual(0)
      expect(box.y, where).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, where).toBeLessThanOrEqual(width)
      expect(box.y + box.height, where).toBeLessThanOrEqual(height)
    }
    for (const button of [again!, alone!]) {
      expect(button.height, `button at ${width} × ${height}`).toBeGreaterThanOrEqual(44)
      expect(button.y, `button at ${width} × ${height}`).toBeGreaterThanOrEqual(text!.y + text!.height)
    }
    expect(again!.x + again!.width <= alone!.x || again!.y + again!.height <= alone!.y, `buttons at ${width} × ${height}`).toBe(true)
  }
  await page.getByTestId('door-alone').tap()
  await game.started()
  await expect(popup).toBeHidden()
  await expect(page.getByTestId('touch')).toBeVisible()
  // Some browsers report the closed connection themselves.
  game.errors.splice(0)
})

test('the picture comes back after the phone took the graphics card away', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  const before = (await page.locator('#view').screenshot()).byteLength
  await page.evaluate(async () => {
    const lose = document.querySelector<HTMLCanvasElement>('#view')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await new Promise((resolve) => setTimeout(resolve, 400))
    lose.restoreContext()
  })
  await expect.poll(async () => (await page.locator('#view').screenshot()).byteLength, { timeout: 15_000 }).toBeGreaterThan(before * 0.7)
  await expect.poll(async () => (await game.state()).draw?.triangles ?? 0).toBeGreaterThan(100_000)
  // The browser itself reports the loss as an error or a warning; nothing else may be wrong.
  expect(game.errors.splice(0).filter((text) => !/context/i.test(text))).toEqual([])
})

test('no surface is missing if the phone took the graphics card away while the game was loading in the background', async ({ game }) => {
  const { page } = game
  /** How bright the ground is, which fills the picture then. */
  const groundBelow = async (): Promise<number> => {
    await page.evaluate(() => { const g = window.__strumyk!; const { x } = g.state().feet; g.standAt(x, g.zAt(x, -6)); g.look(0, -1.2); g.advance(0.5) })
    await page.waitForTimeout(500)
    return brightnessOf(page)
  }
  await game.open(LOOK)
  const usual = await groundBelow()
  await page.addInitScript(() => {
    // Nobody asks a page in the background for pictures.
    const ask = window.requestAnimationFrame.bind(window)
    let isHidden = false
    window.requestAnimationFrame = (draw) => ask(function later(time) { if (isHidden) ask(later); else draw(time) })
    const loseIt = (): void => {
      const view = window.__strumyk?.view()
      // With the first picture behind the loading screen the surfaces are on the graphics card, and nowhere else any more.
      if (!view || view.drawInfo.triangles === 0) { requestAnimationFrame(loseIt); return }
      const canvas = document.querySelector<HTMLCanvasElement>('#view')!
      const card = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
      isHidden = true
      canvas.addEventListener('webglcontextlost', () => setTimeout(() => card.restoreContext()))
      canvas.addEventListener('webglcontextrestored', () => setTimeout(() => { isHidden = false; console.info('it is back') }, 50))
      card.loseContext()
    }
    requestAnimationFrame(loseIt)
  })
  const back = page.waitForEvent('console', (message) => message.text() === 'it is back')
  await page.reload()
  await back
  await game.started()
  // Without its surfaces the ground is black.
  await expect.poll(groundBelow, { timeout: 15_000 }).toBeGreaterThan(usual * 0.8)
  expect(game.errors.splice(0).filter((text) => !/context/i.test(text))).toEqual([])
})

test('draws without smooth 32-bit textures, which iPhones do not have', async ({ game }) => {
  const { page } = game
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getExtension as (this: WebGL2RenderingContext, name: string) => unknown
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === 'OES_texture_float_linear' ? null : original.call(this, name)
    } as typeof WebGL2RenderingContext.prototype.getExtension
  })
  await game.open(LOOK)
  await page.evaluate(() => { const g = window.__strumyk!; g.heap(g.state().feet.x + 1, 1.5, 0.03); g.look(-Math.PI / 2, -0.5) })
  await page.waitForTimeout(500)
  expect((await page.locator('#view').screenshot()).byteLength).toBeGreaterThan(60_000)
  // three.js says that it does without them, which is what this test is about; nothing else may be wrong.
  expect(game.errors.splice(0).filter((text) => !text.includes('OES_texture_float_linear'))).toEqual([])
})

test('a tablet with a keyboard switches between keys and fingers', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await page.keyboard.press('KeyW')
  await expect(page.getByTestId('touch')).toBeHidden()
  await expect(page.getByTestId('keyboard')).toBeFocused()
  expect((await game.state()).playing).toBe(true)
  await page.touchscreen.tap(...at(page, 0.7, 0.4))
  await expect(page.getByTestId('touch')).toBeVisible()
  await expect(page.getByTestId('keyboard')).not.toBeFocused()
  expect((await game.state()).playing).toBe(true)
})

test('real fingers do not turn into a mouse', async ({ game, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chrome lets a test send real touches')
  const { page } = game
  await game.open(LOOK)
  await game.openGround()
  const { yaw } = await game.state()
  const session = await page.context().newCDPSession(page)
  const [x, y] = at(page, 0.2, 0.7)
  const [lookX, lookY] = at(page, 0.7, 0.4)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', [{ x, y, id: 1 }])
  await send('touchMove', [{ x, y: y - 50, id: 1 }])
  await send('touchStart', [{ x, y: y - 50, id: 1 }, { x: lookX, y: lookY, id: 2 }])
  await send('touchMove', [{ x, y: y - 50, id: 1 }, { x: lookX - 60, y: lookY, id: 2 }])
  await expect.poll(async () => (await game.state()).speed).toBeGreaterThan(1)
  expect((await game.state()).yaw).toBeGreaterThan(yaw + 0.2)
  await send('touchEnd', [])
  await expect.poll(async () => (await game.state()).speed).toBeLessThan(0.05)
  await expect(page.getByTestId('touch')).toBeVisible()
  await expect.poll(async () => (await game.state()).soundRunning).toBe(true)
  expect(await page.evaluate(() => [scrollY, visualViewport!.scale])).toEqual([0, 1])
})

test('a second finger reaches settings, backpack and slots while the first one walks', async ({ game, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chrome lets a test send real touches')
  const { page } = game
  await game.open(LOOK)
  await game.presentItem('rock')
  await page.getByTestId('touch-use').tap()
  await page.getByTestId('touch-stow').tap()
  await expect(page.getByTestId('slot-1')).toHaveAttribute('data-kind', 'rock')
  const session = await page.context().newCDPSession(page)
  const [x, y] = at(page, 0.2, 0.7)
  const thumb = { x, y, id: 1 }
  const tapWithOther = async (testId: string): Promise<void> => {
    const box = (await page.getByTestId(testId).boundingBox())!
    const other = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 2 }
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb, other] })
    // Names the finger that is lifted, not those that stay.
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [other] })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb] })
  await tapWithOther('slot-1')
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
  await tapWithOther('touch-backpack')
  await expect(page.getByTestId('backpack')).toBeVisible()
})

test('a finger that the phone takes away does not throw', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  await game.presentItem('rock')
  await page.getByTestId('touch-use').tap()
  await fingers.hold(1, 'touch-primary')
  await expect(page.getByTestId('power')).toBeVisible()
  await page.waitForTimeout(400)
  await fingers.cancel(1)
  await expect(page.getByTestId('power')).toBeHidden()
  await game.advance(0.5)
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
})

test('changing to the keyboard ends what a finger was doing', async ({ game }) => {
  const { page } = game
  const fingers = new Fingers(page)
  await game.open(LOOK)
  await takeShovel(game)
  await game.openGround()
  await page.evaluate(() => { const g = window.__strumyk!; g.look(-Math.PI / 2, -0.85); g.advance(0.05) })
  await fingers.hold(1, 'touch-primary')
  await expect.poll(async () => (await game.state()).backpack.soil).toBeGreaterThan(0)
  await page.keyboard.press('ShiftLeft')
  await page.keyboard.press('KeyC')
  await fingers.up(1)
  await game.advance(1)
  const { soil } = (await game.state()).backpack
  await game.advance(3)
  expect((await game.state()).backpack.soil).toBe(soil)
})

test('says so when the graphics card does not come back', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await page.evaluate(() => document.querySelector<HTMLCanvasElement>('#view')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext())
  await expect(page.getByText('Please reload the page')).toBeVisible({ timeout: 12_000 })
  expect(game.errors.splice(0).filter((text) => !/context/i.test(text))).toEqual([])
})

test('says while loading and in the settings that phones are supported', async ({ game }) => {
  const { page } = game
  let load = (): void => undefined
  const wait = new Promise<void>((resolve) => { load = resolve })
  await page.route('**/textures/leaves.webp', async (route) => { await wait; await route.continue() })
  const asked: string[] = []
  page.on('request', (request) => { if (request.url().includes('/seasons/')) asked.push(request.url()) })
  await page.goto(`${TEST_PAGE}${LOOK}`)
  await expect(page.getByTestId('loading-devices')).toContainText('phones and tablets')
  await expect(page.getByTestId('loading-devices')).toBeInViewport({ ratio: 1 })
  // Held upright, a phone gets pictures of its own, and does not load the wide ones as well.
  await expect.poll(() => asked.filter((address) => address.endsWith('-tall.avif')).length).toBe(5)
  expect(asked.filter((address) => address.endsWith('-wide.avif'))).toEqual([])
  load()
  await game.started()
  await page.getByTestId('touch-menu').tap()
  await expect(page.getByTestId('menu-devices')).toContainText('phones and tablets')
  await expect(page.getByTestId('menu-devices')).toBeInViewport({ ratio: 1 })
})

test('saved walks are changed with a finger, and the list fits on small screens', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.openGround()
  const { x } = (await game.state()).feet
  await page.getByTestId('touch-menu').tap()
  await page.getByTestId('walks').tap()
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    const menu = await page.locator('.menu').evaluate((element) => ({ shown: element.clientWidth, needed: element.scrollWidth }))
    expect(menu.needed, `${width} × ${height}`).toBeLessThanOrEqual(menu.shown)
  }
  await Promise.all([page.waitForEvent('load'), page.getByTestId('walk-new').tap()])
  await game.started()
  expect((await game.state()).feet.x).toBeLessThan(20)
  await page.getByTestId('touch-menu').tap()
  await page.getByTestId('walks').tap()
  await Promise.all([page.waitForEvent('load'), page.getByTestId('walk-1-change').tap()])
  await game.started()
  expect(Math.abs((await game.state()).feet.x - x)).toBeLessThan(0.5)
})

// Firefox closes a page in the middle of a step, and neither the physics nor the storage can be used from then on.
test('the walk goes on where it was when its tab was closed', async ({ game }) => {
  const first = new GamePage(await game.page.context().newPage())
  await first.open(LOOK)
  await first.openGround()
  const { x } = (await first.state()).feet
  expect(x).toBeGreaterThan(20)
  await Promise.all([first.page.waitForEvent('close'), first.page.close({ runBeforeUnload: true })])
  // The picture that was cut off cannot read the physics either. That happens after the walk was saved.
  expect(first.errors.filter((text) => !text.includes('recursive use of an object'))).toEqual([])
  await game.open(LOOK)
  expect(Math.abs((await game.state()).feet.x - x)).toBeLessThan(0.5)
})

test('the flight over the forest begins and ends with a tap, and its words fit on every screen', async ({ game }) => {
  const { page } = game
  // Without `walk=alone`: here the player chooses how to begin.
  await page.goto('/?test=1&quality=low')
  await page.getByTestId('start-demo').tap()
  await page.waitForFunction(() => (window.__strumyk?.ready ? window.__strumyk.state().flight?.seconds ?? 0 : 0) > 0, undefined, { timeout: 30_000 })
  await expect(page.getByTestId('flight')).toContainText('Tap to end the flight')
  // The camera flies by itself: there is nothing to steer with.
  await expect(page.getByTestId('touch')).toBeHidden()
  // The longest name there is.
  await page.getByTestId('flight-place').evaluate((place) => { place.textContent = 'The ruins of a tower'; place.classList.add('on') })
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    const name = (await page.getByTestId('flight-place').boundingBox())!
    const hint = (await page.getByTestId('flight').locator('small.touch-only').boundingBox())!
    for (const box of [name, hint]) {
      expect(box.x, `at ${width} × ${height}`).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, `at ${width} × ${height}`).toBeLessThanOrEqual(width)
      expect(box.y + box.height, `at ${width} × ${height}`).toBeLessThanOrEqual(height)
    }
    expect(name.y + name.height, `at ${width} × ${height}`).toBeLessThanOrEqual(hint.y)
    // One line: the name is not broken in two.
    expect(name.height, `at ${width} × ${height}`).toBeLessThan(60)
  }
  // A finger anywhere on the picture.
  const fingers = new Fingers(page)
  const [x, y] = at(page, 0.5, 0.4)
  await fingers.down(1, x, y)
  await fingers.up(1, x, y)
  await expect(page.getByTestId('start-demo')).toBeVisible()
  const { playing, flight } = await game.state()
  expect(playing).toBe(false)
  expect(flight).toBeNull()
})
