import type { Page } from '@playwright/test'
import { expect, test, type GamePage } from './game'

const LOOK = '&season=lateAutumn&weather=overcast&wind=0'
/** Stones that somebody asked for have the numbers behind all things of the forest and the shovel. */
const givenStones = (page: Page) => page.evaluate(() => {
  const game = window.__strumyk!
  const { shovelId } = game.state()
  return game.items().filter(({ id }) => id > shovelId)
})
/** On open ground, looking down at a place two and a half metres ahead. */
const lookAtOpenGround = async (game: GamePage) => {
  await game.openGround()
  await game.page.evaluate(() => {
    const g = window.__strumyk!
    const { feet } = g.state()
    g.lookAt(feet.x + 2.5, feet.y, feet.z)
    g.advance(0.05)
  })
}

test('a stroke opens a line, and the command in it brings a small heap of stones', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await lookAtOpenGround(game)
  const before = await game.state()
  await page.keyboard.press('/')
  await expect(page.getByTestId('terminal')).toBeVisible()
  await expect(page.getByTestId('terminal-line')).toBeFocused()
  await expect(page.getByTestId('terminal-line')).toHaveValue('/')
  // Letters that are keys of the game: i opens the backpack and m the settings.
  await page.keyboard.type('give-me-stones')
  await expect(page.getByTestId('terminal-line')).toHaveValue('/give-me-stones')
  expect((await game.state()).playing).toBe(false)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('terminal')).toBeHidden()
  await expect(page.getByTestId('notice')).toHaveText('Here are some stones.')
  await game.advance(4)
  const [after, stones] = [await game.state(), await givenStones(page)]
  expect(after).toMatchObject({ playing: true, yaw: before.yaw, pitch: before.pitch })
  expect(stones.length).toBeGreaterThan(8)
  for (const { kind, x, z } of stones) {
    expect(kind).toBe('rock')
    expect(Math.hypot(x - before.feet.x - 2.5, z - before.feet.z)).toBeLessThan(1.8)
  }
  await game.hold('KeyS', 300)
  expect((await game.state()).feet.x).not.toBeCloseTo(before.feet.x, 2)
})

test('the line helps, explains what it does not know, and closes', async ({ game }) => {
  const { page } = game
  const [terminal, line, answer] = [page.getByTestId('terminal'), page.getByTestId('terminal-line'), page.getByTestId('terminal-answer')]
  await game.open(LOOK)
  await page.keyboard.press('/')
  await page.keyboard.type('fly')
  await page.keyboard.press('Enter')
  await expect(answer).toHaveText('There is no command /fly. Type /help to see them all.')
  await page.keyboard.type('g')
  await page.keyboard.press('Tab')
  await expect(line).toHaveValue('/give-me-stones')
  await page.keyboard.press('ArrowUp')
  await expect(line).toHaveValue('/fly')
  await page.keyboard.press('Escape')
  await expect(terminal).toBeHidden()
  expect((await game.state()).playing).toBe(true)
  // Enter without a command is a way out as well, and so is a click on the picture.
  await page.keyboard.press('/')
  await page.keyboard.press('Enter')
  await expect(terminal).toBeHidden()
  await page.keyboard.press('/')
  await page.locator('#view').click({ position: { x: 700, y: 200 } })
  await expect(terminal).toBeHidden()
  expect((await game.state()).playing).toBe(true)
  expect(await givenStones(page)).toEqual([])
})

test('letters typed into a name are no keys of the game', async ({ game }) => {
  const { page } = game
  await game.open(LOOK)
  await game.menu()
  await page.getByTestId('player-name').fill('')
  await page.getByTestId('player-name').pressSequentially('Mimi')
  await expect(page.getByTestId('player-name')).toHaveValue('Mimi')
  await expect(page.getByTestId('play')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('play')).toBeHidden()
})
