import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { targetEnvironment, type EnvironmentState } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings, type Season } from '../src/config/settings'
import { between, createRandom } from '../src/core/random'
import { paletteOf, type Kind, type Palette } from '../src/render/plants'
import { anemone, fern, grass, herb, meadowFlower, meadowGrass, reeds, rushes, TONE } from '../src/render/plantShapes'
import { undergrowth, type UndergrowthName } from '../src/render/undergrowth'
import { nicheAt, type Niche } from '../src/world/niche'
import { halfWidth, meadowWeight, WORLD } from '../src/world/stream'

const SEASONS = ['spring', 'summer', 'autumn', 'lateAutumn', 'winter'] as const
const inSeason = (season: Season): EnvironmentState => targetEnvironment(updateSettings(DEFAULT_SETTINGS, { season, weather: season === 'winter' ? 'snow' : 'overcast' }))
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length

const kinds = undergrowth(1)
const kindOf = (name: UndergrowthName): Kind => kinds.find(({ key }) => key === name)!
const names = kinds.map(({ key }) => key as UndergrowthName)

interface Shape { readonly low: number; readonly high: number; readonly width: number; readonly triangles: number; readonly tones: readonly number[] }
/** A plant of the middle size, metres. */
const shapeOf = (name: UndergrowthName): Shape => {
  const { shape, seed, scale } = kindOf(name)
  const geometry = shape(createRandom(seed))
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const size = mean(scale)
  const position = geometry.getAttribute('position')
  return {
    low: min.y * size, high: max.y * size, width: (Math.max(max.x - min.x, max.z - min.z)) * size,
    triangles: (geometry.index?.count ?? position.count) / 3, tones: [...(geometry.getAttribute('aTone') as THREE.BufferAttribute).array],
  }
}

describe('small plants of the forest floor', () => {
  it('are of eight kinds with numbers of their own', () => {
    expect(names).toEqual(['sedge', 'ivy', 'seedling', 'bilberry', 'sorrel', 'nettle', 'horsetail', 'lily'])
    expect(new Set(kinds.map(({ seed }) => seed)).size).toBe(8)
    // The kinds in groundCover.ts have the numbers below this one.
    expect(Math.min(...kinds.map(({ seed }) => seed))).toBeGreaterThan(13)
  })

  it('have the height that they have in the woods', () => {
    const heights: Readonly<Record<UndergrowthName, readonly [number, number]>> = {
      sedge: [0.13, 0.28], ivy: [0.05, 0.12], seedling: [0.2, 0.45], bilberry: [0.15, 0.35], sorrel: [0.04, 0.11], nettle: [0.5, 1], horsetail: [0.22, 0.5], lily: [0.13, 0.26],
    }
    for (const name of names) {
      const { low, high } = shapeOf(name)
      expect(high, name).toBeGreaterThan(heights[name][0])
      expect(high, name).toBeLessThan(heights[name][1])
      expect(low, `${name} hangs into the ground`).toBeGreaterThan(-0.03)
      expect(low, `${name} floats`).toBeLessThan(0.015)
    }
  })

  it('are drawn with few triangles', () => {
    for (const name of names) expect(shapeOf(name).triangles, name).toBeLessThan(330)
  })

  it('have a program that knows all their tones, while grass and flowers keep the short one', () => {
    const palettes = kinds.map(({ key, shape, seed, hasPictures }): readonly [string, Palette] => [key, paletteOf(shape(createRandom(seed)), hasPictures)])
    expect(Object.fromEntries(palettes)).toEqual({
      sedge: 'tones', bilberry: 'tones', sorrel: 'tones', lily: 'tones', horsetail: 'green', nettle: 'green', ivy: 'pictures', seedling: 'pictures',
    })
    for (const shape of [grass, fern, herb, anemone, reeds, rushes, meadowGrass, meadowFlower(TONE.yellow)]) expect(paletteOf(shape(createRandom(3)))).toBe('green')
  })

  it('show parts that have a season of their own', () => {
    const has = (name: UndergrowthName, tone: number): boolean => shapeOf(name).tones.some((t) => t >= tone && t < tone + 1)
    expect(has('seedling', TONE.leaf)).toBe(true)
    expect(has('seedling', TONE.wood)).toBe(true)
    expect(has('bilberry', TONE.berryLeaf)).toBe(true)
    expect(has('lily', TONE.bell)).toBe(true)
    expect(has('ivy', TONE.ivy)).toBe(true)
    expect(has('sedge', TONE.leaf)).toBe(false)
  })
})

describe('months of the small plants', () => {
  const up = (name: UndergrowthName): Readonly<Record<Season, number>> =>
    Object.fromEntries(SEASONS.map((season) => [season, Math.min(1, Math.max(0, kindOf(name).strength(inSeason(season))))])) as Record<Season, number>

  it('sedge, ivy, seedlings and bilberry are there all year, and the snow covers part of them', () => {
    for (const name of ['sedge', 'ivy', 'seedling', 'bilberry'] as const) {
      const months = up(name)
      expect(Math.min(...Object.values(months)), name).toBeGreaterThan(0)
      expect(months.lateAutumn, name).toBeGreaterThan(0.8)
      expect(months.winter, name).toBeLessThan(months.lateAutumn)
    }
  })

  it('herbs die back before winter, each in its own time', () => {
    for (const name of ['sorrel', 'nettle', 'horsetail', 'lily'] as const) {
      expect(up(name).summer, name).toBeGreaterThan(0.8)
      expect(up(name).winter, name).toBe(0)
    }
    for (const name of ['nettle', 'horsetail', 'lily'] as const) expect(up(name).lateAutumn, name).toBe(0)
    expect(up('sorrel').lateAutumn).toBeGreaterThan(0)
    // Horsetail is late, and lily of the valley flowers in May.
    expect(up('horsetail').spring).toBeLessThan(up('lily').spring)
  })
})

/** Places of a kind in the whole forest, without what lies in their way. */
const placesOf = ({ tries, reach, accept, seed }: Kind): readonly { readonly x: number; readonly d: number }[] => {
  const random = createRandom(seed * 31)
  return Array.from({ length: Math.min(60_000, tries * 300) }, () => ({ x: between(random, WORLD.playMinX, WORLD.playMaxX), d: between(random, -reach, reach) }))
    .filter(({ x, d }) => Math.abs(d) > halfWidth(x) + 0.12 && accept(x, d, random))
}
const places = new Map(kinds.map((kind) => [kind.key as UndergrowthName, placesOf(kind)]))
const niche = (name: UndergrowthName, of: keyof Niche): number => mean(places.get(name)!.map(({ x, d }) => nicheAt(x, d)[of]))

describe('places of the small plants', () => {
  it('every kind finds some, and none of them is everywhere', () => {
    for (const kind of kinds) {
      const share = places.get(kind.key as UndergrowthName)!.length / Math.min(60_000, kind.tries * 300)
      expect(share, kind.key).toBeGreaterThan(0.004)
      expect(share, kind.key).toBeLessThan(0.16)
    }
  })

  it('suit each kind', () => {
    expect(niche('sedge', 'wet')).toBeGreaterThan(0.5)
    expect(niche('horsetail', 'wet')).toBeGreaterThan(0.5)
    expect(niche('nettle', 'wet')).toBeGreaterThan(0.25)
    expect(niche('bilberry', 'wet')).toBeLessThan(0.1)
    expect(niche('lily', 'wet')).toBeLessThan(0.3)
    expect(niche('sedge', 'away')).toBeLessThan(niche('bilberry', 'away') * 0.6)
    expect(niche('nettle', 'light')).toBeGreaterThan(0.45)
    for (const name of ['sorrel', 'lily', 'ivy', 'seedling'] as const) expect(niche(name, 'light'), name).toBeLessThan(0.3)
    for (const name of names) if (name !== 'nettle' && name !== 'sedge' && name !== 'horsetail') expect(mean(places.get(name)!.map(({ x }) => meadowWeight(x))), name).toBeLessThan(0.08)
  })

  it('change along the way: nowhere are all kinds, and every kind comes back', () => {
    const stretches = Map.groupBy(names.flatMap((name) => places.get(name)!.map(({ x }) => ({ name, at: Math.floor(x / 32) }))), ({ at }) => at)
    const kindsAt = [...stretches.values()].map((own) => new Set(own.map(({ name }) => name)))
    expect(kindsAt.filter(({ size }) => size === names.length)).toEqual([])
    expect(mean(kindsAt.map(({ size }) => size))).toBeGreaterThan(2.5)
    for (const name of names) expect(kindsAt.filter((own) => own.has(name)).length, name).toBeGreaterThan(5)
  })

  it('lie in patches, not in an even sprinkle', () => {
    for (const name of names) {
      // How many of all plants stand in the tenth of the places with most of them: it is a tenth of them in an even sprinkle.
      const cells = [...Map.groupBy(places.get(name)!, ({ x, d }) => `${Math.floor(x / 4)},${Math.floor(d / 4)}`).values()].map((own) => own.length).toSorted((a, b) => b - a)
      const all = Math.floor((WORLD.playMaxX - WORLD.playMinX) / 4) * Math.floor((2 * kindOf(name).reach) / 4)
      const crowded = cells.slice(0, Math.floor(all / 10)).reduce((sum, count) => sum + count, 0)
      expect(crowded / places.get(name)!.length, name).toBeGreaterThan(0.45)
    }
  })
})
