import { expect, test } from './game'

test('the flow slider changes the stream in front of the player within seconds', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  const depth = () => game.page.evaluate(() => window.__strumyk!.water(70, 0).depth)
  const before = await depth()
  await game.page.keyboard.press('Tab')
  const slider = game.page.getByRole('slider', { name: 'Stream flow' })
  await slider.press('End')
  await game.page.getByTestId('play').click()
  await expect.poll(depth, { timeout: 12_000 }).toBeGreaterThan(before * 1.7)
  await game.page.keyboard.press('Tab')
  await slider.press('Home')
  await game.page.getByTestId('play').click()
  await expect.poll(depth, { timeout: 12_000 }).toBeLessThan(before * 0.8)
})
