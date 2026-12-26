import { describe, expect, it } from 'vitest'
import { adaptEyes, settledEyes } from '../src/render/eyes'
import { riseAbove } from '../src/render/mist'
import { daylightAt, isSheltered } from '../src/world/daylight'
import { shelterHeight } from '../src/world/ruins'
import { leafShare, placeIn, TOWER } from '../src/world/site'
import { SITE_LEVEL } from '../src/world/terrain'

const height = (a: number, b: number): number => shelterHeight(...placeIn(TOWER, a, b))

describe('what falls from the trees', () => {
  it('ends on the first floor of the tower', () => {
    expect(height(1, -1)).toBeCloseTo(SITE_LEVEL + TOWER.floors[1])
  })

  it('reaches the ground in the forest and in the stairwell', () => {
    expect(shelterHeight(0, 0)).toBe(-Infinity)
    expect(height(0, TOWER.inner - 0.3)).toBe(-Infinity)
  })
})

describe('leaves on the ground', () => {
  const share = (a: number, b: number): number => leafShare(...placeIn(TOWER, a, b))
  it('lie everywhere in the forest, thinner on the trail and in the tower', () => {
    expect(leafShare(0, 5)).toBe(1)
    expect(share(TOWER.door, -4.6)).toBeLessThan(0.5)
    expect(share(0, 0)).toBeGreaterThan(0.1)
    expect(share(0, 0)).toBeLessThan(0.6)
  })
  it('do not lie on walls and stairs', () => {
    expect(share(0, TOWER.inner + 0.3)).toBe(0)
    expect(share(0, TOWER.inner - 0.4)).toBe(0)
  })
})

describe('mist', () => {
  it('stays as it is for somebody on the ground, and gets thinner on the way up', () => {
    expect(riseAbove(1.7)).toBe(0)
    expect(riseAbove(1.2)).toBe(0)
    expect(riseAbove(4.4)).toBeGreaterThan(0.1)
    expect(riseAbove(TOWER.floors[2] + 1.64)).toBe(1)
  })
})

describe('eyes', () => {
  it('see the open forest as it is, and open up in the dark', () => {
    expect(settledEyes(1)).toBe(1)
    expect(settledEyes(1, 0.4)).toBe(1)
    expect(settledEyes(0.05)).toBeGreaterThan(2)
    expect(settledEyes(0.05, 0.5)).toBeGreaterThan(settledEyes(0.05, 0.9))
    expect(settledEyes(0, 0.001)).toBeLessThan(6)
  })
  it('need some seconds for the dark, and less for the light', () => {
    const dark = settledEyes(0)
    expect(adaptEyes(1, dark, 0.5)).toBeLessThan(1 + (dark - 1) * 0.3)
    expect(adaptEyes(1, dark, 20)).toBeCloseTo(dark, 2)
    expect(adaptEyes(dark, 1, 1.5)).toBeLessThan(1 + (dark - 1) * 0.2)
  })
})

describe('the first floor of the tower', () => {
  it('keeps rain and snow away, unlike the open stairs and the top', () => {
    const at = (a: number, b: number, y: number) => { const [x, z] = placeIn(TOWER, a, b); return { x, y: SITE_LEVEL + y, z } }
    expect(isSheltered(at(0, -1, 0))).toBe(true)
    expect(isSheltered(at(0.5, 2.1, 1.6))).toBe(false)
    expect(isSheltered(at(1.9, -1.9, TOWER.floors[2]))).toBe(false)
    expect(daylightAt(at(0, -6, 0))).toBe(1)
  })
})
