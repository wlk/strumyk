import { expect, test, type GamePage } from './game'

const LOOK = '&season=lateAutumn&weather=overcast&wind=0&shovel=2'
/** Where a new walk begins, metres along the stream. */
const START_X = 9.3

/** Something that loads the page again, until the walk has begun. */
const reloading = async (game: GamePage, act: () => Promise<unknown>): Promise<void> => {
  await Promise.all([game.page.waitForEvent('load'), act()])
  await game.started()
}
const openList = async (game: GamePage): Promise<void> => {
  await game.menu()
  await game.page.getByTestId('walks').click()
}
const feet = async (game: GamePage) => (await game.state()).feet

test('the walk goes on after a reload, with everything that was changed', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  const rock = await game.presentItem('rock')
  await page.keyboard.press('KeyE')
  await page.keyboard.press('KeyR')
  const heap = await page.evaluate(() => {
    const g = window.__strumyk!
    const x = g.state().feet.x + 4
    g.heap(x, -4, 0.03)
    g.look(1.2, -0.3)
    g.advance(0.2)
    return { x, z: g.zAt(x, -4), height: g.dugAt(x, g.zAt(x, -4)) }
  })
  expect(heap.height).toBeGreaterThan(0.05)
  const before = await game.state()

  await reloading(game, () => page.reload())
  await expect(page.getByTestId('notice')).toContainText('goes on where you left it')
  const after = await game.state()
  expect(Math.hypot(after.feet.x - before.feet.x, after.feet.z - before.feet.z)).toBeLessThan(0.2)
  expect(after.yaw).toBeCloseTo(1.2, 2)
  expect(after.pitch).toBeCloseTo(-0.3, 2)
  expect(after.backpack.slots[0]?.items.map(({ id }) => id)).toEqual([rock])
  expect(await page.evaluate(({ x, z }) => window.__strumyk!.dugAt(x, z), heap)).toBeCloseTo(heap.height, 2)
  await page.keyboard.press('Digit1')
  await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
})

test('several walks: begin a new one, and go back to the first', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.openGround()
  const { x } = await feet(game)
  await openList(game)
  await expect(page.getByTestId('walk-1')).toContainText('This walk')
  await expect(page.getByTestId('walk-1')).toContainText('Floodplain')
  await expect(page.getByTestId('walk-1')).toContainText(/ played, \d+ m walked, saved /)
  await expect(page.getByTestId('walks-totals')).toBeHidden()
  await reloading(game, () => page.getByTestId('walk-new').click())
  expect(Math.abs((await feet(game)).x - START_X)).toBeLessThan(1)

  await openList(game)
  await expect(page.getByTestId('walks')).toHaveText('Saved walks (2)')
  await expect(page.getByTestId('walks-totals')).toHaveText(/^All walks together: .+ played, \d+ m walked\.$/)
  await expect(page.getByTestId('walk-2')).toContainText('Ravine')
  await reloading(game, () => page.getByTestId('walk-1-change').click())
  expect(Math.abs((await feet(game)).x - x)).toBeLessThan(0.5)
})

test('starting again asks first, and then the forest is as it was', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.openGround()
  await openList(game)
  const again = page.getByTestId('walk-1-remove')
  await expect(again).toHaveText('Start again')
  await again.click()
  await expect(again).toHaveText('Really delete?')
  expect((await feet(game)).x).toBeGreaterThan(40)
  await reloading(game, () => again.click())
  expect(Math.abs((await feet(game)).x - START_X)).toBeLessThan(1)
  await openList(game)
  await expect(page.getByTestId('walks')).toHaveText('Saved walks (1)')
})

test('a copy can be kept and deleted, and all walks at once', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.openGround()
  await openList(game)
  await page.getByTestId('walk-copy').click()
  await expect(page.getByTestId('walks')).toHaveText('Saved walks (2)')
  await page.getByTestId('walk-2-remove').click()
  await page.getByTestId('walk-2-remove').click()
  await expect(page.getByTestId('walks')).toHaveText('Saved walks (1)')
  await expect(page.getByTestId('walk-clear')).toBeHidden()
  await page.getByTestId('walk-copy').click()
  await page.getByTestId('walk-clear').click()
  await reloading(game, () => page.getByTestId('walk-clear').click())
  expect(Math.abs((await feet(game)).x - START_X)).toBeLessThan(1)
  await openList(game)
  await expect(page.getByTestId('walks')).toHaveText('Saved walks (1)')
})

test('the list works from the keyboard alone', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.menu()
  await expect(page.getByTestId('play')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('walks')).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('walk-new')).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('walks')).toHaveText('Saved walks (2)')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('play')).toBeHidden()
  expect((await game.state()).playing).toBe(true)
})

test('a broken save does not keep anybody out of the forest', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await openList(game)
  await page.evaluate(() => {
    // The page saves once more when it is left: let that fail as well.
    localStorage.setItem('strumyk.walk.v1.1', '{"seconds":')
    Storage.prototype.setItem = () => { throw new Error('No room') }
  })
  await reloading(game, () => page.reload())
  await expect(page.getByTestId('notice')).toContainText('could not be read')
  expect(Math.abs((await feet(game)).x - START_X)).toBeLessThan(1)
})

test('without room for the walk the game says so and goes on', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('No room') } })
  await openList(game)
  await expect(page.getByTestId('notice')).toContainText('could not be saved')
  await page.getByTestId('walk-new').click()
  await expect(page.getByText('no room left', { exact: false }).last()).toBeVisible()
  await page.getByTestId('play').click()
  expect((await game.state()).playing).toBe(true)
})

test('an old tab does not write over the walk that went on in a new one', async ({ game, context }) => {
  const { page } = game
  await game.open(LOOK)
  await game.menu()
  const other = await context.newPage()
  await other.goto(page.url())
  await other.waitForFunction(() => window.__strumyk?.ready && window.__strumyk.state().playing, undefined, { timeout: 30_000 })
  await other.evaluate(() => { window.__strumyk!.teleport(70, 4); window.__strumyk!.advance(0.3) })
  await other.keyboard.press('Tab')
  await expect(other.getByTestId('play')).toBeVisible()
  await other.close()

  await page.bringToFront()
  await page.getByTestId('walks').click()
  await page.getByTestId('walk-copy').click()
  await expect(page.locator('.status')).toContainText('another tab')
  await expect(page.getByTestId('walk-1')).toContainText('Floodplain')
  await reloading(game, () => page.getByTestId('walk-1-change').click())
  expect((await feet(game)).x).toBeGreaterThan(60)
})
