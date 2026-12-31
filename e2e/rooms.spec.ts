import { expect, GamePage, test, TEST_PAGE } from './game'

/** Rooms need the relay: the development server starts it, see tools/devRelay.ts. */
const LOOK = '&season=lateAutumn&weather=overcast'

/** How many meshes of other walkers are drawn into the picture of this player, and how many are there only for the shadow that they throw. */
const othersInPicture = ({ page }: GamePage): Promise<{ readonly seen: number; readonly unseen: number }> => page.evaluate(() => new Promise((done) => {
  const { camera } = window.__strumyk!.view()!
  const others = window.__strumyk!.others()!
  const drawn = new Set<object>()
  // The mirror image of the water has cameras of its own.
  others.group.traverse((part) => { part.onAfterRender = (_renderer, _scene, through) => { if (through === camera) drawn.add(part) } })
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
    let unseen = 0
    others.group.traverseVisible((part) => { if ('material' in part && (part.material as { colorWrite?: boolean }).colorWrite === false) unseen++ })
    done({ seen: drawn.size, unseen })
  })))
}))

test('a room is opened in the settings, and whoever opens its address walks in the same forest', async ({ game, browser }) => {
  test.setTimeout(120_000)
  const { page } = game
  // The name decides how the hood is worn: the hood of Anna hangs behind the neck.
  await game.open(`${LOOK}&shovel=2&name=Anna`)
  // Something to find for whoever comes later: a rock where no rock was.
  const rock = await game.presentItem('rock')
  await page.keyboard.press('KeyE')
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')

  await game.menu()
  await expect(page.getByTestId('room')).toBeVisible()
  await page.getByTestId('room-start').click()
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it')
  const address = (await page.getByTestId('room-address').textContent())!
  expect(address).toMatch(/\?room=[a-z]+(-[a-z]+){3}$/)
  expect(page.url()).toContain(new URL(address).search.slice(1))
  await page.getByTestId('room-code').click()
  await expect(page.getByTestId('room-qr')).toBeVisible()
  expect(await page.getByTestId('room-qr').evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBeGreaterThan(60)

  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  // The second player comes with a summer of their own, and with the shovel somewhere else.
  await other.page.goto(`${address}&test=1&quality=low&season=summer&weather=clear&shovel=4`)
  await other.started()
  // Behind the loading screen everything was made that the others are drawn with: later it would stop the picture.
  expect(await other.page.evaluate(() => window.__strumyk!.view()!.isReady)).toBe(true)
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

  // The second player looks the first one in the face: there is a body, a backpack, skin, what is worn on the head, and the hood behind the neck. Behind the player nobody is drawn.
  await other.page.evaluate(([x, y, z]) => { const g = window.__strumyk!; g.lookAt(x!, y! + 1.6, z!); g.advance(0.1) }, [mine.feet.x, mine.feet.y, mine.feet.z] as const)
  // Legs, jacket, gloves, backpack, face, eyes, hat, scarf and the hood behind the neck. The shadow of the head is that of something simpler, which nobody sees.
  await expect.poll(() => othersInPicture(other)).toEqual({ seen: 9, unseen: 1 })
  await other.page.screenshot({ path: 'test-results/rooms-other-walker.png' })
  // It begins to rain, and the hood goes over the head. It throws a shadow of its own there.
  await page.evaluate(() => window.__strumyk!.set({ weather: 'rain', intensity: 1 }))
  await expect.poll(() => othersInPicture(other), { timeout: 30_000 }).toEqual({ seen: 9, unseen: 2 })
  await other.page.screenshot({ path: 'test-results/rooms-hood.png' })
  await other.page.evaluate(() => { const g = window.__strumyk!; g.look(g.state().yaw + Math.PI, 0) })
  await expect.poll(async () => (await othersInPicture(other)).seen).toBe(0)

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

test('walkers have names: each reads that of the other over their head, and wears something else', async ({ game, browser }) => {
  test.setTimeout(120_000)
  const { page } = game
  await game.open(`${LOOK}&name=Anna`)
  await game.menu()
  await expect(page.getByTestId('player-name')).toHaveValue('Anna')
  await page.getByTestId('room-start').click()
  await expect(page.getByTestId('room-current')).toContainText('you are alone in it')
  const address = (await page.getByTestId('room-address').textContent())!

  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  await other.page.goto(`${address}&test=1&quality=low&name=Bob`)
  await other.started()
  await expect.poll(async () => (await other.state()).room?.status).toBe('together')
  await page.getByTestId('play').click()
  await expect.poll(async () => (await other.state()).companions[0]?.name).toBe('Anna')
  await expect.poll(async () => (await game.state()).companions[0]?.name).toBe('Bob')

  // Each wears what the other sees them in, and not the same.
  const [mine, theirs] = [await game.state(), await other.state()]
  expect(theirs.companions[0]!.look).toEqual(mine.look)
  expect(mine.companions[0]!.look).toEqual(theirs.look)
  expect(mine.look.jacket).not.toEqual(theirs.look.jacket)

  // The second player looks the first one in the face: the name stands over their head, in the upper half of the picture.
  const faceOf = (who: { feet: { x: number; y: number; z: number } }) => [who.feet.x, who.feet.y + 1.7, who.feet.z] as const
  const lookAtFirst = () => other.page.evaluate(([x, y, z]) => { const g = window.__strumyk!; g.lookAt(x!, y!, z!); g.advance(0.1) }, faceOf(mine))
  await lookAtFirst()
  const tag = other.page.getByTestId('name-tag')
  await expect(tag).toHaveText('Anna')
  await expect(tag).toBeVisible()
  const box = (await tag.boundingBox())!
  expect(Math.abs(box.x + box.width / 2 - 500)).toBeLessThan(80)
  expect(box.y).toBeGreaterThan(0)
  expect(box.y + box.height).toBeLessThan(320)
  await other.page.screenshot({ path: 'test-results/rooms-name-tag.png' })
  // Nobody reads their own name over their own head: the first one sees that of the second, and no other.
  await page.evaluate(([x, y, z]) => { const g = window.__strumyk!; g.lookAt(x!, y!, z!); g.advance(0.1) }, faceOf(theirs))
  await expect(page.getByTestId('name-tag')).toHaveCount(1)
  await expect(page.getByTestId('name-tag')).toHaveText('Bob')

  // With the back to them there is no name in the picture.
  await other.page.evaluate(() => { const g = window.__strumyk!; g.look(g.state().yaw + Math.PI, 0); g.advance(0.1) })
  await expect(tag).toBeHidden()
  await lookAtFirst()
  await expect(tag).toBeVisible()

  // A new name is typed in the settings, and what is no name is not taken.
  await game.menu()
  await page.getByTestId('player-name').fill('Anna Maria')
  await page.getByTestId('player-name').press('Enter')
  await expect(tag).toHaveText('Anna Maria')
  await page.getByTestId('player-name').fill('<b>Anna</b>')
  await page.getByTestId('player-name').press('Enter')
  await expect(page.getByTestId('room-status')).toContainText('A name has letters or digits')
  await expect(page.getByTestId('player-name')).toHaveValue('Anna Maria')
  await expect(tag).toHaveText('Anna Maria')

  // Or made up: two words, and the other reads them at once.
  await page.getByTestId('player-name-new').click()
  await expect(page.getByTestId('player-name')).toHaveValue(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  const madeUp = await page.getByTestId('player-name').inputValue()
  expect(madeUp).not.toBe('Anna Maria')
  await expect(tag).toHaveText(madeUp)
  expect((await other.state()).companions[0]!.look).toEqual((await game.state()).look)

  // Whoever leaves takes their name out of the picture.
  await page.getByTestId('room-leave').click()
  await expect(other.page.getByTestId('name-tag')).toHaveCount(0)
  expect(other.errors, 'console errors of the second player').toEqual([])
  await context.close()
})

test('everybody has a name from the first start, and keeps it', async ({ game }) => {
  await game.open(LOOK)
  const { name } = (await game.state()).settings
  expect(name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  await game.page.reload()
  await game.started()
  expect((await game.state()).settings.name).toBe(name)
  // What the address asks for was not kept along with the name.
  const kept = await game.page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('strumyk.settings')).map(([, value]) => JSON.parse(value) as Record<string, unknown>))
  expect(kept).toEqual([{ name }])
})

test('whoever comes into a room finds a deer where the others are, in the season of the room', async ({ game, browser }) => {
  test.setTimeout(120_000)
  await game.open(LOOK)
  // Far from where a new walk begins.
  await game.openGround()
  await game.menu()
  await game.page.getByTestId('room-start').click()
  await expect(game.page.getByTestId('room-current')).toContainText('you are alone in it')
  const address = (await game.page.getByTestId('room-address').textContent())!

  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  await other.page.goto(`${address}&test=1&quality=low&season=summer&weather=clear`)
  await other.started()
  expect((await other.state()).room?.status).toBe('together')
  const { feet } = await other.state()
  const deer = (await other.page.evaluate(() => window.__strumyk!.animals())).filter(({ look }) => look.startsWith('roe'))
  expect(deer.map(({ look }) => look)).toContain('roeWinter')
  expect(Math.min(...deer.map(({ x, z }) => Math.hypot(x - feet.x, z - feet.z)))).toBeLessThan(18)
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
  await other.page.goto(`${new URL(address).origin}${TEST_PAGE}&quality=low${LOOK}`)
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
  await expect(page.getByTestId('room-password')).toContainText(/Password: [a-z]+(-[a-z]+){3}\./)
  const address = (await page.getByTestId('room-address').textContent())!
  expect(address).toMatch(/\?room=[a-z-]+#key=[a-z-]+$/)

  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
  const other = new GamePage(await context.newPage())
  const [withoutKey] = address.split('#')
  await other.page.goto(`${withoutKey}&test=1&quality=low`)
  // Told before the walk begins, and still to be read in the settings.
  await expect(other.page.getByTestId('closed-door')).toContainText('needs a password', { timeout: 30_000 })
  await expect(other.page.getByTestId('loading')).toBeHidden()
  await other.page.getByTestId('door-alone').click()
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
