import { expect, test, type GamePage } from './game'

const QUIET = '&season=lateAutumn&weather=overcast&wind=0'

/** Lays the rock that is closest to this weight in front of the boots, kilograms, and looks at it. Returns its number. */
const layRock = async (game: GamePage, mass: number): Promise<number> => {
  await game.openGround()
  return game.page.evaluate((wanted) => {
    const g = window.__strumyk!
    const { feet } = g.state()
    const rock = g.items().filter(({ kind }) => kind === 'rock').sort((a, b) => Math.abs(a.mass - wanted) - Math.abs(b.mass - wanted))[0]!
    g.moveItem(rock.id, feet.x + 0.75, feet.y + 0.3, feet.z)
    g.advance(1.5)
    const { x, y, z } = g.items().find(({ id }) => id === rock.id)!
    g.lookAt(x, y, z)
    g.advance(0.1)
    return rock.id
  }, mass)
}

/** Holds the key while so much time passes in the forest, and tells how far the rock went, metres. */
const wayPushed = async (game: GamePage, id: number, seconds: number): Promise<number> => {
  const from = await game.item(id)
  await game.page.keyboard.down('KeyX')
  await game.advance(seconds)
  const to = await game.item(id)
  return Math.hypot(to.x - from.x, to.z - from.z)
}

test.beforeEach(async ({ game }) => { await game.open(QUIET) })

test('the key for kicking, held down, pushes a rock ahead until it is let go', async ({ game }) => {
  const id = await layRock(game, 14)
  await expect(game.page.getByTestId('prompt')).toContainText('Hold to push or pull it')
  const { feet } = await game.state()
  expect(await wayPushed(game, id, 3)).toBeGreaterThan(0.7)
  expect((await game.state()).feet.x - feet.x).toBeGreaterThan(0.4)
  await game.page.keyboard.up('KeyX')
  await game.advance(1)
  const left = await game.item(id)
  await game.advance(1)
  const later = await game.item(id)
  expect(Math.hypot(later.x - left.x, later.z - left.z)).toBeLessThan(0.05)
})

test('with a stick in the hand a boot pushes the rock, and the hand keeps the stick', async ({ game }) => {
  await game.presentItem('stick')
  await game.page.keyboard.press('KeyE')
  await game.advance(1.5)
  const { hands } = await game.state()
  expect(hands.mode).toBe('holding')
  const id = await layRock(game, 14)
  expect(await wayPushed(game, id, 4)).toBeGreaterThan(0.4)
  await game.page.keyboard.up('KeyX')
  await game.advance(1)
  expect((await game.state()).hands).toEqual(hands)
})

test('somebody who walks back with the key held down pulls the rock along', async ({ game }) => {
  const id = await layRock(game, 14)
  const before = await game.item(id)
  await game.page.keyboard.down('KeyX')
  await game.advance(1)
  await game.page.keyboard.down('KeyS')
  await game.advance(4)
  await game.page.keyboard.up('KeyS')
  await game.page.keyboard.up('KeyX')
  await game.advance(0.5)
  const [{ feet }, after] = [await game.state(), await game.item(id)]
  // The player looks toward +x.
  expect(after.x).toBeLessThan(before.x - 0.5)
  expect(Math.hypot(after.x - feet.x, after.z - feet.z)).toBeLessThan(1.5)
})

test('the heaviest rock moves as well, only slowly', async ({ game }) => {
  const id = await layRock(game, 99)
  const way = await wayPushed(game, id, 4)
  await game.page.keyboard.up('KeyX')
  expect(way).toBeGreaterThan(0.4)
  expect(way).toBeLessThan(2.2)
})
