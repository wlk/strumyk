import { expect, GamePage, test } from './game'

/** Rooms need the relay: Playwright starts it, see playwright.config.ts. */
const LOOK = '&season=lateAutumn&weather=overcast'

/** How many meshes of other walkers are drawn into the picture of this player. */
const othersInPicture = ({ page }: GamePage): Promise<number> => page.evaluate(() => new Promise((done) => {
  const { others, camera } = window.__strumyk!.view()!
  const drawn = new Set<object>()
  // The mirror image of the water has cameras of its own.
  others.group.traverse((part) => { part.onAfterRender = (_renderer, _scene, through) => { if (through === camera) drawn.add(part) } })
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(drawn.size))))
}))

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

  // The second player looks the first one in the face: there is a body, a backpack, a head and what throws its shadow. Behind the player nobody is drawn.
  await other.page.evaluate(([x, y, z]) => { const g = window.__strumyk!; g.lookAt(x!, y! + 1.6, z!); g.advance(0.1) }, [mine.feet.x, mine.feet.y, mine.feet.z] as const)
  await expect.poll(() => othersInPicture(other)).toBe(4)
  await other.page.screenshot({ path: 'test-results/rooms-other-walker.png' })
  await other.page.evaluate(() => { const g = window.__strumyk!; g.look(g.state().yaw + Math.PI, 0) })
  await expect.poll(() => othersInPicture(other)).toBe(0)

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

test('a saved walk is the forest of its room, and a visitor keeps the walk they had', async ({ game, browser }) => {
  test.setTimeout(180_000)
  const { page } = game
  /** Heaps soil up some metres ahead, on one side of the stream. */
  const heapUp = (who: GamePage, side: number) => who.page.evaluate((distance) => {
    const g = window.__strumyk!
    const x = g.state().feet.x + 4
    g.heap(x, distance, 0.03)
    g.advance(0.2)
    return { x, z: g.zAt(x, distance), height: g.dugAt(x, g.zAt(x, distance)) }
  }, side)
  const heightAt = (who: GamePage, { x, z }: { readonly x: number; readonly z: number }) => who.page.evaluate(([px, pz]) => window.__strumyk!.dugAt(px!, pz!), [x, z] as const)
  const loaded = async (who: GamePage, act: () => Promise<unknown>): Promise<void> => {
    await Promise.all([who.page.waitForEvent('load'), act()])
    await who.started()
  }

  // The one who opens the room has heaped soil up before. After loading the page again they are alone in the room, in their walk.
  await game.open(LOOK)
  const theirs = await heapUp(game, -4)
  expect(theirs.height).toBeGreaterThan(0.05)
  await game.menu()
  await page.getByTestId('room-start').click()
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it')
  const address = (await page.getByTestId('room-address').textContent())!
  await loaded(game, () => page.reload())
  await expect.poll(async () => (await game.state()).room?.status).toBe('together')
  expect(await heightAt(game, theirs)).toBeCloseTo(theirs.height, 2)

  // The visitor has a walk of their own, with soil on the other side of the stream.
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  await other.page.goto(`${new URL(address).origin}/?test=1&quality=low${LOOK}`)
  await other.started()
  const own = await heapUp(other, 4)
  expect(own.height).toBeGreaterThan(0.05)
  await other.menu()
  await other.page.goto(`${address}&test=1&quality=low`)
  await other.started()
  await expect.poll(async () => (await other.state()).room?.status).toBe('together')
  // In the room the forest is that of the room: nothing of the visitor's own walk lies under it.
  await expect.poll(() => heightAt(other, theirs)).toBeCloseTo(theirs.height, 2)
  expect(await heightAt(other, own)).toBeCloseTo(0, 3)
  expect(await heightAt(game, own)).toBeCloseTo(0, 3)

  // The visit is a walk of its own in the list. Going on with the earlier one leaves the room, and that forest is as it was.
  await other.menu()
  await other.page.getByTestId('walks').click()
  await expect(other.page.getByTestId('walks')).toHaveText('Saved walks (2)')
  await expect(other.page.getByTestId('walk-2')).toContainText('This walk')
  await loaded(other, () => other.page.getByTestId('walk-1-change').click())
  expect(other.page.url()).not.toContain('room=')
  expect((await other.state()).room).toMatchObject({ status: 'alone', problem: null })
  expect(await heightAt(other, own)).toBeCloseTo(own.height, 2)
  expect(await heightAt(other, theirs)).toBeCloseTo(0, 3)
  await expect.poll(async () => (await game.state()).room?.players).toBe(1)
  // The walk of the room is still theirs to come back to.
  await other.menu()
  await other.page.getByTestId('walks').click()
  await expect(other.page.getByTestId('walks')).toHaveText('Saved walks (2)')
  expect(other.errors, 'console errors of the visitor').toEqual([])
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
