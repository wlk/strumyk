import { beforeAll, describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../src/core/math'
import { FACES } from '../src/player/face'
import { EYE } from '../src/player/skeleton'
import { backpack, CLOTH, type Joint, type Part, type Parts } from '../src/render/bodyShape'
import { CAP, HAT, SCARF } from '../src/render/head/headShape'
import { crudeHood, HOOD_DOWN, HOOD_UP } from '../src/render/head/hoodShape'
import type { Surface } from '../src/render/surfaceNets'
import { jacketParts, standingCollar } from '../src/render/topShape'
import { testSkins } from './heads'
import { cornersOf, front, met, netOf, turnedAway, type Net } from './nets'

const allOf = (pieces: readonly Parts[]): readonly Part[] => pieces.flatMap((made) => made())
const [up, down] = [allOf(HOOD_UP), allOf(HOOD_DOWN)]
const [cloth, lining, hem, cord] = [up[0]!.surface, up[1]!.surface, up[2]!.surface, up[3]!.surface]
const [hat, cap, peak, scarf] = allOf([HAT, CAP, SCARF]).map(({ surface }) => surface) as [Surface, Surface, Surface, Surface]
const [jacket, collar] = [jacketParts()[0]!.surface, standingCollar().surface]
let everybody: readonly Net[]
beforeAll(async () => {
  const skins = await testSkins()
  everybody = FACES.map((face) => netOf(skins.of(face)))
})

/** The middle of the head. */
const MIDDLE = vec3(0, EYE.y + 0.02, 0)
const outward = ({ x, y, z }: Vec3): Vec3 => vec3(x - MIDDLE.x, y - MIDDLE.y, z - MIDDLE.z)
/** `turn`: 0 looks along with the face, π to the back. */
const direction = (turn: number, rise: number): Vec3 => vec3(Math.sin(turn) * Math.cos(rise), Math.sin(rise), -Math.cos(turn) * Math.cos(rise))

describe('a hood over the head', () => {
  it('is all that is seen of a head from the sides, from behind and from above', () => {
    for (let turn = 1.35; turn <= Math.PI * 2 - 1.35; turn += 0.24) for (const rise of [-0.25, 0.1, 0.45, 0.8, 1.15, 1.5]) {
      const way = direction(turn, rise)
      expect(met(cloth, MIDDLE, way).length, `${turn} ${rise}`).toBeGreaterThan(0)
    }
  })

  it('leaves the whole face free', () => {
    for (const skin of everybody) for (const x of [-0.045, -0.02, 0, 0.02, 0.045]) for (const y of [EYE.y + 0.015, EYE.y, EYE.y - 0.04, EYE.y - 0.072]) {
      for (const net of [cloth, lining, hem, cord]) expect(front(net, x, y), `${x} ${y}`).toBeLessThan(front(skin, x, y))
    }
  })

  it('is wide enough for every head, the hat and the cap: nothing comes through but the peak', () => {
    const through = (net: Net, every: number): readonly Vec3[] => cornersOf(net).filter((corner, n) => {
      if (n % every !== 0 || corner.y < EYE.y - 0.1) return false
      const first = met(cloth, MIDDLE, outward(corner))[0]
      return first !== undefined && first < 1
    })
    for (const worn of [hat, cap]) expect(through(worn, 11)).toEqual([])
    // The peak looks out of the opening, and does not push through the cloth beside it.
    expect(through(peak, 5)).toEqual([])
    for (const skin of everybody) expect(through(skin, 37)).toEqual([])
  })

  it('ends in the scarf, not above it', () => {
    for (let turn = 1.2; turn <= Math.PI * 2 - 1.2; turn += 0.3) {
      const way = direction(turn, 0)
      // Right above the scarf there is cloth all around; further down the scarf is outside of it.
      expect(met(cloth, vec3(0, EYE.y - 0.1, 0.018), way).length, `${turn}`).toBeGreaterThan(0)
      const low = vec3(0, EYE.y - 0.166, 0.018)
      expect(met(scarf, low, way).at(-1)!, `${turn}`).toBeGreaterThan(met(cloth, low, way).at(-1) ?? 0)
    }
  })

  it('is closed down to the jacket, because nobody wears a scarf in summer', () => {
    const neck = vec3(0, 0, 0.018)
    const corners = cornersOf(cloth).map(({ x, y, z }) => ({ y, turn: Math.atan2(x, -(z - neck.z)) }))
    // Beside the throat it is open: only the collar is seen there.
    for (let turn = 1.2; turn <= Math.PI * 2 - 1.2; turn += 0.3) {
      const low = Math.min(...corners.filter((corner) => Math.cos(corner.turn - turn) > 0.985).map(({ y }) => y))
      const reach = (net: Net): number => met(net, { ...neck, y: low + 0.012 }, direction(turn, 0)).at(-1) ?? 0
      expect(Math.max(reach(jacket), reach(collar)), `${turn}`).toBeGreaterThan(reach(cloth))
    }
  })

  it('is seen from both sides: outside its cloth, inside its lining', () => {
    for (const net of [cloth, lining, hem, cord]) expect(turnedAway(net)).toBeLessThan(0.02)
    const [outer, inner] = [met(cloth, MIDDLE, direction(Math.PI, 0.3))[0]!, met(lining, MIDDLE, direction(Math.PI, 0.3))[0]!]
    expect(outer - inner).toBeGreaterThan(0.003)
    expect(outer - inner).toBeLessThan(0.008)
  })

  it('goes along with the head, but for its lower end, which stays on the neck', () => {
    const joints = new Set<Joint>(up.flatMap(({ surface, follow }) => cornersOf(surface).flatMap(({ x, y, z }) => { const [bone, next] = follow(x, y, z); return [bone, next] })))
    expect(joints).toEqual(new Set(['neck', 'hood']))
    const share = (y: number): number => up[0]!.follow(0, y, 0.1)[2]
    expect(share(EYE.y - 0.17)).toBe(0)
    expect(share(EYE.y)).toBe(1)
  })

  it('throws the shadow of something that is simpler and lies inside of it', () => {
    const crude = crudeHood().surface
    expect(crude.index.length / 3).toBeLessThan(3000)
    for (const corner of cornersOf(crude)) {
      const first = met(cloth, MIDDLE, outward(corner))[0]
      if (first !== undefined) expect(first, JSON.stringify(corner)).toBeGreaterThan(1)
    }
  })
})

describe('a hood that is let down', () => {
  const { surface } = down[0]!
  const corners = cornersOf(surface)

  it('lies behind the neck, on the backpack', () => {
    const pack = cornersOf(backpack().surface)
    const [top, behind] = [Math.max(...pack.map(({ y }) => y)), corners.filter(({ x, z }) => Math.abs(x) < 0.08 && z > 0.13)]
    expect(behind.length).toBeGreaterThan(100)
    expect(Math.abs(Math.min(...behind.map(({ y }) => y)) - top)).toBeLessThan(0.02)
    // From the front it is behind the scarf.
    expect(Math.min(...corners.map(({ z }) => z))).toBeGreaterThan(-0.04)
  })

  it('leaves the neck and the back of the head free', () => {
    expect(Math.max(...corners.map(({ y }) => y))).toBeLessThan(EYE.y - 0.09)
    for (const skin of everybody) for (const { x, y, z } of cornersOf(skin).filter(({ y }, n) => n % 29 === 0 && y > EYE.y - 0.13)) {
      const first = met(surface, vec3(0, y, 0), vec3(x, 0, z))[0]
      if (first !== undefined) expect(first).toBeGreaterThan(1)
    }
  })

  it('is cloth of the jacket, like the hood over the head', () => {
    expect(new Set([...down, ...up].map((part) => part.cloth))).toEqual(new Set([CLOTH.hood, CLOTH.straps]))
    expect(turnedAway(surface)).toBeLessThan(0.02)
  })

  it('is affordable, both ways', () => {
    const triangles = (parts: typeof up): number => parts.reduce((sum, part) => sum + part.surface.index.length / 3, 0)
    expect(triangles(up)).toBeLessThan(25_000)
    expect(triangles(down)).toBeLessThan(8000)
  })
})
