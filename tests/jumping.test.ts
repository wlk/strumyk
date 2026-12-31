import { beforeAll, describe, expect, it } from 'vitest'
import { add, clamp01, distance, dot, length, normalize, quatFromYaw, rotate, scale, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { aheadOf, eyesAt, rightOf } from '../src/player/head'
import type { MoveIntent } from '../src/player/player'
import { signOf, SIDES, type Side } from '../src/player/skeleton'
import { place } from './bones'
import { EAST, solePoints, START, walkScene, type Moment } from './walkScene'

beforeAll(loadRapier)

const [STAND, WALK, RUN]: readonly Partial<MoveIntent>[] = [{}, { forward: 1 }, { forward: 1, run: true }]
const SLOPES = [0, 0.27, -0.27] as const
interface Seen extends Moment { readonly grounded: boolean; readonly feet: Vec3 }

/** Somebody who moves like this jumps, `late` steps later, on a slope. From the jump until a moment after the landing, in so many pictures per second. */
const jump = (walk: Partial<MoveIntent>, slope: number, late: number, rate = 1 / STEP, pitch = -0.6): { readonly flight: readonly Seen[]; readonly landing: Seen; readonly after: readonly Seen[] } => {
  const scene = walkScene({ rate, groundAt: (ahead) => ahead * slope })
  scene.look.pitch = pitch
  const seen: Seen[] = []
  const watch = (moment: Moment): void => { seen.push({ ...moment, grounded: scene.player.isGrounded, feet: scene.player.feetAt(1) }) }
  scene.go(0.7 + late * STEP, walk)
  scene.go(STEP, { ...walk, jump: true }, watch)
  scene.go(1.2, walk, watch)
  const lands = seen.findIndex(({ grounded }, i) => i > 0 && grounded)
  expect(lands).toBeGreaterThan(10)
  return { flight: seen.slice(0, lands), landing: seen[lands]!, after: seen.slice(lands + 1, lands + 20) }
}
const EVERY = SLOPES.flatMap((slope) => [0, 4, 8, 12, 16].map((late) => ({ slope, late })))
/** How far a foot is ahead of the middle of the body, metres. */
const aheadOfBody = ({ pose, feet }: Seen, side: Side): number => dot(sub(place(pose, `${side}:foot`), feet), aheadOf(EAST))
/** How far a knee is bent, degrees. */
const kneeOf = ({ pose }: Seen, side: Side): number => {
  const [hip, knee, ankle] = (['thigh', 'shin', 'foot'] as const).map((bone) => place(pose, `${side}:${bone}`)) as [Vec3, Vec3, Vec3]
  return (Math.acos(dot(normalize(sub(knee, hip)), normalize(sub(ankle, knee)))) * 180) / Math.PI
}
/** The lowest point of a boot above the ground of this slope, metres. */
const clearance = (moment: Seen, side: Side, slope: number): number => Math.min(...solePoints(moment, side).map(({ x, y }) => y - (x - START.x) * slope))
const speeds = (moments: readonly Seen[], side: Side): readonly number[] =>
  moments.slice(1).map((now, i) => length(scale(sub(sub(place(now.pose, `${side}:foot`), now.feet), sub(place(moments[i]!.pose, `${side}:foot`), moments[i]!.feet)), 1 / STEP)))

describe('a jump', () => {
  it.each([['a walker', WALK, 0.3], ['a runner', RUN, 0.35]] as const)('of %s is a long step: one leg reaches ahead, the other one stays behind', (_, walk, apart) => {
    for (const { slope, late } of EVERY) {
      const { flight, landing, after } = jump(walk, slope, late)
      const where = `slope ${slope}, late by ${late}`
      const [left, right] = SIDES.map((side) => aheadOfBody(flight.at(-1)!, side)) as [number, number]
      expect(Math.abs(left - right), where).toBeGreaterThan(apart)
      expect(Math.min(left, right), where).toBeLessThan(-0.1)
      // The one that is ahead comes down first.
      const front = left > right ? 'left' : 'right'
      expect(aheadOfBody(landing, front), where).toBeGreaterThan(0.05)
      expect(clearance(after[1]!, front, slope), where).toBeLessThan(0.03)
      expect(Math.min(...after.slice(0, 6).map((moment) => clearance(moment, front === 'left' ? 'right' : 'left', slope))), where).toBeGreaterThan(0.05)
    }
  })

  it.each([['right', { right: 1 }], ['left', { right: -1 }], ['right, running', { right: 1, run: true }]] as const)('to the %s does not cross the legs', (_, walk) => {
    for (const late of [0, 4, 8, 12, 16]) {
      const { flight, landing } = jump(walk, 0, late)
      for (const moment of [flight.at(-1)!, landing]) {
        const [thighs, feet] = (['thigh', 'foot'] as const).map((bone) => sub(place(moment.pose, `right:${bone}`), place(moment.pose, `left:${bone}`))) as [Vec3, Vec3]
        expect(dot(feet, normalize(thighs)), `late by ${late}`).toBeGreaterThan(0.05)
      }
    }
  })

  it('begins with a push: the foot stays on the ground until the leg is stretched', () => {
    for (const { slope, late } of EVERY) {
      const { flight } = jump(STAND, slope, late)
      for (const side of SIDES) {
        expect(clearance(flight[0]!, side, slope), `${side}, slope ${slope}`).toBeLessThan(0.03)
        expect(flight[0]!.feet.y - (flight[0]!.feet.x - START.x) * slope).toBeGreaterThan(0.05)
        // It leaves the ground as good as straight, and is loose from then on.
        expect(Math.min(...flight.slice(0, 5).map((moment) => kneeOf(moment, side))), `${side}, slope ${slope}`).toBeLessThan(15)
      }
    }
  })

  it('on the spot ends on the toes, and the heels follow', () => {
    const { after } = jump(STAND, 0, 0)
    for (const side of SIDES) {
      const heights = after.map((moment) => solePoints(moment, side).map(({ y }) => y) as [heel: number, ball: number, tip: number])
      const [heel, ball] = heights.find((points) => Math.min(...points) < 0.01)!
      expect(heel - ball).toBeGreaterThan(0.05)
      expect(heights[7]![0]).toBeLessThan(0.01)
    }
  })

  it('leaves the heel of the other leg up, but does not lift it as high as a new step would', () => {
    for (const walk of [WALK, RUN]) for (const late of [0, 4, 8, 12, 16]) {
      const { flight, after } = jump(walk, 0, late)
      const behind = SIDES.reduce((one, other) => (aheadOfBody(flight.at(-1)!, one) < aheadOfBody(flight.at(-1)!, other) ? one : other))
      const knees = after.map((moment) => kneeOf(moment, behind))
      expect(Math.max(...knees.slice(0, 4))).toBeGreaterThan(80)
      expect(Math.max(...knees)).toBeLessThan(126)
    }
  })

  it('ends on a leg that bends to catch the body', () => {
    for (const walk of [STAND, WALK, RUN]) for (const { slope, late } of EVERY) {
      const { after } = jump(walk, slope, late)
      const down = SIDES.filter((side) => clearance(after[1]!, side, slope) < 0.03)
      const where = `${JSON.stringify(walk)}, slope ${slope}, late by ${late}`
      expect(down.length, where).toBeGreaterThan(0)
      for (const side of down) expect(Math.max(...after.slice(0, 8).map((moment) => kneeOf(moment, side))), `${side}, ${where}`).toBeGreaterThan(17)
    }
  })

  it('does not stretch the leg that lands for a blink', () => {
    const rate = 144
    for (const walk of [WALK, RUN]) for (const slope of SLOPES) for (const late of [0, 5, 10]) {
      const { flight, landing, after } = jump(walk, slope, late, rate)
      const all = [...flight.slice(-3), landing, ...after]
      for (const side of SIDES) {
        const knees = all.map(({ pose }) => sub(place(pose, `${side}:shin`), place(pose, `${side}:thigh`)))
        const fastest = Math.max(...knees.slice(1).map((knee, i) => distance(knee, knees[i]!) * rate))
        expect(fastest, `${side}, ${JSON.stringify(walk)}, slope ${slope}, late by ${late}`).toBeLessThan(14.5)
      }
    }
  })

  it('on the spot ends on both feet, below the body', () => {
    for (const { slope, late } of EVERY) {
      const { landing, after } = jump(STAND, slope, late)
      for (const side of SIDES) {
        // On a slope the lower one comes down a moment later.
        expect(clearance(after[1]!, side, slope), `${side}, slope ${slope}`).toBeLessThan(0.03)
        expect(clearance(after[3]!, side, slope), `${side}, slope ${slope}`).toBeLessThan(0.01)
        expect(Math.abs(aheadOfBody(landing, side))).toBeLessThan(0.2)
      }
    }
  })

  it.each([['somebody who stands', STAND], ['a walker', WALK], ['a runner', RUN]] as const)('spreads the arms of %s, and shows both hands on the way down', (_, walk) => {
    // Half the height of the picture, and half its width where that is one and a half times as wide as high, radians.
    const [EDGE, SIDE] = [(34 * Math.PI) / 180, (45 * Math.PI) / 180]
    for (const pitch of [0, -0.5, -1]) {
      const { flight } = jump(walk, 0, 0, 1 / STEP, pitch)
      const [right, up] = [rightOf(EAST), vec3(0, 1, 0)]
      const ahead = add(scale(aheadOf(EAST), Math.cos(pitch)), scale(up, Math.sin(pitch)))
      const above = add(scale(aheadOf(EAST), -Math.sin(pitch)), scale(up, Math.cos(pitch)))
      const hands = flight.slice(18).map(({ pose, eye }) => SIDES.map((side) => {
        const way = sub(place(pose, `${side}:finger10`), eyesAt(eye, EAST, pitch))
        return { below: Math.atan2(-dot(way, above), dot(way, ahead)), aside: signOf(side) * Math.atan2(dot(way, right), dot(way, ahead)) }
      }))
      for (const { below, aside } of hands.flat()) {
        expect(below, `pitch ${pitch}`).toBeGreaterThan(0)
        expect(below, `pitch ${pitch}`).toBeLessThan(EDGE)
        // Further apart than those of somebody who walks.
        expect(aside, `pitch ${pitch}`).toBeGreaterThan(0.6)
        expect(aside, `pitch ${pitch}`).toBeLessThan(SIDE)
      }
    }
  })

  it('leaves the hips where they are, below the eyes and in the direction of the way', () => {
    for (const [walk, slope] of [[RUN, -0.27], [WALK, -0.6], [{ right: 1 }, 0]] as const) for (const late of [0, 4, 8]) {
      const { flight, landing } = jump(walk, slope, late)
      const moments = [...flight.slice(6), landing].map(({ pose, eye }) => {
        const { x, z } = rotate(pose.get('pelvis')!.rotation, vec3(1, 0, 0))
        return { below: eye.y - place(pose, 'pelvis').y, yaw: Math.atan2(-z, x) }
      })
      // Hips that are turned all the way to the side are right where angles begin anew: count from the first moment.
      const seen = moments.map(({ below, yaw }) => ({ below, yaw: turnBetween(moments[0]!.yaw, yaw) }))
      for (const what of ['below', 'yaw'] as const) {
        const values = seen.map((moment) => moment[what])
        expect(Math.max(...values) - Math.min(...values), `${what}, ${JSON.stringify(walk)}, late by ${late}`).toBeLessThan(what === 'yaw' ? 0.15 : 0.03)
      }
    }
  })

  it('takes the legs along: no foot jumps, and none gets into the ground', () => {
    for (const walk of [STAND, WALK, RUN]) for (const { slope, late } of [...EVERY, { slope: walk === RUN ? 0.27 : 0.5, late: 6 }]) {
      const { flight, landing, after } = jump(walk, slope, late)
      const all = [...flight, landing, ...after]
      for (const side of SIDES) {
        const where = `${side}, ${JSON.stringify(walk)}, slope ${slope}, late by ${late}`
        expect(Math.max(...speeds(all, side)), where).toBeLessThan(12)
        expect(Math.min(...all.map((moment) => clearance(moment, side, slope))), where).toBeGreaterThan(-0.01)
      }
    }
  })

  it.each([['somebody who stands', STAND], ['a walker', WALK], ['a runner', RUN]] as const)('below a trunk does not take the eyes of %s into it', (_, walk) => {
    for (const under of [1.85, 1.95, 2.1, 2.3]) for (const late of [0, 5, 10]) {
      const trunk = { center: add(START, vec3(3, under + 0.5, 0)), half: vec3(6, 0.5, 2), rotation: quatFromYaw(0), material: 'stone', part: 'wall' } as const
      const scene = walkScene({ build: (world) => world.addRuins([trunk]) })
      scene.go(0.5 + late * STEP, walk)
      const heights: number[] = []
      scene.go(STEP, { ...walk, jump: true })
      scene.go(0.8, walk, ({ eye }) => heights.push(eye.y))
      expect(Math.max(...heights), `${under} m above the ground, late by ${late}`).toBeLessThan(under - 0.08)
      expect(heights.at(-1), `${under} m above the ground, late by ${late}`).toBeLessThan(1.7)
    }
  })

  it('up onto a bank does not take the boots through it', () => {
    // The ground consists of squares of half a metre.
    const bank = (ahead: number): number => 0.55 * clamp01((ahead - 2) / 0.5)
    for (const [walk, seconds] of [[WALK, 0.5], [RUN, 0.2]] as const) for (let late = 0; late < 10; late++) {
      const scene = walkScene({ groundAt: bank })
      scene.go(seconds + late * 2 * STEP, walk)
      const deepest: number[] = []
      const watch = (moment: Moment): void => { deepest.push(...SIDES.flatMap((side) => solePoints(moment, side).map(({ x, y }) => bank(x - START.x) - y))) }
      scene.go(STEP, { ...walk, jump: true }, watch)
      scene.go(0.7, walk, watch)
      expect(Math.max(...deepest), `${JSON.stringify(walk)}, late by ${late}`).toBeLessThan(0.05)
    }
  })
})
