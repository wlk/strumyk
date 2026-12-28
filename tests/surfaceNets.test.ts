import { describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../src/core/math'
import { TIP } from '../src/player/foothold'
import { HEEL_EDGE } from '../src/player/footRoll'
import { BODY, BONES, BOOT_SIZE } from '../src/player/skeleton'
import { backpack, bodyParts, CLOTH, SOLE_PLATE, type Part } from '../src/render/bodyShape'
import { openness, surfaceNet, type Surface } from '../src/render/surfaceNets'
import { BOOT } from '../src/sim/bootMarks'

/** Every edge belongs to exactly two triangles that run through it in opposite directions. */
const openEdges = ({ index }: Surface): number => {
  const seen = new Map<string, number>()
  for (let i = 0; i < index.length; i += 3) for (let n = 0; n < 3; n++) {
    const [a, b] = [index[i + n]!, index[i + ((n + 1) % 3)]!]
    const key = a < b ? `${a}-${b}` : `${b}-${a}`
    seen.set(key, (seen.get(key) ?? 0) + (a < b ? 1 : -1))
  }
  return [...seen.values()].filter((sum) => sum !== 0).length
}
/** Positive if the triangles face outward. */
const volume = ({ position: p, index }: Surface): number => {
  let sum = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3]
    sum += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) + p[a + 1]! * (p[b + 2]! * p[c]! - p[b]! * p[c + 2]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)
  }
  return sum / 6
}

describe('surface net', () => {
  const ball = surfaceNet((x, y, z) => Math.hypot(x, y, z) - 0.5, { min: [-0.7, -0.7, -0.7], max: [0.7, 0.7, 0.7] }, 0.05)

  it('makes a closed ball of the right size, facing outward', () => {
    expect(openEdges(ball)).toBe(0)
    expect(volume(ball)).toBeGreaterThan(0.5)
    expect(volume(ball)).toBeLessThan((4 / 3) * Math.PI * 0.125)
  })

  it('has smooth normals that point away from the middle', () => {
    for (let i = 0; i < ball.position.length; i += 3) {
      const r = Math.hypot(ball.position[i]!, ball.position[i + 1]!, ball.position[i + 2]!)
      const along = (ball.position[i]! * ball.normal[i]! + ball.position[i + 1]! * ball.normal[i + 1]! + ball.position[i + 2]! * ball.normal[i + 2]!) / r
      expect(along).toBeGreaterThan(0.99)
    }
  })
})

describe('openness', () => {
  it('is 1 on a free surface and small where something else is close', () => {
    const shape = (x: number, y: number, z: number) => Math.hypot(x, y, z) - 0.1
    const ball = surfaceNet(shape, { min: [-0.12, -0.12, -0.12], max: [0.12, 0.12, 0.12] }, 0.01)
    const free = openness(ball, shape)
    expect(Math.min(...free)).toBeGreaterThan(0.9)
    // A wall that nearly touches the ball on the right.
    const beside = openness(ball, (x, y, z) => Math.min(shape(x, y, z), 0.103 - x))
    const at = (side: number) => [...beside].filter((_, i) => ball.position[i * 3]! * side > 0.098)
    expect(Math.max(...at(1))).toBeLessThan(0.3)
    expect(Math.min(...at(-1))).toBeGreaterThan(0.9)
  })
})

describe('shape of the body', () => {
  const parts = bodyParts()
  const cornersOf = ({ surface: { position } }: Part): readonly Vec3[] => Array.from({ length: position.length / 3 }, (_, i) => vec3(position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!))
  const jacket = cornersOf(parts[0]!)
  const hem = Math.min(...jacket.map(({ y }) => y))
  const trousers = parts.filter(({ cloth }) => cloth === CLOTH.trousers)

  it('is closed everywhere and faces outward, also on the mirrored side', () => {
    for (const { surface, cloth } of [...parts, backpack()]) {
      expect(surface.index.length, `cloth ${cloth}`).toBeGreaterThan(300)
      expect(openEdges(surface), `cloth ${cloth}`).toBe(0)
      expect(volume(surface), `cloth ${cloth}`).toBeGreaterThan(0)
    }
  })

  it('wears the jacket over the trousers', () => {
    const angle = ({ x, z }: Vec3) => Math.atan2(x, z)
    const reach = (place: Vec3) => Math.max(...jacket.filter((c) => Math.abs(c.y - place.y) < 0.015 && Math.cos(angle(c) - angle(place)) > 0.985).map(({ x, z }) => Math.hypot(x, z)))
    for (const corner of trousers.flatMap(cornersOf).filter(({ y }) => y > hem + 0.02)) {
      expect(Math.hypot(corner.x, corner.z), JSON.stringify(corner)).toBeLessThan(reach(corner) + 0.004)
    }
  })

  it('ends in a round seat and not in a flat hem when its owner bends down', () => {
    const seat = trousers.flatMap((part) => cornersOf(part).filter(({ x, y, z }) => { const [bone, next, share] = part.follow(x, y, z); return bone === 'pelvis' && (next === 'pelvis' || share < 0.02) }))
    const width = (from: number, to: number) => Math.max(0, ...seat.filter(({ y }) => y > hem - to && y < hem - from).map(({ x }) => Math.abs(x)))
    expect(width(0, 0.015)).toBeGreaterThan(0.14)
    expect(width(0.045, 0.06)).toBeGreaterThan(0.06)
    expect(width(0.045, 0.06)).toBeLessThan(width(0, 0.015) - 0.02)
  })

  it('is dark inside the sleeve and between the fingers, but not on the back of the hand', () => {
    const { surface: { position }, open } = parts.find((part) => part.cloth === CLOTH.gloves)!
    const average = (wanted: (x: number, y: number) => boolean) => {
      const values = [...open].filter((_, i) => wanted(position[i * 3]! - BODY.shoulder.x, position[i * 3 + 1]! - BODY.wrist))
      expect(values.length).toBeGreaterThan(20)
      return values.reduce((sum, v) => sum + v, 0) / values.length
    }
    expect(average((_, y) => y > 0.03 && y < 0.06)).toBeLessThan(0.2)
    expect(average((x, y) => x > 0.012 && y < -0.03 && y > -0.08)).toBeGreaterThan(0.85)
  })

  it('wears boots that end where steps and kicks count on it, as wide as the marks that they leave', () => {
    const boot = cornersOf(parts.find(({ cloth }) => cloth === CLOTH.boots)!)
    const [heel, tip] = [Math.max(...boot.map(({ z }) => z)), -Math.min(...boot.map(({ z }) => z))]
    // The heel is the round edge that a walker comes down on.
    expect(heel).toBeLessThan(HEEL_EDGE.behind + HEEL_EDGE.radius)
    expect(heel).toBeGreaterThan(BOOT_SIZE.heel - 0.006)
    // The ground is looked at up to `TIP`: more than a round edge beyond it would go into trunks and the edges of steps.
    expect(tip).toBeGreaterThan(TIP)
    expect(tip).toBeLessThan(TIP + 0.015)
    const sole = boot.filter(({ y }) => y < SOLE_PLATE.top)
    expect(Math.max(...sole.map(({ x }) => x)) - Math.min(...sole.map(({ x }) => x))).toBeCloseTo(BOOT.width, 2)
  })

  it('has a foot that somebody who kicks can tell from the shaft: low over the toes, widest at the ball, on a sole that stands out', () => {
    const boot = cornersOf(parts.find(({ cloth }) => cloth === CLOTH.boots)!)
    const widthOf = (corners: readonly Vec3[]) => Math.max(...corners.map(({ x }) => x)) - Math.min(...corners.map(({ x }) => x))
    /** So far ahead of the ankle. */
    const between = (from: number, to: number) => boot.filter(({ z }) => -z > from && -z < to)
    const [toes, ball] = [between(0.125, 0.165), between(0.1, 0.13)]
    const height = Math.max(...toes.map(({ y }) => y))
    expect(height).toBeLessThan(0.08)
    expect(widthOf(toes)).toBeGreaterThan(height * 1.25)
    // The shaft is narrowest around the ankle, and the foot is wider than that.
    expect(widthOf(ball)).toBeGreaterThan(widthOf(boot.filter(({ y }) => y > 0.11 && y < 0.2)) + 0.004)
    // Seen from above, the sole shows around the rubber.
    const upper = ball.filter(({ y }) => y > SOLE_PLATE.top + 0.012 && y < 0.06)
    expect(widthOf(ball.filter(({ y }) => y < SOLE_PLATE.top))).toBeGreaterThan(widthOf(upper) + 0.006)
    // The tip is off the ground, and a heel stands below the ankle.
    const below = (from: number, to: number) => Math.min(...between(from, to).map(({ y }) => y))
    expect(below(0.175, 0.195)).toBeGreaterThan(below(0.09, 0.12) + 0.004)
    expect(below(0.04, 0.065)).toBeGreaterThan(below(-0.03, 0.01) + 0.003)
  })

  it('hangs on bones that exist, with shares between 0 and 1', () => {
    const known = new Set<string>(BONES)
    for (const { surface: { position }, follow } of parts) for (let i = 0; i < position.length; i += 3) {
      const [bone, next, share] = follow(position[i]!, position[i + 1]!, position[i + 2]!)
      if (!known.has(bone) || !known.has(next) || !(share >= 0 && share <= 1)) throw new Error(`${bone} ${next} ${share}`)
    }
  })

  it('has two of everything but the jacket and the seat of the trousers, and stays affordable', () => {
    for (const cloth of [CLOTH.boots, CLOTH.gloves, CLOTH.straps]) expect(parts.filter((part) => part.cloth === cloth)).toHaveLength(2)
    expect(trousers).toHaveLength(3)
    expect(parts.reduce((sum, { surface }) => sum + surface.index.length / 3, 0)).toBeLessThan(96_000)
  })
})
