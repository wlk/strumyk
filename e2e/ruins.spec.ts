import { placeIn, TOWER, type Place } from '../src/world/site'
import { expect, test, type GamePage } from './game'

const LANE = TOWER.inner - TOWER.stairs / 2
const UP: readonly Place[] = [[TOWER.door, -4.6], [TOWER.door, -1.6], [-1.95, 0.6], [-1.95, LANE], [LANE, LANE], [LANE, -LANE]]

/** Walk toward places with the real W key, turning the head on the way. Tells which of them were reached. */
const head = async (game: GamePage, places: readonly Place[]): Promise<readonly boolean[]> => {
  await game.page.keyboard.down('KeyW')
  const arrived = await game.page.evaluate((spots) => {
    const strumyk = window.__strumyk!
    return spots.map(([x, z]) => {
      for (let n = 0; n < 600; n++) {
        const { feet } = strumyk.state()
        if (Math.hypot(feet.x - x, feet.z - z) < 0.2) return true
        strumyk.look(Math.atan2(feet.x - x, feet.z - z), 0)
        strumyk.advance(1 / 60)
      }
      return false
    })
  }, places.map(([a, b]) => placeIn(TOWER, a, b)))
  await game.page.keyboard.up('KeyW')
  return arrived
}
const walk = async (game: GamePage, places: readonly Place[]): Promise<void> => { expect(await head(game, places)).toEqual(places.map(() => true)) }

const standAt = (game: GamePage, a: number, b: number): Promise<void> =>
  game.page.evaluate(([x, z]) => { window.__strumyk!.standAt(x, z); window.__strumyk!.advance(0.3) }, placeIn(TOWER, a, b))

test.describe('the ruins', () => {
  test.beforeEach(async ({ game }) => { await game.open() })

  test('two flights of stairs lead to the top of the tower, with a view over the stream', async ({ game }) => {
    await standAt(game, TOWER.door - 1.6, -6.2)
    await expect(game.page.getByTestId('notice')).toContainText('ruins of a tower')
    const ground = (await game.state()).feet.y
    await walk(game, UP)
    expect((await game.state()).feet.y - ground).toBeGreaterThan(5.2)
    await expect(game.page.getByTestId('notice')).toContainText('one sees the stream')
  })

  test('nobody walks or jumps off the top', async ({ game }) => {
    await standAt(game, TOWER.door, -4.6)
    const ground = (await game.state()).feet.y
    await walk(game, UP)
    // Out toward the stream and the pond over the low walls, and off the end of the planks: with the jump key held down.
    await game.page.keyboard.down('Space')
    expect(await head(game, [[LANE, -9], [9, -LANE], [-4, -LANE]])).toEqual([false, false, false])
    await game.page.keyboard.up('Space')
    await game.advance(1)
    expect((await game.state()).feet.y - ground).toBeGreaterThan(5.2)
  })
})
