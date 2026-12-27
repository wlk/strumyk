import { expect, GamePage, test } from './game'

/** Rooms need the relay: Playwright starts it, see playwright.config.ts. */
const LOOK = '&season=lateAutumn&weather=overcast'

test('a room is opened in the settings, and whoever opens its address walks in the same forest', async ({ game, browser }) => {
  test.setTimeout(120_000)
  const { page } = game
  await game.open(`${LOOK}&shovel=2`)
  // Something to find for whoever comes later: a rock where no rock was.
  const rock = await game.presentItem('rock')
  await page.keyboard.press('KeyE')
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')

  await game.menu()
  await expect(page.getByTestId('room')).toBeVisible()
  await page.getByTestId('room-start').click()
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it')
  const address = (await page.getByTestId('room-address').textContent())!
  expect(address).toMatch(/\?room=[a-z]+-[a-z]+-[a-z]+$/)
  expect(page.url()).toContain(new URL(address).search.slice(1))
  await page.getByTestId('room-code').click()
  await expect(page.getByTestId('room-qr')).toBeVisible()
  expect(await page.getByTestId('room-qr').evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBeGreaterThan(60)

  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  // The second player comes with a summer of their own, and with the shovel somewhere else.
  await other.page.goto(`${address}&test=1&quality=low&season=summer&weather=clear&shovel=4`)
  await other.started()
  await expect.poll(async () => (await other.state()).room?.status).toBe('together')
  await expect.poll(async () => (await game.state()).room?.players).toBe(2)
  await expect(page.getByTestId('room-current')).toContainText('2 of 4 walkers')
  await expect(page.getByTestId('notice')).toContainText('Somebody has come into the room')

  // The forest of the room: its season, its shovel, and the two stand side by side.
  const [mine, theirs] = [await game.state(), await other.state()]
  expect(theirs.settings.season).toBe('lateAutumn')
  expect(Math.hypot(mine.feet.x - theirs.feet.x, mine.feet.z - theirs.feet.z)).toBeLessThan(3)
  const [shovel, theirShovel] = [await game.item(mine.shovelId), await other.item(theirs.shovelId)]
  expect(Math.hypot(shovel.x - theirShovel.x, shovel.z - theirShovel.z)).toBeLessThan(0.05)

  // Each sees the other, and what they carry.
  await page.getByTestId('play').click()
  await expect.poll(async () => (await other.state()).companions).toHaveLength(1)
  await expect.poll(async () => (await game.state()).companions).toHaveLength(1)
  await expect.poll(async () => (await other.state()).companions[0]?.held).toBe(rock)
  const seen = (await other.state()).companions[0]!
  expect(Math.hypot(seen.x - mine.feet.x, seen.z - mine.feet.z)).toBeLessThan(0.5)

  // Put down, the rock lies in the same place for both.
  await page.keyboard.press('KeyG')
  await expect.poll(async () => (await other.state()).companions[0]?.held, { timeout: 10_000 }).toBeNull()
  await page.waitForTimeout(2500)
  const [here, there] = [await game.item(rock), await other.item(rock)]
  expect(Math.hypot(here.x - there.x, here.y - there.y, here.z - there.z)).toBeLessThan(0.1)

  // The second player looks at the first one: there is somebody in the picture.
  await other.page.evaluate(([x, y, z]) => { const g = window.__strumyk!; g.lookAt(x!, y! + 1.2, z!); g.advance(0.1) }, [mine.feet.x, mine.feet.y, mine.feet.z] as const)
  await other.page.screenshot({ path: 'test-results/rooms-other-walker.png' })

  // Whoever changes the weather changes it for the room.
  await other.page.keyboard.press('KeyN')
  await expect.poll(async () => (await game.state()).settings.season).toBe('winter')

  // Leaving: the first one walks on alone, the second one has the room.
  await game.menu()
  await page.getByTestId('room-leave').click()
  await expect(page.getByTestId('room-start')).toBeVisible()
  expect(page.url()).not.toContain('room=')
  await expect.poll(async () => (await other.state()).room?.players).toBe(1)
  await expect.poll(async () => (await other.state()).room?.isHost).toBe(true)
  await expect.poll(async () => (await other.state()).companions).toHaveLength(0)
  expect(other.errors, 'console errors of the second player').toEqual([])
  await context.close()
})

test('a room with a password lets nobody in without it', async ({ game, browser }) => {
  test.setTimeout(120_000)
  const { page } = game
  await game.open(LOOK)
  await game.menu()
  await page.getByTestId('room-start').click()
  await expect(page.getByTestId('room-lock')).toHaveText('Add a password')
  await page.getByTestId('room-lock').click()
  await expect(page.getByTestId('room-password')).toContainText(/Password: [a-z]+-[a-z]+-[a-z]+\./)
  const address = (await page.getByTestId('room-address').textContent())!
  expect(address).toMatch(/\?room=[a-z-]+#key=[a-z-]+$/)

  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  const [withoutKey] = address.split('#')
  await other.page.goto(`${withoutKey}&test=1&quality=low`)
  await other.started()
  expect((await other.state()).room).toMatchObject({ status: 'alone', problem: 'password' })
  await other.menu()
  await expect(other.page.getByTestId('room-status')).toContainText('needs a password')

  const url = new URL(address)
  await other.page.goto(`${url.origin}${url.pathname}${url.search}&test=1&quality=low${url.hash}`)
  await other.started()
  await expect.poll(async () => (await other.state()).room?.status).toBe('together')
  expect((await game.state()).room?.players).toBe(2)
  await context.close()
})
