import { describe, expect, it } from 'vitest'
import { length, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { footholdAt, footholdToward, type Foothold, type Footing } from '../src/player/foothold'
import { STEP } from '../src/physics/physicsWorld'
import { broughtTo, redirected, swungAt, wayBetween, type Swung, type Way } from '../src/player/stepOver'

/** Looks along +x. */
const EAST = -Math.PI / 2
/** Heel, ball and tip of a boot, seen from the ankle, metres. */
const SOLE = [-0.06, 0.06, 0.18] as const
const trunkAt = (middle: number, radius: number): Footing => (x) => (Math.abs(x - middle) < radius ? null : 0)
/** Half a trunk that lies on the ground, and can be stepped over. */
const roundAt = (middle: number, radius: number): Footing => (x) => (Math.abs(x - middle) < radius ? Math.sqrt(radius ** 2 - (x - middle) ** 2) : 0)

const STAIRS = { up: (x: number) => Math.floor(x / 0.3) * 0.17, down: (x: number) => Math.floor(-x / 0.3) * 0.17 } satisfies Record<string, Footing>
const holdNear = (footing: Footing, x: number): Foothold => footholdToward(footing, vec3(x, 0, 0), vec3(x, 0, 0), EAST, 0)

describe('a boot stands', () => {
  it('flat on a slope, up to where ankles bend', () => {
    const hold = footholdAt((x) => 0.3 * x, vec3(1, 0, 0), EAST)!
    expect(hold.slope).toBeCloseTo(Math.atan(0.3))
    expect(hold.at.y).toBeCloseTo(0.3)
    expect(footholdAt((x) => -x, vec3(1, 0, 0), EAST)!.slope).toBeCloseTo(-0.6)
  })

  it('level on an edge, with the heel or the toes in the air', () => {
    const edge: Footing = (x) => (x < 1 ? 0.2 : 0)
    const hold = footholdAt(edge, vec3(0.92, 0, 0), EAST)!
    expect(hold.at.y).toBeCloseTo(0.2, 1)
    expect(Math.abs(hold.slope)).toBeLessThan(0.05)
  })

  it('on one tread of a stair, not across its edge', () => {
    for (const [name, stairs] of Object.entries(STAIRS)) for (let goal = 1; goal < 1.3; goal += 0.02) {
      const { at, slope } = footholdToward(stairs, vec3(goal, 0, 0), vec3(0.7, 0, 0), EAST, 0)
      expect(slope, `${name}, ${goal.toFixed(2)}`).toBeCloseTo(0)
      expect(at.y, `${name}, ${goal.toFixed(2)}`).toBeCloseTo(stairs(at.x + 0.06))
      expect(Math.abs(at.x - goal), `${name}, ${goal.toFixed(2)}`).toBeLessThan(0.13)
    }
  })

  it('on a thin trunk or beside it, never through it', () => {
    for (const radius of [0.04, 0.06, 0.1]) for (let middle = 0.8; middle < 1.3; middle += 0.01) {
      const { at, slope } = holdNear(roundAt(middle, radius), 1)
      const top = at.y + Math.tan(slope) * (middle - at.x)
      if (middle > at.x - 0.06 && middle < at.x + 0.18) expect(top, `${radius} m, at ${middle.toFixed(2)}`).toBeGreaterThan(radius - 0.015)
    }
  })

  it('nowhere without room for all of it', () => {
    expect(footholdAt(trunkAt(1.2, 0.05), vec3(1, 0, 0), EAST)).toBeNull()
    expect(footholdAt(trunkAt(1.3, 0.05), vec3(1, 0, 0), EAST)).not.toBeNull()
  })

  it('in front of a trunk, not under or behind it', () => {
    for (const goal of [0.5, 0.7, 1]) {
      const { at } = footholdToward(trunkAt(0.5, 0.08), vec3(goal, 0, 0), vec3(0, 0, 0), EAST, 0)
      expect(at.x + 0.18, `goal ${goal}`).toBeLessThan(0.42)
      expect(at.x + 0.18, `goal ${goal}`).toBeGreaterThan(0.36)
    }
  })

  it('on the ground in front of a thick trunk, not with the tip of the toes on its side', () => {
    const [radius, highest] = [0.25, 0.36]
    const thick: Footing = (x) => {
      const height = Math.abs(x - 1) < radius ? radius + Math.sqrt(radius ** 2 - (x - 1) ** 2) : 0
      return height > highest ? null : height
    }
    for (let goal = 0.5; goal < 1.3; goal += 0.02) {
      const { at } = footholdToward(thick, vec3(goal, 0, 0), vec3(0, 0, 0), EAST, 0)
      expect(at.y, `goal ${goal.toFixed(2)}`).toBe(0)
      if (goal > 0.6) expect(at.x + 0.18, `goal ${goal.toFixed(2)}`).toBeGreaterThan(0.69)
    }
  })
})

describe('a step', () => {
  const clearance = (footing: Footing, from: number, to: number): number => {
    const way = wayBetween(footing, holdNear(footing, from), holdNear(footing, to), EAST)
    const least = Array.from({ length: 101 }, (_, i) => swungAt(way, i / 100, 0, 0.3))
      .map(({ at, slope }) => Math.min(...SOLE.map((along) => at.y + Math.tan(slope) * along - footing(at.x + along, 0)!)))
    return Math.min(...least)
  }

  it('leads over whatever lies in the way, wherever that is', () => {
    for (const radius of [0.05, 0.1, 0.2]) for (let middle = 0.19 + radius; middle < 1.43 - radius; middle += 0.05) {
      expect(clearance(roundAt(middle, radius), 0, 1.5), `${radius} m, at ${middle.toFixed(2)}`).toBeGreaterThan(-0.01)
    }
  })

  it('up and down stairs passes the edges', () => {
    for (const [name, stairs] of Object.entries(STAIRS)) for (let from = 0; from < 0.3; from += 0.03) for (const long of [0.3, 0.75, 1.1, 1.5]) {
      expect(clearance(stairs, from, from + long), `${name} from ${from.toFixed(2)}, ${long} m`).toBeGreaterThan(-0.015)
    }
  })

  it('has no jumps, and begins and ends on the ground', () => {
    const footing = roundAt(0.32, 0.12)
    const way = wayBetween(footing, holdNear(footing, 0), holdNear(footing, 1.5), EAST)
    const path = Array.from({ length: 101 }, (_, i) => swungAt(way, i / 100, 0, 0.3).at)
    expect(path[0]).toMatchObject({ x: 0, y: 0 })
    expect(path[100]!.x).toBeCloseTo(1.5)
    expect(path[100]!.y).toBeCloseTo(0)
    for (const [i, at] of path.slice(1).entries()) expect(Math.hypot(at.x - path[i]!.x, at.y - path[i]!.y), `at ${i}`).toBeLessThan(0.05)
  })

  it('never goes back, also when it has to end further ahead than it seemed', () => {
    for (const [name, stairs] of Object.entries(STAIRS)) for (const begun of [0.02, 0.1, 0.2]) for (const further of [0.3, 0.8]) {
      let way = wayBetween(stairs, holdNear(stairs, begun), holdNear(stairs, 1.2), EAST)
      let { at } = way.from
      for (let t = 0; t <= 1; t += 0.04) {
        const { to } = way
        way = redirected(stairs, way, holdNear(stairs, 1.2 + further * t), EAST)
        const next = swungAt(way, t, 0, 0.75, at).at
        // On the edge of a step the best place may be a little further back.
        const goalMoved = Math.min(0, way.to.at.x - to.at.x)
        expect(next.x - at.x, `${name} from ${begun}, ${further} m further, after ${t.toFixed(2)}`).toBeGreaterThan(goalMoved - 1e-6)
        at = next
      }
    }
  })

  /** A step along +x that takes so many seconds, on the way that `at` tells for every share of that time. */
  const stepping = (footing: Footing, seconds: number, at: (share: number) => Way, see: (foot: Vec3, speed: Vec3, share: number) => void): Vec3 => {
    let [foot, speed] = [at(0).from.at, vec3(0, 0, 0)]
    for (let time = STEP; time < seconds; time += STEP) {
      const on = (share: number): Swung => swungAt(at(time / seconds), share, 0, 0.3, foot)
      const next = broughtTo(footing, foot, speed, on((time - STEP) / seconds), on(time / seconds), EAST, STEP)
      ;[foot, speed] = [next.at, scale(sub(next.at, foot), 1 / STEP)]
      see(foot, speed, time / seconds)
    }
    return foot
  }
  const FLAT: Footing = () => 0

  it('goes exactly on its way as long as nothing changes that', () => {
    const footing = roundAt(0.7, 0.18)
    const way = wayBetween(footing, holdNear(FLAT, 0), holdNear(FLAT, 1.3), EAST)
    stepping(footing, 0.45, () => way, (foot, _, share) => expect(length(sub(foot, swungAt(way, share, 0, 0.3).at)), `after ${share.toFixed(2)}`).toBeLessThan(1e-6))
  })

  it.each([
    ['a stone that only now turns out to be in the way', roundAt(0.9, 0.25), 1.5],
    ['another goal further ahead', FLAT, 1.9],
    ['another goal that is nearly passed already', FLAT, 1],
  ] as const)('gets onto the way to %s no faster than a leg can bring it there', (_, footing, goal) => {
    const [before, after] = [wayBetween(FLAT, holdNear(FLAT, 0), holdNear(FLAT, 1.5), EAST), wayBetween(footing, holdNear(FLAT, 0), holdNear(FLAT, goal), EAST)]
    let last = vec3(0, 0, 0)
    const end = stepping(footing, 0.4, (share) => (share < 0.5 ? before : after), (foot, speed, share) => {
      expect(length(sub(speed, last)), `after ${share.toFixed(2)}`).toBeLessThan(6.5)
      expect(foot.y).toBeGreaterThan(-1e-9)
      last = speed
    })
    expect(length(sub(end, after.to.at))).toBeLessThan(0.08)
  })

  it('over flat ground is not higher than it has to be', () => {
    const way = wayBetween(() => 0, holdNear(() => 0, 0), holdNear(() => 0, 1.5), EAST)
    for (let t = 0; t <= 1; t += 0.05) expect(swungAt(way, t, 0, 0.3).at.y).toBe(0)
  })
})
