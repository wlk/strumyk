import { describe, expect, it } from 'vitest'
import { isOnCliff } from '../src/world/canyon'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, SEASONS, type Season } from '../src/config/settings'
import { Ground } from '../src/world/ground'
import { DEEP, DEEPEST, litterDepth } from '../src/world/litter'
import { TOWER } from '../src/world/site'
import { halfWidth, zAt } from '../src/world/stream'
import { terrainMasks } from '../src/world/terrain'

const FOREST: readonly (readonly [from: number, to: number])[] = [[2, 40], [52, 110], [-420, -350]]
/** Depths on dry land along a stretch of the stream, up to 11 m from it, and not on the walls of the canyon. */
const depths = (from: number, to: number): readonly number[] => {
  const found: number[] = []
  for (let x = from; x < to; x += 0.43) for (let d = -11; d < 11; d += 0.51) if (Math.abs(d) > halfWidth(x) + 0.1 && !isOnCliff(x, zAt(x, d), 0)) found.push(litterDepth(x, zAt(x, d)))
  return found
}
const share = (all: readonly number[], is: (depth: number) => boolean) => all.filter(is).length / all.length

describe('fallen leaves', () => {
  it('lie deep in many places of the forest, and thin in others', () => {
    for (const stretch of FOREST) {
      const all = depths(...stretch)
      expect(share(all, (depth) => depth > DEEP), `deep from ${stretch[0]}`).toBeGreaterThan(0.3)
      expect(share(all, (depth) => depth > 0.09), `very deep from ${stretch[0]}`).toBeGreaterThan(0.05)
      expect(share(all, (depth) => depth < DEEP * 0.7), `thin from ${stretch[0]}`).toBeGreaterThan(0.15)
      expect(Math.max(...all)).toBeLessThanOrEqual(DEEPEST)
      expect(Math.min(...all)).toBeGreaterThanOrEqual(0)
    }
  })

  it('do not lie in the stream or in the tower, and only single ones on bare ground and in the meadow', () => {
    for (let x = 2; x < 110; x += 0.7) for (const d of [-0.9, 0, 0.9]) expect(litterDepth(x, zAt(x, d * halfWidth(x)))).toBe(0)
    expect(litterDepth(TOWER.x, TOWER.z)).toBe(0)
    let bare = 0
    for (let x = 2; x < 110; x += 0.31) for (let d = 1; d < 6; d += 0.37) {
      const { sand, soil } = terrainMasks(x, zAt(x, d))
      if (Math.max(sand, soil) < 0.7) continue
      bare++
      expect(litterDepth(x, zAt(x, d))).toBeLessThan(0.01)
    }
    expect(bare).toBeGreaterThan(20)
    expect(Math.max(...depths(200, 250))).toBeLessThan(DEEP)
  })

  it('rot in spring and summer', () => {
    const left = (season: Season) => targetEnvironment({ ...DEFAULT_SETTINGS, season }).fallenLeaves
    for (const season of SEASONS) {
      expect(left(season)).toBeGreaterThan(0.2)
      expect(left(season)).toBeLessThanOrEqual(1)
    }
    expect(left('lateAutumn')).toBe(1)
    expect(left('spring')).toBeLessThan(left('autumn'))
    expect(left('summer')).toBeLessThan(left('spring'))
  })
})

describe('the height of the ground for many small things', () => {
  it('is nearly the exact one, also where somebody dug', () => {
    const ground = new Ground({ minX: 50, maxX: 66 })
    ground.dig(58, zAt(58, -5))
    let worst = 0
    for (let x = 51; x < 65; x += 0.073) for (let d = -9; d < 9; d += 0.31) worst = Math.max(worst, Math.abs(ground.nearHeight(x, zAt(x, d)) - ground.heightAt(x, zAt(x, d))))
    expect(worst).toBeLessThan(0.02)
    expect(ground.nearHeight(58, zAt(58, -5))).toBeLessThan(ground.heightAt(58.6, zAt(58, -5)) - 0.05)
  })

  it('is the exact one outside of the grid and where nothing was prepared', () => {
    const whole = new Ground()
    expect(whole.nearHeight(60, 3)).toBe(whole.heightAt(60, 3))
    const part = new Ground({ minX: 50, maxX: 66 })
    for (const [x, z] of [[49, 3], [70, 3], [58, 15], [58, -20]] as const) expect(part.nearHeight(x, z)).toBe(part.heightAt(x, z))
  })
})
