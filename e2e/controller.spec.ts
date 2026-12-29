import { FakeSteamController, FakeXbox } from './controllers'
import { expect, test } from './game'

/** What the controller is told: to stop being mouse and keyboard, and to be them again. */
const [CLEAR_KEYS, DEFAULT_KEYS] = [0x81, 0x85]

test.describe('an Xbox controller', () => {
  test('walks, runs, looks around and jumps', async ({ game }) => {
    const pad = new FakeXbox(game.page)
    await pad.plugIn()
    await game.open()
    await game.openGround()
    const before = await game.state()
    await pad.sticks([0, -1])
    await expect.poll(async () => (await game.state()).speed).toBeGreaterThan(1)
    const walking = (await game.state()).speed
    await pad.down('lb')
    await expect.poll(async () => (await game.state()).speed).toBeGreaterThan(walking * 1.4)
    await pad.up('lb')
    await pad.sticks([0, 0], [1, 0])
    await expect.poll(async () => (await game.state()).yaw).toBeLessThan(before.yaw - 0.5)
    await pad.sticks([0, 0], [0, -1])
    await expect.poll(async () => (await game.state()).pitch).toBeGreaterThan(before.pitch + 0.4)
    await pad.sticks([0, 0])
    const { yaw, pitch } = await game.state()
    await game.page.waitForTimeout(200)
    expect(await game.state()).toMatchObject({ yaw, pitch })
    expect(Math.hypot((await game.state()).feet.x - before.feet.x, (await game.state()).feet.z - before.feet.z)).toBeGreaterThan(0.5)

    const ground = (await game.state()).feet.y
    await pad.press('a')
    await expect.poll(async () => (await game.state()).feet.y, { intervals: [30] }).toBeGreaterThan(ground + 0.15)
  })

  test('changes the help on the screen, and a key changes it back', async ({ game }) => {
    const { page } = game
    const pad = new FakeXbox(page)
    await pad.plugIn()
    await game.open()
    const device = page.locator('#ui')
    await expect(device).toHaveAttribute('data-device', 'keys')
    await game.presentItem('rock')
    await expect(page.getByTestId('prompt')).toHaveText('E Pick up the rock   X Hold to push or pull it')
    // Running on the spot: a button that moves nothing, or the eyes would leave the rock.
    await pad.press('lb')
    await expect(device).toHaveAttribute('data-device', 'pad')
    await expect(page.getByTestId('prompt')).toHaveText('X Pick up the rock   RB Hold to push or pull it')
    await page.keyboard.press('KeyC')
    await expect(device).toHaveAttribute('data-device', 'keys')
    await expect(page.getByTestId('prompt')).toHaveText('E Pick up the rock   X Hold to push or pull it')
  })

  test('crouches, and stands up again with the same button', async ({ game }) => {
    const pad = new FakeXbox(game.page)
    await pad.plugIn()
    await game.open()
    await game.openGround()
    await pad.press('b')
    await expect.poll(async () => (await game.state()).crouching).toBe(true)
    await pad.press('b')
    await expect.poll(async () => (await game.state()).crouching).toBe(false)
  })

  test('picks up, throws, and changes between the things in the backpack', async ({ game }) => {
    const { page } = game
    const pad = new FakeXbox(page)
    await pad.plugIn()
    await game.open()
    const rock = await game.presentItem('rock')
    await pad.press('x')
    await game.advance(1.5)
    expect((await game.state()).hands).toMatchObject({ mode: 'holding', itemId: rock })
    await pad.press('y')
    await game.advance(1)
    await expect(page.getByTestId('slot-1')).toHaveAttribute('data-kind', 'rock')
    await pad.press('right')
    await game.advance(1)
    expect((await game.state()).hands).toMatchObject({ mode: 'holding', itemId: rock })
    const { feet } = await game.state()
    await page.evaluate(() => window.__strumyk!.look(-Math.PI / 2, 0.2))
    await pad.down('rt')
    await game.advance(1)
    await pad.up('rt')
    await game.advance(1.5)
    expect((await game.state()).hands.mode).toBe('empty')
    const { x, z } = await game.item(rock)
    expect(Math.hypot(x - feet.x, z - feet.z)).toBeGreaterThan(3)
  })

  test('throws nothing when its battery is empty', async ({ game }) => {
    const pad = new FakeXbox(game.page)
    await pad.plugIn()
    await game.open()
    const rock = await game.presentItem('rock')
    await pad.press('x')
    await game.advance(1.5)
    await pad.sticks([0, -1])
    await pad.down('rt')
    await game.advance(1)
    await pad.pullOut()
    await game.advance(1.5)
    const { hands, speed } = await game.state()
    expect(hands).toMatchObject({ mode: 'holding', itemId: rock })
    expect(speed).toBeLessThan(0.1)
  })

  test('works in the settings, from the first button to the last word', async ({ game }) => {
    const { page } = game
    const pad = new FakeXbox(page)
    await pad.plugIn()
    await game.open('&season=lateAutumn&weather=fog')
    await pad.press('menu')
    await expect(page.getByTestId('play')).toBeFocused()
    await expect(page.getByTestId('player-name')).toBeHidden()
    await expect(page.getByTestId('player-name-shown')).toBeVisible()
    /** Presses a direction until something has the focus. */
    const goTo = async (id: string, way: 'up' | 'down' | 'left' | 'right') => {
      for (let n = 0; n < 25; n++) {
        if (await page.getByTestId(id).evaluate((element) => element === document.activeElement)) return
        await pad.press(way)
      }
      await expect(page.getByTestId(id)).toBeFocused()
    }
    await goTo('season-spring', 'down')
    await goTo('season-summer', 'right')
    await pad.press('a')
    expect((await game.state()).settings.season).toBe('summer')
    await goTo('sensitivity', 'down')
    const { sensitivity } = (await game.state()).settings
    await pad.press('right')
    expect((await game.state()).settings.sensitivity).toBeGreaterThan(sensitivity)
    await pad.press('left')
    expect((await game.state()).settings.sensitivity).toBeCloseTo(sensitivity, 1)
    await expect(page.getByTestId('sensitivity')).toBeInViewport()
    // Music is a switch with a slider beside it.
    await goTo('musicOn', 'up')
    await pad.press('a')
    expect((await game.state()).settings.musicOn).toBe(true)
    await goTo('music', 'down')
    await goTo('mapOn', 'down')
    // Nobody types with a controller: the cheats are buttons there.
    await goTo('cheats', 'down')
    await pad.press('a')
    await expect(page.getByTestId('cheat-give-me-stones')).toBeFocused()
    await pad.press('b')
    await expect(page.getByTestId('terminal')).toBeHidden()
    expect((await game.state()).playing).toBe(true)
    await pad.press('menu')
    // The list of buttons comes last and cannot have the focus: the right stick scrolls down to it.
    await pad.sticks([0, 0], [0, 1])
    await expect(page.locator('.controls.pad-only')).toBeInViewport({ ratio: 0.5 })
    await expect(page.locator('.controls.keys-only')).toBeHidden()
    await pad.sticks([0, 0])
    await pad.press('b')
    await expect(page.getByTestId('play')).toBeHidden()
    expect((await game.state()).playing).toBe(true)
  })

  test('works in the backpack', async ({ game }) => {
    const { page } = game
    const pad = new FakeXbox(page)
    await pad.plugIn()
    await game.open()
    await game.presentItem('rock')
    await pad.press('x')
    await game.advance(1.5)
    await pad.press('y')
    await game.advance(1)
    await pad.press('view')
    await expect(page.getByTestId('backpack')).toBeVisible()
    await pad.press('down')
    await expect(page.getByTestId('drop-1')).toBeFocused()
    await pad.press('left')
    await expect(page.getByTestId('take-1')).toBeFocused()
    await pad.press('a')
    await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
    await pad.press('view')
    await expect(page.getByTestId('backpack')).toBeHidden()
    expect((await game.state()).playing).toBe(true)
  })

  test('that the browser does not know is not guessed at', async ({ game }) => {
    const pad = new FakeXbox(game.page)
    await pad.plugIn('')
    await game.open()
    // The triggers of such controllers often rest at -1: taken for a stick, the view would turn for ever.
    await pad.sticks([-1, -1], [-1, -1])
    const { yaw, feet } = await game.state()
    await game.page.waitForTimeout(300)
    expect((await game.state()).yaw).toBe(yaw)
    expect((await game.state()).feet.x).toBeCloseTo(feet.x, 2)
    await pad.press('a')
    await expect(game.page.getByTestId('notice')).toContainText('does not know the buttons')
  })
})

test.describe('a Steam Controller', () => {
  test('is connected once in the settings, then walks and looks around', async ({ game }) => {
    const { page } = game
    const steam = new FakeSteamController(page)
    await steam.plugIn(false)
    await game.open()
    await game.openGround()
    await game.menu()
    const status = page.getByTestId('controller-status')
    await expect(status).toContainText('has to be connected here once')
    await page.getByTestId('steam-connect').click()
    await expect(status).toContainText('Switch the controller on')
    await steam.switchOn()
    await expect(status).toHaveText('The Steam Controller is connected.')
    await expect(page.getByTestId('steam-connect')).toBeHidden()
    expect(await steam.got()).toContain(CLEAR_KEYS)
    await steam.fingers({ down: ['menu'] })
    await steam.fingers({})
    await expect(page.getByTestId('play')).toBeHidden()

    await steam.fingers({ left: [0, 32767] })
    await expect.poll(async () => (await game.state()).speed).toBeGreaterThan(1)
    await steam.fingers({ left: [0, 0] })
    const { yaw } = await game.state()
    for (let x = -20000; x <= 20000; x += 5000) await steam.fingers({ right: [x, 0], down: ['rightPadTouch'] })
    await steam.fingers({ right: [20000, 0], down: ['rightPadTouch'] })
    // A swipe to the right turns to the right, by about as much as the finger has moved.
    await expect.poll(async () => (await game.state()).yaw).toBeLessThan(yaw - 1)
  })

  test('is found again on the next visit, and is a mouse again while the page is in the background', async ({ game }) => {
    const { page } = game
    const steam = new FakeSteamController(page)
    await steam.plugIn(true)
    await game.open()
    await steam.switchOn()
    await steam.fingers({ down: ['b'] })
    await expect(page.locator('#ui')).toHaveAttribute('data-device', 'pad')
    expect(await steam.got()).not.toContain(DEFAULT_KEYS)
    await page.evaluate(() => {
      document.hasFocus = () => false
      dispatchEvent(new Event('blur'))
    })
    await expect.poll(() => steam.got()).toContain(DEFAULT_KEYS)
    await steam.fingers({ left: [0, 32767] })
    await game.page.waitForTimeout(300)
    expect((await game.state()).speed).toBeLessThan(0.1)
  })
})

test('asks for a real click when the browser wants one', async ({ game }) => {
  const { page } = game
  const [pad, steam] = [new FakeXbox(page), new FakeSteamController(page)]
  await pad.plugIn()
  await steam.plugIn(false)
  await steam.wantClicks()
  await game.open()
  await pad.press('menu')
  await page.getByTestId('steam-connect').focus()
  await pad.press('a')
  await expect(page.getByTestId('controller-status')).toContainText('with the mouse or with Enter')
  await expect(page.getByTestId('steam-connect')).toBeVisible()
})

test('browsers without WebHID say what a Steam Controller needs', async ({ game }) => {
  await game.page.addInitScript(() => Object.defineProperty(navigator, 'hid', { value: undefined, configurable: true }))
  await game.open()
  await game.menu()
  await expect(game.page.getByTestId('controller-status')).toContainText('in Chrome or Edge')
  await expect(game.page.getByTestId('steam-connect')).toBeHidden()
})
