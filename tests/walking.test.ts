import { beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, lerp3, normalize, rotate, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { Figure } from '../src/player/figure'
import { eyesAt } from '../src/player/head'
import { eyesOnTheMove } from '../src/player/player'
import { BODY, signOf, SIDES, TOES, type Bone, type FigurePose, type Side } from '../src/player/skeleton'
import { stepLength, swayOf, swingingAt } from '../src/player/sway'
import { bodyParts, CLOTH, type Part } from '../src/render/bodyShape'
import { HANDS_FREE } from './handScene'

/** Metres per second: sneaking, walking and running. */
const PACES = { quiet: 1.05, walk: 2.1, run: 4.3 } as const
/** Speed, and 1 ahead or -1 backwards. */
const WALKS = [[PACES.quiet, 1], [PACES.walk, 1], [PACES.run, 1], [1.5, -1], [PACES.walk, -1]] as const
const DEGREES = 180 / Math.PI

/** One picture of somebody who walks. `phase` counts steps from 0 to 2: the right foot lands at 0, the left one at 1. */
interface Picture { readonly phase: number; readonly pose: FigurePose; readonly at: Vec3 }
const cache = new Map<string, readonly Picture[]>()
/** Some seconds on level ground, after the first steps. `way` is 1 ahead and -1 backwards. */
const walk = (speed: number, way: 1 | -1 = 1): readonly Picture[] => {
  const key = `${speed} ${way}`
  const known = cache.get(key)
  if (known) return known
  const figure = new Figure()
  const step = stepLength(speed, way)
  let [walked, z] = [step / 2, 0]
  const pictures: Picture[] = []
  for (let t = 0; t < 5; t += STEP) {
    const now = Math.min(speed, t * 8)
    z -= way * now * STEP
    walked += now * STEP
    const stride = { count: Math.floor(walked / step), progress: (walked / step) % 1, length: step }
    const sway = swayOf(stride, swingingAt(now))
    const at = vec3(0, 0, z)
    const pose = figure.update({
      feet: at, level: vec3(sway.aside, eyesOnTheMove(now) + sway.up, z), yaw: 0, pitch: 0, motion: vec3(0, 0, -way * now), grounded: true, stride, footing: () => 0,
      ...HANDS_FREE,
    }, STEP)
    if (t > 2.5) pictures.push({ phase: (stride.count % 2) + stride.progress, pose, at })
  }
  cache.set(key, pictures)
  return pictures
}

const place = ({ pose }: Picture, bone: Bone): Vec3 => pose.get(bone)!.position
/** Degrees: toes down (+) or up (-). */
const pitchOf = ({ pose }: Picture, bone: Bone): number => -Math.asin(rotate(pose.get(bone)!.rotation, vec3(0, 0, -1)).y) * DEGREES
/** Degrees that a knee is bent: 0 for a straight leg. */
const kneeOf = (picture: Picture, side: Side): number => {
  const [hip, knee, ankle] = (['thigh', 'shin', 'foot'] as const).map((bone) => place(picture, `${side}:${bone}`))
  return 180 - Math.acos(dot(normalize(sub(hip!, knee!)), normalize(sub(ankle!, knee!)))) * DEGREES
}
/** Pictures of the right leg between two moments, counted in steps from its landing. */
const between = (pictures: readonly Picture[], from: number, to: number): readonly Picture[] => pictures.filter(({ phase }) => phase >= from && phase < to)
const most = (numbers: readonly number[]): number => Math.max(...numbers)
const least = (numbers: readonly number[]): number => Math.min(...numbers)
const mean = (numbers: readonly number[]): number => numbers.reduce((sum, n) => sum + n, 0) / numbers.length
/** 1 when two things go up and down together, -1 when one goes up while the other goes down. */
const together = (a: readonly number[], b: readonly number[]): number => {
  const [ma, mb] = [mean(a), mean(b)]
  const sum = (f: (i: number) => number): number => a.reduce((s, _, i) => s + f(i), 0)
  return sum((i) => (a[i]! - ma) * (b[i]! - mb)) / Math.sqrt(sum((i) => (a[i]! - ma) ** 2) * sum((i) => (b[i]! - mb) ** 2))
}

/** The soles of the drawn boots: the lowest corners of the mesh, with the bones that they follow. */
interface Corner { readonly at: Vec3; readonly follow: ReturnType<Part['follow']> }
let soles: Readonly<Record<Side, readonly Corner[]>>
/** Where the bones of the foot are in a body that stands upright. */
const REST: Partial<Record<Bone, Vec3>> = Object.fromEntries(SIDES.flatMap((side) => {
  const x = signOf(side) * BODY.hip.x
  return [[`${side}:shin`, vec3(x, BODY.knee, 0)], [`${side}:foot`, vec3(x, BODY.ankle, 0)], [`${side}:toes`, vec3(x, TOES.up, -TOES.ahead)]]
}))
/** The way the graphics card moves a corner: with both of its bones, and something in between. */
const drawn = (pose: FigurePose, { at, follow: [bone, next, share] }: Corner): Vec3 => {
  const moved = (name: Bone): Vec3 => add(pose.get(name)!.position, rotate(pose.get(name)!.rotation, sub(at, REST[name]!)))
  return lerp3(moved(bone as Bone), moved(next as Bone), share)
}

beforeAll(() => {
  const corners = bodyParts().filter(({ cloth }) => cloth === CLOTH.boots).flatMap(({ surface: { position }, follow }) =>
    Array.from({ length: position.length / 3 }, (_, i) => vec3(position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!))
      .filter(({ y }) => y < 0.03).map((at) => ({ at, follow: follow(at.x, at.y, at.z) })))
  soles = { left: corners.filter(({ at }) => at.x < 0), right: corners.filter(({ at }) => at.x > 0) }
})

describe('steps', () => {
  it('get longer and quicker when somebody walks faster, in the same ratio', () => {
    const ratio = (speed: number): number => stepLength(speed) / (speed / stepLength(speed))
    for (const speed of [0.8, 1.05, 1.5, 2.1]) expect(ratio(speed)).toBeCloseTo(ratio(1.4), 5)
    expect(stepLength(2.1)).toBeGreaterThan(stepLength(1.05) * 1.3)
  })

  it('of a runner get longer, not quicker, and those of somebody who walks backwards are short', () => {
    expect(4.3 / stepLength(4.3)).toBeCloseTo(3.8 / stepLength(3.8), 5)
    expect(stepLength(1.5, -1)).toBeLessThan(stepLength(1.5) * 0.9)
  })

  it('do not move the body suddenly when the next one is much shorter or longer', () => {
    const [last, next] = [swayOf({ count: 3, progress: 0.9999, length: 1.3 }, swingingAt(1.6)), swayOf({ count: 4, progress: 0, length: 0.5 }, swingingAt(1.6))]
    for (const what of ['up', 'aside', 'dip'] as const) expect(Math.abs(next[what] - last[what]), what).toBeLessThan(0.0005)
  })
})

describe('a walker', () => {
  it('comes down with the heel, rolls over the whole sole and leaves with the toes', () => {
    for (const speed of [PACES.quiet, PACES.walk]) {
      const pictures = walk(speed)
      const landing = between(pictures, 0, 0.07).map((picture) => pitchOf(picture, 'right:foot'))
      expect(least(landing)).toBeLessThan(-12)
      expect(least(landing)).toBeGreaterThan(-30)
      for (const picture of between(pictures, 0.25, 0.55)) expect(Math.abs(pitchOf(picture, 'right:foot'))).toBeLessThan(1)
      const leaving = between(pictures, 1.05, 1.16)
      expect(most(leaving.map((picture) => pitchOf(picture, 'right:foot')))).toBeGreaterThan(35)
      // The boot bends where the toes begin: they stay on the ground.
      expect(most(leaving.map((picture) => pitchOf(picture, 'right:toes')))).toBeLessThan(20)
    }
  })

  it('has one foot on the ground at any time, and both for a moment', () => {
    for (const speed of [PACES.quiet, PACES.walk]) {
      const lifted = walk(speed).map(({ pose }) => SIDES.filter((side) => Math.min(...soles[side].map((corner) => drawn(pose, corner).y)) > 0.012).length)
      expect(most(lifted)).toBe(1)
      expect(lifted.filter((n) => n === 0).length / lifted.length).toBeGreaterThan(0.1)
    }
  })

  it('bends the knee of the leg in the air, and lands on one that is nearly straight', () => {
    const pictures = walk(PACES.walk)
    const swing = most(between(pictures, 1.2, 1.9).map((picture) => kneeOf(picture, 'right')))
    expect(swing).toBeGreaterThan(42)
    expect(swing).toBeLessThan(72)
    expect(mean(between(pictures, 0, 0.05).map((picture) => kneeOf(picture, 'right')))).toBeLessThan(22)
    // The knee gives a little under the weight.
    expect(most(between(pictures, 0.1, 0.4).map((picture) => kneeOf(picture, 'right')))).toBeGreaterThan(20)
  })

  it('has the hips lowest with both feet on the ground, and carries the head more steadily than the hips', () => {
    const pictures = walk(PACES.walk)
    const heights = pictures.map((picture) => place(picture, 'pelvis').y)
    const rise = most(heights) - least(heights)
    expect(rise).toBeGreaterThan(0.035)
    expect(rise).toBeLessThan(0.065)
    const lowest = pictures[heights.indexOf(least(heights))]!.phase % 1
    expect(Math.min(lowest, 1 - lowest)).toBeLessThan(0.2)
    const necks = pictures.map(({ pose }) => add(pose.get('chest')!.position, rotate(pose.get('chest')!.rotation, vec3(0, BODY.neck - BODY.waist, 0))).y)
    expect(most(necks) - least(necks)).toBeLessThan(rise * 0.7)
  })

  it('swings each arm with the leg of the other side, and turns the shoulders against the hips', () => {
    for (const speed of [PACES.walk, PACES.run]) {
      const pictures = walk(speed)
      const ahead = (bone: Bone): readonly number[] => pictures.map((picture) => picture.at.z - place(picture, bone).z)
      const turned = (bone: Bone): readonly number[] => pictures.map(({ pose }) => { const { x, z } = rotate(pose.get(bone)!.rotation, vec3(1, 0, 0)); return Math.atan2(-z, x) * DEGREES })
      for (const side of SIDES) {
        expect(together(ahead(`${side}:foreArm`), ahead(`${side}:foot`)), `${side} at ${speed}`).toBeLessThan(-0.75)
        expect(most(ahead(`${side}:foreArm`)) - least(ahead(`${side}:foreArm`))).toBeGreaterThan(0.05)
      }
      expect(together(turned('pelvis'), turned('chest'))).toBeLessThan(-0.9)
      expect(most(turned('pelvis'))).toBeGreaterThan(3)
      expect(most(turned('pelvis'))).toBeLessThan(8)
    }
  })
})

describe('somebody who walks backwards', () => {
  it('comes down with the toes and leaves with the heel', () => {
    const pictures = walk(1.5, -1)
    expect(most(between(pictures, 0, 0.07).map((picture) => pitchOf(picture, 'right:foot')))).toBeGreaterThan(20)
    expect(least(between(pictures, 1, 1.16).map((picture) => pitchOf(picture, 'right:foot')))).toBeLessThan(-5)
  })
})

describe('a runner', () => {
  it('has both feet in the air between two steps, and lands on nearly the whole foot', () => {
    const pictures = walk(PACES.run)
    const flying = pictures.filter(({ pose }) => SIDES.every((side) => Math.min(...soles[side].map((corner) => drawn(pose, corner).y)) > 0.012))
    expect(flying.length / pictures.length).toBeGreaterThan(0.15)
    expect(flying.length / pictures.length).toBeLessThan(0.45)
    expect(least(between(pictures, 0, 0.07).map((picture) => pitchOf(picture, 'right:foot')))).toBeGreaterThan(-12)
  })

  it('lifts the heel far up behind, and catches the weight with a bent knee', () => {
    const pictures = walk(PACES.run)
    expect(most(between(pictures, 1, 1.8).map((picture) => kneeOf(picture, 'right')))).toBeGreaterThan(85)
    const stance = most(between(pictures, 0.1, 0.5).map((picture) => kneeOf(picture, 'right')))
    expect(stance).toBeGreaterThan(35)
    expect(stance).toBeLessThan(60)
  })
})

describe('boots', () => {
  it('neither sink into the ground nor slide over it', () => {
    for (const [speed, way] of WALKS) for (const side of SIDES) {
      const pictures = walk(speed, way)
      const name = `${side} at ${speed * way}`
      pictures.slice(1).forEach(({ pose, phase }, i) => {
        const corners = soles[side].map((corner) => drawn(pose, corner))
        const lowest = least(corners.map(({ y }) => y))
        expect(lowest, name).toBeGreaterThan(-0.004)
        // Steps since this foot has landed. A picture later it is at rest, and shortly before the next step it leaves.
        const since = (phase - (side === 'left' ? 1 : 0) + 2) % 2
        if (since < 0.12 || since > (speed === PACES.run ? 0.56 : 1.1)) return
        expect(lowest, name).toBeLessThan(0.008)
        const moved = corners.flatMap((corner, n) => {
          const before = drawn(pictures[i]!.pose, soles[side][n]!)
          return corner.y < lowest + 0.0015 ? [Math.hypot(corner.x - before.x, corner.z - before.z)] : []
        })
        expect(least(moved), name).toBeLessThan(0.004)
      })
    }
  })

  it('do not jerk the hips when they land or leave the ground', () => {
    for (const [speed, way] of WALKS) {
      const hips = walk(speed, way).map((picture) => place(picture, 'pelvis'))
      const jolts = hips.slice(2).map((now, i) => length(add(sub(now, hips[i + 1]!), sub(hips[i]!, hips[i + 1]!))) / STEP ** 2)
      // Metres per second squared: walkers land with one and a half times their weight, runners with two or three.
      expect(most(jolts), `at ${speed * way}`).toBeLessThan(speed === PACES.run ? 28 : 15)
    }
  })

  it('and legs never jump from one place to another', () => {
    for (const [speed, way] of WALKS) {
      const pictures = walk(speed, way)
      for (const bone of ['right:foot', 'right:shin', 'left:foot', 'left:shin'] as const) pictures.slice(1).forEach((picture, i) => {
        // A foot in the air is about three times as fast as the walker.
        expect(length(sub(place(picture, bone), place(pictures[i]!, bone))) / STEP, `${bone} at ${speed * way}`).toBeLessThan(speed * 3.6 + 1)
      })
    }
  })
})

describe('the own hands of somebody on the way who looks ahead', () => {
  /** Half the height of the picture, as a tangent: the lower edge is at -1. */
  const HALF = Math.tan((34 * Math.PI) / 180)
  /** Height of the hand in the picture that is seen best, for every picture. */
  const heights = (speed: number): readonly number[] => walk(speed).map((picture) => {
    const sway = swayOf({ count: Math.floor(picture.phase), progress: picture.phase % 1, length: stepLength(speed) }, swingingAt(speed))
    const eyes = eyesAt(vec3(sway.aside, eyesOnTheMove(speed) + sway.up, picture.at.z), 0, 0)
    return most(SIDES.flatMap((side) => (['finger10', 'finger22'] as const).map((bone) => {
      const way = sub(place(picture, `${side}:${bone}`), eyes)
      return way.z < -0.05 ? way.y / -way.z / HALF : -Infinity
    })))
  })

  it('stay below the picture of a walker, and only just: whoever looks down a little sees them swing', () => {
    expect(most(heights(PACES.walk))).toBeLessThan(-1)
    expect(most(heights(PACES.walk))).toBeGreaterThan(-1.25)
  })

  it('come up to the lower edge while somebody runs, one after the other, and never further', () => {
    const seen = heights(PACES.run)
    expect(most(seen)).toBeGreaterThan(-0.95)
    expect(most(seen)).toBeLessThan(-0.7)
    expect(seen.filter((height) => height > -1).length / seen.length).toBeLessThan(0.5)
  })
})

it('an arm that points to where a thing is to fly does so at every pace', () => {
  /** How steeply the left forearm points upward, degrees, on average over some steps. */
  const steepness = (speed: number): number => {
    const [figure, step] = [new Figure(), stepLength(speed)]
    const seen: number[] = []
    for (let t = 0; t < 4; t += STEP) {
      const walked = speed * t
      const stride = { count: Math.floor(walked / step), progress: (walked / step) % 1, length: step }
      const at = vec3(0, 0, -walked)
      const pose = figure.update({ ...HANDS_FREE, feet: at, level: vec3(0, eyesOnTheMove(speed), at.z), yaw: 0, pitch: 0, motion: vec3(0, 0, -speed), grounded: true, stride, footing: () => 0, drawn: 1 }, STEP)
      const arm = normalize(sub(pose.get('left:hand')!.position, pose.get('left:foreArm')!.position))
      if (t > 1.5) seen.push(Math.asin(arm.y) * DEGREES)
    }
    return mean(seen)
  }
  const standing = steepness(0)
  for (const speed of [PACES.walk, PACES.run]) expect(Math.abs(steepness(speed) - standing), `${speed} m/s`).toBeLessThan(10)
})

it('a runner who is stopped dead does not throw the arms about', () => {
  const figure = new Figure()
  const [long, hands] = [stepLength(PACES.run), new Map<Side, { readonly at: Vec3; readonly speed: Vec3 }>()]
  let [walked, z] = [0, 0]
  for (let t = 0; t < 3; t += STEP) {
    const now = t < 2 ? PACES.run : 0
    z -= now * STEP
    walked += now * STEP
    const stride = { count: Math.floor(walked / long), progress: (walked / long) % 1, length: long }
    const level = vec3(0, eyesOnTheMove(now), z)
    const pose = figure.update({ feet: vec3(0, 0, z), level, yaw: 0, pitch: 0, motion: vec3(0, 0, -now), grounded: true, stride, footing: () => 0, ...HANDS_FREE }, STEP)
    for (const side of SIDES) {
      const [at, before] = [sub(pose.get(`${side}:hand`)!.position, pose.get('chest')!.position), hands.get(side)]
      const speed = before ? scale(sub(at, before.at), 1 / STEP) : vec3(0, 0, 0)
      // Metres per second: also for a moment nobody moves an arm faster.
      if (t > 1.9) expect(length(speed), `${side} at ${t.toFixed(2)}`).toBeLessThan(7)
      hands.set(side, { at, speed })
    }
  }
})
