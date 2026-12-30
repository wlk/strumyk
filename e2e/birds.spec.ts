import { expect, test } from './game'

test('birds pass through the air over somebody who walks', async ({ game, page }) => {
  await game.open('&season=lateAutumn&weather=overcast')
  const seen = await page.evaluate(() => {
    const g = window.__strumyk!
    if (!g.summonBirds('raven', 'over')) return null
    let most = 0
    for (let t = 0; t < 20; t++) {
      g.advance(1)
      most = Math.max(most, g.birds().filter(({ bird, size }) => bird === 'raven' && size > 0.5).length)
    }
    return most
  })
  expect(seen).toBeGreaterThan(0)
})
