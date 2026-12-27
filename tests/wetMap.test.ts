import { describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { shared } from '../src/render/shaderKit'
import { WET_MAP, WetMap } from '../src/render/wetMap'
import { stainOf, WetMarks } from '../src/sim/wetMarks'

const MIST = targetEnvironment(DEFAULT_SETTINGS)
const GOB = stainOf(0.012)
const DROP = stainOf(0.0025)
const FRAME = 1 / 60
/** The picture cannot be finer than its map. */
const COARSE = 0.2

const scene = () => {
  const marks = new WetMarks()
  const map = new WetMap(marks)
  const uploads = () => shared.uWetMap.value!.version
  const wait = (seconds: number, x = 0, z = 0): void => {
    for (let t = 0; t < seconds; t += 0.25) {
      marks.update(MIST, 0.25)
      map.update(x, z, 0.25)
    }
  }
  return { marks, map, uploads, wait }
}

describe('the map of wet marks that the ground is drawn with', () => {
  it('shows nothing, and tells the shaders so, while nothing is wet', () => {
    const { map } = scene()
    map.update(0, 0, FRAME)
    expect(map.filmAt(0, 0)).toBe(0)
    expect(shared.uWetDried.value).toBeGreaterThan(WET_MAP.span)
  })

  it('shows a mark where it lies, about as thick as it is, and dry ground beside it', () => {
    const { marks, map } = scene()
    marks.add({ x: 3.303, z: -2.117, ...GOB })
    marks.add({ x: -4.01, z: 1.52, ...DROP })
    map.update(0, 0, FRAME)
    expect(map.filmAt(3.303, -2.117)).toBeGreaterThan(GOB.film * (1 - COARSE))
    expect(map.filmAt(3.303, -2.117)).toBeLessThanOrEqual(GOB.film * 1.02)
    expect(map.filmAt(3.303 + GOB.radius / 2, -2.117)).toBeLessThan(GOB.film)
    expect(map.filmAt(3.303 + GOB.radius / 2, -2.117)).toBeGreaterThan(GOB.film * 0.4)
    expect(map.filmAt(3.303 + GOB.radius + 2 * WET_MAP.texel, -2.117)).toBe(0)
    // Even a mark smaller than one cell of the map shows where it is.
    expect(map.filmAt(-4.01, 1.52)).toBeGreaterThan(DROP.film * 0.25)
    expect(map.filmAt(-4.01 + 3 * WET_MAP.texel, 1.52)).toBe(0)
    expect(map.filmAt(0, 0)).toBe(0)
  })

  it('dries with the marks without being sent to the graphics card again', () => {
    const { marks, map, uploads, wait } = scene()
    marks.add({ x: 1, z: 1, ...GOB })
    wait(1)
    const before = { film: map.filmAt(1, 1), uploads: uploads() }
    wait(20)
    expect(map.filmAt(1, 1)).toBeLessThan(before.film - 0.05)
    expect(map.filmAt(1, 1)).toBeCloseTo(marks.filmAt(1, 1), 1)
    expect(uploads()).toBe(before.uploads)
    wait(400)
    expect(marks.all).toHaveLength(0)
    expect(map.filmAt(1, 1)).toBe(0)
  })

  it('adds new marks, and the old ones stay as they are', () => {
    const { marks, map, wait } = scene()
    marks.add({ x: 1, z: 1, ...GOB })
    wait(10)
    marks.add({ x: 2, z: 1, ...GOB })
    wait(0.5)
    expect(map.filmAt(2, 1)).toBeGreaterThan(map.filmAt(1, 1) + 0.03)
    expect(map.filmAt(1, 1)).toBeCloseTo(marks.filmAt(1, 1), 1)
    expect(map.filmAt(2, 1)).toBeCloseTo(marks.filmAt(2, 1), 1)
  })

  it('goes along with the player, and marks out of reach wait until somebody comes back', () => {
    const { marks, map, wait } = scene()
    marks.add({ x: 1, z: 1, ...GOB })
    map.update(0, 0, FRAME)
    const corner = { x: shared.uWetCorner.value.x, z: shared.uWetCorner.value.y }
    for (let x = 0; x <= 40; x += 1) map.update(x, 0, FRAME)
    expect(shared.uWetCorner.value.x).toBeGreaterThan(corner.x + 30)
    expect(map.filmAt(1, 1)).toBe(0)
    marks.add({ x: 41, z: -1, ...GOB })
    wait(0.5, 40, 0)
    expect(map.filmAt(41, -1)).toBeGreaterThan(GOB.film / 2)
    for (let x = 40; x >= 0; x -= 1) map.update(x, 0, FRAME)
    expect(map.filmAt(1, 1)).toBeGreaterThan(GOB.film / 2)
    // A step to the side is no reason to draw everything again.
    const drawn = shared.uWetCorner.value.x
    map.update(0.5, 0.5, FRAME)
    expect(shared.uWetCorner.value.x).toBe(drawn)
  })

  it('forgets what was dug away', () => {
    const { marks, map } = scene()
    marks.add({ x: 1, z: 1, ...GOB })
    marks.add({ x: 3, z: 1, ...GOB })
    map.update(0, 0, FRAME)
    marks.erase(1, 1, 0.3)
    map.update(0, 0, FRAME)
    expect(map.filmAt(1, 1)).toBe(0)
    expect(map.filmAt(3, 1)).toBeGreaterThan(GOB.film / 2)
  })

  it('still shows fresh marks after hours of drying weather', () => {
    const { marks, map, wait } = scene()
    marks.add({ x: 1, z: 1, ...GOB })
    wait(1)
    for (let t = 0; t < 3 * 3600; t += 30) marks.update(MIST, 30)
    map.update(0, 0, FRAME)
    for (const x of [2, 3, 4]) {
      marks.add({ x, z: 1, ...GOB })
      wait(60)
      expect(map.filmAt(x, 1)).toBeCloseTo(marks.filmAt(x, 1), 1)
      expect(map.filmAt(x, 1)).toBeGreaterThan(0.1)
    }
  })
})
