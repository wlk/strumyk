import { rangeAt } from '../src/world/land/range'
import { expect, test, TEST_PAGE } from './game'

test('a computer says that phones work too, but never shows the controls for fingers', async ({ game }) => {
  let load = (): void => undefined
  const wait = new Promise<void>((resolve) => { load = resolve })
  await game.page.route('**/textures/leaves.webp', async (route) => { await wait; await route.continue() })
  await game.page.goto(`${TEST_PAGE}&quality=low`)
  await expect(game.page.getByTestId('status')).toBeVisible()
  await expect(game.page.getByTestId('touch')).toBeHidden()
  await expect(game.page.getByTestId('loading-devices')).toContainText('phones and tablets')
  load()
  await game.started()
  await expect(game.page.getByTestId('touch')).toBeHidden()
  await game.menu()
  await expect(game.page.getByTestId('menu-devices')).toContainText('phones and tablets')
})

test.describe('walking', () => {
  test.beforeEach(async ({ game }) => {
    await game.open()
  })

  test('runs on the graphics card and draws a picture', async ({ game }) => {
    const { gpu, draw } = await game.state()
    expect(gpu).not.toMatch(/swiftshader|llvmpipe|software/i)
    expect(draw!.triangles).toBeGreaterThan(100_000)
    const picture = await game.page.locator('#view').screenshot()
    expect(picture.byteLength).toBeGreaterThan(60_000) // a blank canvas compresses to almost nothing
  })

  test('begins without a click, and sounds with the first key at the latest', async ({ game }) => {
    await game.open('&effectsOn=true')
    expect((await game.state()).playing).toBe(true)
    await expect(game.page.getByTestId('play')).toBeHidden()
    await expect(game.page.getByTestId('status')).toBeHidden()
    await expect(game.page.getByTestId('notice')).toContainText('settings')
    await game.page.keyboard.press('KeyW')
    await expect.poll(async () => (await game.state()).sound?.effects ?? 0).toBeGreaterThan(0.05)
    await expect.poll(async () => (await game.state()).soundRunning).toBe(true)
  })

  test('the first hint keeps its parts apart', async ({ game }) => {
    // innerText is the text as drawn: spaces that the browser collapses are missing.
    expect(await game.page.getByTestId('notice').innerText()).toBe('W A S D walk   E use   Tab settings and all keys\nClick to look around with the mouse')
  })

  test('W walks forward and stops when released', async ({ game }) => {
    const from = (await game.state()).feet
    await game.hold('KeyW', 900)
    const there = (await game.state()).feet
    expect(Math.hypot(there.x - from.x, there.z - from.z)).toBeGreaterThan(0.8)
    await game.page.waitForTimeout(500)
    const settled = (await game.state()).feet
    await game.page.waitForTimeout(400)
    const later = (await game.state()).feet
    expect(Math.hypot(later.x - settled.x, later.z - settled.z)).toBeLessThan(0.02)
  })

  test('the hidden text field keeps the keyboard, so that shortcut extensions stay out', async ({ game }) => {
    const field = game.page.getByTestId('keyboard')
    await expect(field).toBeFocused()
    await game.page.mouse.click(500, 300)
    await expect(field).toBeFocused()
    await game.page.keyboard.press('KeyE')
    await game.page.keyboard.press('KeyZ')
    await expect(field).toHaveValue('')
    // Vimium leaves the field on Escape without telling the page: that opens the settings.
    await field.evaluate((element) => element.blur())
    await expect(game.page.getByTestId('play')).toHaveText('Continue')
  })

  test('arrow keys turn the view', async ({ game }) => {
    const { yaw } = await game.state()
    await game.hold('ArrowLeft', 700)
    expect((await game.state()).yaw).toBeGreaterThan(yaw + 0.3)
  })

  test('losing the window stops the walk even if the key is still down', async ({ game }) => {
    await game.openGround()
    await game.page.keyboard.down('KeyW')
    await game.page.waitForTimeout(300)
    await game.page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect.poll(async () => (await game.state()).speed).toBeLessThan(0.01)
    const a = (await game.state()).feet
    await game.page.waitForTimeout(400)
    const b = (await game.state()).feet
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.02)
  })

  test('walks slowly with Shift, runs after a double tap', async ({ game }) => {
    const { keyboard } = game.page
    const pace = async (): Promise<number> => { await game.page.waitForTimeout(700); return (await game.state()).speed }
    await game.openGround()
    await keyboard.down('KeyW')
    const walk = await pace()
    await keyboard.down('ShiftLeft')
    const slow = await pace()
    await keyboard.up('ShiftLeft')
    await keyboard.up('KeyW')
    await game.page.waitForTimeout(400)
    await game.openGround()
    await keyboard.press('KeyW')
    await keyboard.down('KeyW')
    const run = await pace()
    await keyboard.up('KeyW')
    expect(slow).toBeLessThan(walk * 0.7)
    expect(run).toBeGreaterThan(walk * 1.4)
  })

  for (const key of ['ControlLeft', 'KeyC']) {
    test(`crouches while ${key} is held, and walks and picks up like that`, async ({ game }) => {
      const { keyboard } = game.page
      const id = await game.presentItem('rock')
      await keyboard.down(key)
      await expect.poll(async () => (await game.state()).crouching).toBe(true)
      const at = await game.item(id)
      await game.page.waitForTimeout(500)
      await game.page.evaluate(({ x, y, z }) => window.__strumyk!.lookAt(x, y, z), at)
      await expect(game.page.getByTestId('prompt')).toContainText('Pick up the rock')
      await keyboard.press('KeyE')
      expect((await game.state()).hands).toMatchObject({ mode: 'holding', itemId: id })
      const from = (await game.state()).feet
      await game.hold('KeyS', 700)
      const to = (await game.state()).feet
      expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThan(0.25)
      expect((await game.state()).crouching).toBe(true)
      await keyboard.up(key)
      await expect.poll(async () => (await game.state()).crouching).toBe(false)
    })
  }

  test('cannot leave the forest: thickets close it off', async ({ game }) => {
    const [x, edge] = [160, rangeAt(160, -1)]
    await game.page.evaluate(([at, z]) => { const g = window.__strumyk!; g.standAt(at, z); g.look(0, 0) }, [x, 2 - edge] as const)
    await game.page.keyboard.press('KeyW')
    await game.page.keyboard.down('KeyW')
    await expect(game.page.getByTestId('limit')).toHaveClass(/on/, { timeout: 6000 })
    await game.page.waitForTimeout(500)
    const { feet } = await game.state()
    expect(-feet.z).toBeLessThan(rangeAt(feet.x, -1) + 0.1)
    expect(-feet.z).toBeGreaterThan(edge - 2)
  })
})
