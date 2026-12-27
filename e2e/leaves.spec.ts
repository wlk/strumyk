import { expect, test } from './game'
import { fallingLeaves, intoLeaves, leavesAhead, leavesInMotion } from './leaves'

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

test('in autumn leaves fall from the trees and come to rest, in summer they stay there', async ({ game }) => {
  await game.open('&season=autumn&weather=overcast&wind=0.3')
  const before = await fallingLeaves(game)
  expect(before.inAir).toBeGreaterThan(15)
  await expect.poll(async () => (await fallingLeaves(game)).lying).toBeGreaterThan(before.lying)
  await game.page.evaluate(() => {
    window.__strumyk!.set({ season: 'summer' })
    window.__strumyk!.settle()
  })
  // Those that are on their way come down first.
  await expect.poll(async () => (await fallingLeaves(game)).inAir, { timeout: 30_000 }).toBeLessThan(6)
})

test('a tree that is shaken in autumn loses leaves', async ({ game }) => {
  await game.open('&season=autumn&weather=overcast&wind=0')
  await game.faceTree(1.3)
  await expect(game.page.getByTestId('prompt')).toContainText('Shake the tree')
  // How many let go in two seconds without and with a shake.
  const fallenIn = async (act: () => Promise<void>): Promise<number> => {
    const count = () => game.page.evaluate(() => window.__strumyk!.fallingLeaves().fallen)
    const from = await count()
    await act()
    await game.page.waitForTimeout(2000)
    return (await count()) - from
  }
  const usual = await fallenIn(async () => {})
  expect(await fallenIn(() => game.page.keyboard.press('KeyE'))).toBeGreaterThan(usual + 8)
})
