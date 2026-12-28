import type { GamePage } from './game'

/** Stand on dry ground with ice in reach of a kick, and return where the boot will land. */
export const besideIce = (game: GamePage) => game.page.evaluate(() => {
  const g = window.__strumyk!
  for (let x = 60; x < 100; x += 0.5) for (const side of [-1, 1]) for (let d = 0.8; d < 2.4; d += 0.1) {
    if (g.water(x, side * d).depth > 0.002) continue
    g.standAt(x, g.zAt(x, side * d))
    g.look(side > 0 ? 0 : Math.PI, -0.85)
    g.advance(0.05)
    const target = g.kickTarget()
    if (target?.type === 'ice') return target.position
  }
  throw new Error('no ice within reach of dry ground')
})
export const iceAt = (game: GamePage, at: { readonly x: number; readonly z: number }) =>
  game.page.evaluate(({ x, z }) => window.__strumyk!.iceAt(x, z), at)
/** How much the ice there takes, in kicks. */
export const iceStrengthAt = (game: GamePage, at: { readonly x: number; readonly z: number }) =>
  game.page.evaluate(({ x, z }) => window.__strumyk!.iceStrengthAt(x, z), at)
