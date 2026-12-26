import type { AnimalKind } from '../src/config/fauna'
import { expect, test, type GamePage } from './game'

/** Somewhere along the stream there is room for everybody. */
const PLACES = [66, 80, 92, 24, 205, 540, 580] as const

/** Lets somebody come to a player who looks for a place where they do. */
const invite = (game: GamePage, kind: AnimalKind): Promise<boolean> => game.page.evaluate(({ kind, places }) => {
  const api = window.__strumyk!
  return places.some((x) => {
    api.teleport(x, -3)
    api.look(-Math.PI / 2, 0)
    api.advance(0.1)
    return Array.from({ length: 6 }).some(() => api.summon(kind))
  })
}, { kind, places: PLACES })

const VISITORS: Readonly<Record<string, readonly AnimalKind[]>> = {
  spring: ['blackbird', 'kingfisher', 'mallards', 'cranes'],
  summer: ['squirrel', 'roeDeer', 'wildBoar', 'hedgehog', 'buzzard'],
  autumn: ['jay', 'woodpecker', 'hare'],
  lateAutumn: ['fox', 'geese'],
  winter: ['bullfinches', 'tits', 'roeDeer', 'squirrel'],
}

for (const [season, kinds] of Object.entries(VISITORS)) {
  test(`${season}: animals come, move and can be drawn with their fur`, async ({ game }) => {
    await game.open(`&quality=medium&season=${season}&weather=clear`)
    for (const kind of kinds) {
      const known = new Set((await game.page.evaluate(() => window.__strumyk!.animals())).map(({ id }) => id))
      const guests = async () => (await game.page.evaluate(() => window.__strumyk!.animals())).filter(({ id }) => !known.has(id))
      expect(await invite(game, kind), kind).toBe(true)
      // The first bird of a flock may be a moment late.
      await expect.poll(async () => (await guests()).length, kind).toBeGreaterThan(0)
      const before = await guests()
      await game.page.waitForTimeout(700)
      const after = await guests()
      const moved = after.some((animal) => {
        const old = before.find(({ id }) => id === animal.id)
        return old !== undefined && Math.hypot(old.x - animal.x, old.y - animal.y, old.z - animal.z) > 0.05
      })
      expect(moved, kind).toBe(true)
    }
  })
}

test('butterflies fly in the summer sun and nobody in winter', async ({ game }) => {
  await game.open('&season=summer&weather=clear')
  await expect.poll(() => game.page.evaluate(() => window.__strumyk!.insects())).toBeGreaterThan(10)
  await game.menu()
  await game.page.getByTestId('season-winter').click()
  await game.page.keyboard.press('Tab')
  await expect.poll(() => game.page.evaluate(() => window.__strumyk!.insects())).toBe(0)
})

test('a deer runs away from somebody who comes too close', async ({ game }) => {
  await game.open('&season=summer&weather=clear')
  expect(await invite(game, 'roeDeer')).toBe(true)
  const seen = await game.page.evaluate(() => {
    const api = window.__strumyk!
    const actions = new Set<string>()
    for (let n = 0; n < 120; n++) {
      const deer = api.animals().find(({ look }) => look.startsWith('roe'))
      if (!deer) break
      // Always a few steps behind it.
      if (n > 10) api.standAt(deer.x - 5, deer.z)
      api.advance(0.1)
      api.animals().filter(({ look }) => look.startsWith('roe')).forEach(({ action }) => actions.add(action))
    }
    return [...actions]
  })
  expect(seen).toContain('run')
})
