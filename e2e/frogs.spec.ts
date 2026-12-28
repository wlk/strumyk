import { expect, test, type GamePage } from './game'

/** On the bank of the pond, long enough for the first frogs to be there. */
const visitPond = (game: GamePage): Promise<void> => game.page.evaluate(() => {
  const api = window.__strumyk!
  api.teleport(132, 7)
  api.advance(20)
})
const doingOf = (game: GamePage, id: number) => game.page.evaluate((n) => window.__strumyk!.frogs().find((frog) => frog.id === n)?.doing ?? 'gone', id)

/** Stands some metres away from a frog that sits, with dry and open ground between the two, and looks at it. Returns its number. */
const standBefore = (game: GamePage, metres: number): Promise<number | null> => game.page.evaluate((away) => {
  const api = window.__strumyk!
  const trees = api.trees()
  const isOpen = (x: number, z: number): boolean => api.water(x, z - api.zAt(x, 0)).depth === 0 && trees.every((tree) => Math.hypot(tree.x - x, tree.z - z) > 0.9)
  for (const { id, x, z } of api.frogs().filter(({ doing }) => doing === 'sits')) for (let n = 0; n < 16; n++) {
    const [dx, dz] = [Math.cos((n * Math.PI) / 8), Math.sin((n * Math.PI) / 8)]
    if (![0.3, 0.5, 0.7, 0.9, 1].every((share) => isOpen(x + dx * away * share, z + dz * away * share))) continue
    api.standAt(x + dx * away, z + dz * away)
    api.advance(0.3)
    const frog = api.frogs().find((other) => other.id === id)
    if (frog?.doing !== 'sits') continue
    api.lookAt(frog.x, frog.y, frog.z)
    return id
  }
  return null
}, metres)

for (const [season, quality] of [['spring', 'medium'], ['summer', 'low']] as const) {
  test(`${season}: frogs sit at the pond and leap into it when somebody walks up to them`, async ({ game }) => {
    await game.open(`&quality=${quality}&season=${season}&weather=overcast`)
    await visitPond(game)
    const id = await standBefore(game, 5)
    expect(id).not.toBeNull()
    await game.page.waitForTimeout(500)
    expect(await doingOf(game, id!)).toBe('sits')
    await game.page.keyboard.down('KeyW')
    await expect.poll(() => doingOf(game, id!), { timeout: 8000 }).toMatch(/leaps|dives|hides/)
    await game.page.keyboard.up('KeyW')
    await expect.poll(() => doingOf(game, id!), { timeout: 8000 }).toBe('hides')
  })
}

test('spawn lies in the pond in spring, and in winter there is neither spawn nor frog', async ({ game }) => {
  await game.open('&season=spring&weather=overcast')
  await visitPond(game)
  const count = () => game.page.evaluate(() => ({ spawn: window.__strumyk!.spawn().length, frogs: window.__strumyk!.frogs().length }))
  const spring = await count()
  expect(spring.spawn).toBeGreaterThan(0)
  expect(spring.frogs).toBeGreaterThan(0)
  await game.menu()
  await game.page.getByTestId('season-winter').click()
  await game.page.keyboard.press('Tab')
  await expect.poll(count, { timeout: 20_000 }).toEqual({ spawn: 0, frogs: 0 })
})
