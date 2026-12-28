import { describe, expect, it } from 'vitest'
import { TRACKS } from '../src/world/animalTracks'
import { createLayout } from '../src/world/layout'
import { mireAt } from '../src/world/mires'
import { freeGround } from '../src/world/mushrooms/soil'
import { START } from '../src/world/places'
import { isIndoors, onTrail, TOWER } from '../src/world/site'
import { wornAt } from '../src/world/spots/path'
import { FRAMES } from '../src/world/spots/places'
import { corridorWidth, halfWidth, streamDistance } from '../src/world/stream'
import { terrainHeight, terrainMasks, wornDownAt } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'
import { rubbedTrees, wallowAt, WALLOWS } from '../src/world/wallow'

const STEP = 0.1
const AROUND = 4.5
/** All places around a wallow, 10 cm apart, with how much mud there is. */
const placesOf = ({ frame }: (typeof WALLOWS)[number]) => {
  const places: { readonly x: number; readonly z: number; readonly mud: number; readonly height: number }[] = []
  for (let x = frame.x - AROUND; x <= frame.x + AROUND; x += STEP) for (let z = frame.z - AROUND; z <= frame.z + AROUND; z += STEP) places.push({ x, z, mud: wallowAt(x, z), height: terrainHeight(x, z) })
  return places
}
const muddy = WALLOWS.map((wallow) => ({ wallow, places: placesOf(wallow).filter(({ mud }) => mud > 0) }))
const { trees } = createLayout()

describe('a wallow of the boars', () => {
  it('is a rare find', () => {
    expect(WALLOWS.length).toBeGreaterThan(0)
    expect(WALLOWS.length).toBeLessThan(3)
  })

  it('is a few steps long, not a swamp', () => {
    for (const { places } of muddy) {
      const area = places.filter(({ mud }) => mud > 0.5).length * STEP * STEP
      expect(area).toBeGreaterThan(2.5)
      expect(area).toBeLessThan(9)
    }
  })

  it('lies in a hollow that was there before: the mud changes nothing about the shape of the ground', () => {
    for (const { wallow: { frame, long, wide }, places } of muddy) {
      for (const { x, z } of places) expect(wornDownAt(x, z)).toBe(0)
      const lowest = Math.min(...places.map(({ height }) => height))
      const rim = Array.from({ length: 24 }, (_, n) => terrainHeight(frame.x + Math.cos(n / 24 * 2 * Math.PI) * long * 1.3, frame.z + Math.sin(n / 24 * 2 * Math.PI) * wide * 1.3))
      expect(rim.filter((height) => height - lowest > 0.06).length).toBeGreaterThan(18)
    }
  })

  it('is within reach, away from the water, the first steps, paths, the tower and the places of the photos', () => {
    for (const { places } of muddy) for (const { x, z } of places) {
      const distance = streamDistance(x, z)
      expect(Math.abs(distance)).toBeLessThan(corridorWidth(x, Math.sign(distance)))
      expect(Math.abs(distance) - halfWidth(x)).toBeGreaterThan(1.5)
      expect(Math.abs(x - START.x)).toBeGreaterThan(30)
      expect(onTrail(x, z) + wornAt(x, z)).toBe(0)
      expect(isIndoors(x, z)).toBe(false)
      for (const place of [TOWER, ...Object.values(FRAMES)]) expect(Math.hypot(x - place.x, z - place.z)).toBeGreaterThan(12)
    }
  })

  it('is bare wet mud into which boots sink, and nothing grows in it', () => {
    const free = freeGround(createLayout())
    for (const { wallow: { frame }, places } of muddy) {
      const { mud, soil, moss, sand } = terrainMasks(frame.x, frame.z)
      expect(Math.min(mud, soil)).toBeGreaterThan(0.9)
      expect(moss + sand).toBeLessThan(0.05)
      expect(mireAt(frame.x, frame.z)).toBeGreaterThan(0.9)
      for (const { x, z, mud: deep } of places) if (deep > 0.3) expect(free(x, z)).toBe(false)
    }
  })

  it('has trees beside it with mud on their bark, as high as a boar is', () => {
    for (const { wallow } of muddy) {
      const rubbed = rubbedTrees(wallow)
      expect(rubbed.length).toBeGreaterThanOrEqual(2)
      for (const { x, z, radius, upTo } of rubbed) {
        const tree = trees.find((one) => Math.hypot(one.x - x, one.z - z) < 0.05)!
        expect(tree, `a tree at ${x}, ${z}`).toBeDefined()
        expect(SPECIES[tree.species]!.radius * tree.scale).toBeCloseTo(radius, 1)
        expect(radius).toBeGreaterThan(0.1)
        expect(Math.hypot(x - wallow.frame.x, z - wallow.frame.z)).toBeLessThan(4.5)
        expect(upTo).toBeGreaterThanOrEqual(0.5)
        expect(upTo).toBeLessThanOrEqual(0.85)
      }
    }
  })

  it('is trodden by boars and by nobody else, more at its edge than in the middle', () => {
    for (const { frame, long, wide } of WALLOWS) {
      const here = TRACKS.filter(({ prints }) => prints.some(({ x, z }) => Math.hypot(x - frame.x, z - frame.z) < AROUND && wallowAt(x, z) > 0))
      expect(new Set(here.map(({ kind }) => kind))).toEqual(new Set(['boar']))
      const prints = here.flatMap((trail) => trail.prints)
      expect(prints.length).toBeGreaterThan(20)
      const middle = prints.filter(({ x, z }) => Math.hypot((x - frame.x) / long, (z - frame.z) / wide) < 0.5)
      expect(middle.length).toBeLessThan(prints.length * 0.15)
    }
  })

  it('has a way from the hollow to every tree', () => {
    for (const wallow of WALLOWS) for (const { x, z, radius } of rubbedTrees(wallow)) {
      const nearest = Math.min(...placesOf(wallow).filter(({ mud }) => mud > 0.5).map((place) => Math.hypot(place.x - x, place.z - z)))
      expect(nearest).toBeLessThan(radius + 0.35)
    }
  })
})
