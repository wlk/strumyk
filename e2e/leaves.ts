import type { GamePage } from './game'

/** Stand where fallen leaves lie more than 8 cm deep for a metre in every direction, and look down at them. */
export const intoLeaves = (game: GamePage): Promise<void> => game.page.evaluate(() => {
  const g = window.__strumyk!
  g.teleport(90.5, 4)
  g.look(-Math.PI / 2, -0.8)
  g.advance(0.3)
})
export const leavesInMotion = (game: GamePage) => game.page.evaluate(() => window.__strumyk!.leavesInMotion())
/** How high leaves lie that far ahead of the player, who looks along +x. */
export const leavesAhead = (game: GamePage, distance: number) => game.page.evaluate((ahead) => {
  const g = window.__strumyk!
  const { x, z } = g.state().feet
  return g.leavesAt(x + ahead, z)
}, distance)
/** Leaves that came from the trees: in the air, on the ground, on the water, and all that have let go. */
export const fallingLeaves = (game: GamePage) => game.page.evaluate(() => window.__strumyk!.fallingLeaves())
