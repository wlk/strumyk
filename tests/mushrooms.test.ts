import { describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { HABITS, MUSHROOMS, type MushroomKind } from '../src/config/mushrooms'
import { DEFAULT_SETTINGS, SEASONS, updateSettings, type Season, type Settings } from '../src/config/settings'
import { clamp01 } from '../src/core/math'
import { createLayout } from '../src/world/layout'
import { DEEPEST } from '../src/world/litter'
import { growMushrooms, isUp, type Mushroom } from '../src/world/mushrooms'
import { START } from '../src/world/places'
import { isIndoors, onTrail } from '../src/world/site'
import { brookAt } from '../src/world/spots/brook'
import { wornAt } from '../src/world/spots/path'
import { bedHeight, corridorWidth, halfWidth, streamDistance, WORLD, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'

const layout = createLayout()
const mushrooms = growMushrooms(layout)

const upIn = (patch: Partial<Settings>): readonly number[] => targetEnvironment(updateSettings(DEFAULT_SETTINGS, patch)).mushrooms
const shareOf = (kind: MushroomKind, patch: Partial<Settings>): number => upIn(patch)[MUSHROOMS.indexOf(kind)]!
const visibleIn = (season: Season): readonly Mushroom[] => {
  const up = upIn({ season, weather: 'overcast' })
  return mushrooms.filter((mushroom) => isUp(mushroom, up))
}
const kindsIn = (season: Season): ReadonlySet<MushroomKind> => new Set(visibleIn(season).map(({ kind }) => kind))
/** Mushrooms of one kind that stand close together count once. */
const familiesOf = (some: readonly Mushroom[]): readonly Mushroom[] => some.reduce<readonly Mushroom[]>((found, one) =>
  (found.some(({ kind, at }) => kind === one.kind && Math.hypot(at.x - one.at.x, at.z - one.at.z) < 1.6) ? found : [...found, one]), [])

describe('mushrooms and the year', () => {
  it('there are some in every season, and each season has kinds of its own', () => {
    for (const season of SEASONS) expect(kindsIn(season).size, season).toBeGreaterThanOrEqual(2)
    expect(kindsIn('spring')).toContain('morel')
    expect(kindsIn('summer')).toContain('chanterelle')
    expect(kindsIn('autumn')).toContain('flyAgaric')
    expect(kindsIn('lateAutumn')).toContain('cloudedFunnel')
    expect(kindsIn('winter')).toContain('velvetShank')
    for (const kind of ['morel', 'chanterelle', 'flyAgaric', 'pennyBun'] as const) expect(kindsIn('winter'), kind).not.toContain(kind)
  })

  it('most are up in autumn, few in winter', () => {
    const count = (season: Season) => familiesOf(visibleIn(season)).length
    expect(count('autumn')).toBeGreaterThan(count('spring'))
    expect(count('autumn')).toBeGreaterThan(count('summer'))
    expect(count('autumn')).toBeGreaterThan(count('winter') * 1.5)
  })

  it('snow buries those on the ground, not those on wood', () => {
    expect(shareOf('cloudedFunnel', { season: 'lateAutumn', weather: 'snow' })).toBeLessThan(shareOf('cloudedFunnel', { season: 'lateAutumn', weather: 'fog' }) * 0.5)
    expect(shareOf('oysterMushroom', { season: 'lateAutumn', weather: 'snow' })).toBe(shareOf('oysterMushroom', { season: 'lateAutumn', weather: 'fog' }))
  })

  it('tinder fungus stays all year round', () => {
    for (const season of SEASONS) expect(shareOf('tinderFungus', { season }), season).toBe(1)
  })
})

describe('where mushrooms grow', () => {
  it('in the same places on every load', () => {
    expect(growMushrooms(createLayout())).toEqual(mushrooms)
  })

  it('there are not many: they have to be found', () => {
    const length = WORLD.playMaxX - WORLD.playMinX
    for (const season of SEASONS) {
      const families = familiesOf(visibleIn(season))
      const perHundred = (families.length / length) * 100
      expect(perHundred, season).toBeGreaterThan(1.5)
      expect(perHundred, season).toBeLessThan(12)
      // And they do not crowd in one place.
      for (let x: number = WORLD.playMinX; x < WORLD.playMaxX; x += 10) expect(families.filter(({ at }) => at.x >= x && at.x < x + 10).length, `${season} at ${x}`).toBeLessThanOrEqual(9)
    }
  })

  it('some are near the place where a walk begins, in every season', () => {
    const z = zAt(START.x, START.distance)
    for (const season of SEASONS) expect(visibleIn(season).some(({ at }) => Math.hypot(at.x - START.x, at.z - z) < 25), season).toBe(true)
  })

  it('every kind grows somewhere', () => {
    for (const kind of MUSHROOMS) expect(mushrooms.filter((one) => one.kind === kind).length, kind).toBeGreaterThan(5)
  })

  it('where the player can come near, but not on the trail, in the tower or in the stream', () => {
    for (const { kind, at: { x, y, z } } of mushrooms) {
      const distance = streamDistance(x, z)
      const place = `${kind} at ${x.toFixed(1)}, ${distance.toFixed(1)}`
      expect(Math.abs(distance), place).toBeLessThan(corridorWidth(x, Math.sign(distance)) + 2)
      expect(isIndoors(x, z), place).toBe(false)
      expect(onTrail(x, z), place).toBeLessThan(0.5)
      if (Math.abs(distance) < halfWidth(x) + 0.2) expect(y - bedHeight(x), place).toBeGreaterThan(0.4)
    }
  })

  it('in the soil they stand on the ground, and look out of the leaves', () => {
    const inSoil = mushrooms.filter(({ soil }) => soil)
    expect(inSoil.length).toBeGreaterThan(100)
    for (const { kind, at: { x, y, z } } of inSoil) {
      const above = y - terrainHeight(x, z)
      expect(above, kind).toBeGreaterThan(-0.03)
      expect(above, kind).toBeLessThan(DEEPEST / 2)
    }
  })

  it('in the soil they stay out of trunks, boulders and lying wood', () => {
    for (const { kind, soil, at: { x, z } } of mushrooms) {
      if (!soil) continue
      for (const tree of layout.trees) if (Math.abs(tree.x - x) < 1) expect(Math.hypot(tree.x - x, tree.z - z), kind).toBeGreaterThan(SPECIES[tree.species]!.radius * tree.scale)
      for (const boulder of layout.boulders) expect(Math.hypot(boulder.x - x, boulder.z - z), kind).toBeGreaterThan(boulder.scale * 0.1)
    }
  })

  it('on wood they sit on its surface, beside the way over a trunk', () => {
    const onWood = mushrooms.filter(({ soil }) => !soil)
    expect(onWood.length).toBeGreaterThan(100)
    const segments = layout.wood.filter(({ solid }) => solid).flatMap(({ nodes }) => nodes.slice(1).map((b, n) => ({ a: nodes[n]!, b })))
    for (const { kind, at } of onWood) {
      const nearest = segments.map(({ a, b }) => {
        const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z]
        const t = clamp01(((at.x - a.x) * dx + (at.y - a.y) * dy + (at.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz))
        const [ox, oy, oz] = [at.x - a.x - dx * t, at.y - a.y - dy * t, at.z - a.z - dz * t]
        const away = Math.hypot(ox, oy, oz)
        return { gap: Math.abs(away - (a.r + (b.r - a.r) * t)), onTop: oy / away }
      }).reduce((best, one) => (one.gap < best.gap ? one : best))
      expect(nearest.gap, kind).toBeLessThan(0.05)
      expect(nearest.onTop, kind).toBeLessThan(0.95)
      expect(at.y, kind).toBeGreaterThan(terrainHeight(at.x, at.z))
    }
  })

  it('on wood no family grows through another one', () => {
    const onWood = mushrooms.filter(({ soil }) => !soil)
    const tooClose = onWood.flatMap(({ kind, at }) => onWood
      .filter((other) => other.kind !== kind && Math.hypot(other.at.x - at.x, other.at.y - at.y, other.at.z - at.z) < 0.17)
      .map((other) => `${kind} and ${other.kind} at ${at.x.toFixed(1)}`))
    expect([...new Set(tooClose)]).toEqual([])
  })

  it('the places of the photos stay as the photos show them, with the bracket fungi they already have', () => {
    const { spots } = layout
    const near = (place: { readonly x: number; readonly y: number; readonly z: number }, metres: number) =>
      mushrooms.filter(({ at }) => Math.hypot(at.x - place.x, at.y - place.y, at.z - place.z) < metres).map(({ kind }) => kind)
    expect(spots.brackets.flatMap((bracket) => near(bracket, 0.3))).toEqual([])
    expect(spots.cuts.flatMap(({ center }) => near(center, 0.3))).toEqual([])
    const [x, z] = spots.shelter.middle
    expect(near({ x, y: terrainHeight(x, z), z }, 1)).toEqual([])
  })

  it('none stand in the side brook or on the path across the slope', () => {
    const inSoil = mushrooms.filter(({ soil }) => soil)
    expect(inSoil.filter(({ at: { x, z } }) => brookAt(x, z) > 0.3 || wornAt(x, z) > 0.3).map(({ kind }) => kind)).toEqual([])
  })

  it('kinds of the soil never grow on wood', () => {
    for (const { kind, soil } of mushrooms) if (HABITS[kind].on === 'soil') expect(soil, kind).toBe(true)
  })
})
