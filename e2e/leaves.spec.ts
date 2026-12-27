import { expect, test } from './game'
import { intoLeaves, leavesAhead, leavesInMotion } from './leaves'

const LOOK = '&season=lateAutumn&weather=overcast&wind=0'

test('boots push fallen leaves aside with every step, and they come to rest again', async ({ game }) => {
  await game.open(LOOK)
  await intoLeaves(game)
  await expect.poll(() => leavesInMotion(game)).toBe(0)
  await game.page.keyboard.down('KeyW')
  await expect.poll(() => leavesInMotion(game), { intervals: [30] }).toBeGreaterThan(8)
  await game.page.keyboard.up('KeyW')
  await expect.poll(() => leavesInMotion(game)).toBe(0)
})

test('a kick throws leaves up and leaves a gap, also with full hands', async ({ game }) => {
  await game.open(LOOK)
  await game.presentItem('rock')
  await game.page.keyboard.press('KeyE')
  await expect(game.page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
  await intoLeaves(game)
  await expect.poll(() => leavesAhead(game, 0.5)).toBeGreaterThan(0.05)
  const before = await leavesAhead(game, 0.5)
  await game.page.keyboard.press('KeyX')
  await expect.poll(() => leavesInMotion(game), { intervals: [30] }).toBeGreaterThan(15)
  await expect.poll(() => leavesInMotion(game)).toBe(0)
  expect(await leavesAhead(game, 0.5)).toBeLessThan(before * 0.7)
})
