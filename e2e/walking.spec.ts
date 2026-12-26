import { expect, test } from './game'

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
    expect((await game.state()).playing).toBe(true)
    await expect(game.page.getByTestId('play')).toBeHidden()
    await expect(game.page.getByTestId('status')).toBeHidden()
    await expect(game.page.getByTestId('notice')).toContainText('settings')
    await game.page.keyboard.press('KeyW')
    await expect.poll(async () => (await game.state()).sound?.effects ?? 0).toBeGreaterThan(0.05)
    await expect.poll(async () => (await game.state()).soundRunning).toBe(true)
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
    await game.hold('ArrowLeft', 400)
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

  test('cannot leave the stream', async ({ game }) => {
    await game.page.evaluate(() => { const g = window.__strumyk!; g.teleport(60, 11); g.look(Math.PI, 0) })
    await game.page.keyboard.down('ShiftLeft')
    await game.page.keyboard.down('KeyW')
    await expect(game.page.getByTestId('limit')).toHaveClass(/on/, { timeout: 6000 })
    await game.page.waitForTimeout(500)
    expect(Math.abs((await game.state()).fromStream)).toBeLessThan(12.1)
  })
})
