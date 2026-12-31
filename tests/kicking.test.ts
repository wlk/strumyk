import { beforeAll, describe, expect, it } from 'vitest'
import { add, cross, distance, dot, length, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { Figure, type Posture } from '../src/player/figure'
import { KICK, Kick as KickOfLeg, kickTimes } from '../src/player/kick'
import { headDuring, kickedBody, kickedFoot, type Swing } from '../src/player/kickPose'
import { BODY, SIDES, signOf, SOLE, type Bone, type FigurePose } from '../src/player/skeleton'
import { place } from './bones'
import { HANDS_FREE } from './handScene'
import { jointsOf } from './anatomy'
import { centreOf } from './weight'

beforeAll(loadRapier)

const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, 1.64, 0), yaw: 0, pitch: -0.4, motion: vec3(0, 0, 0), grounded: true,
  stride: { count: 0, progress: 0, length: 0.75 }, footing: () => 0, ...HANDS_FREE,
}
/** Where the middle of the sole goes: up to a stone, a trunk, down on a sheet of ice next to the bank, and through leaves and up again. */
type Kick = Omit<Swing, 'time'>
const STONE: Kick = { side: 'right', onto: null, walking: false, from: 'behind', goesOn: 1, share: 1, at: vec3(0.08, 0.07, -0.55), over: 0.07 }
const TRUNK: Kick = { ...STONE, goesOn: 0, at: vec3(0.08, 0.13, -0.5), over: 0.13 }
const ICE: Kick = { ...STONE, from: 'above', goesOn: 0, at: vec3(0.05, -0.05, -0.6), over: 0.04 }
const FAR: Kick = { ...STONE, at: vec3(0.05, 0.07, -0.78) }
const LOW: Kick = { ...ICE, at: vec3(0.05, -0.15, -0.45) }
const LEFT: Kick = { ...STONE, side: 'left', at: vec3(-0.08, 0.07, -0.55) }
const LEAVES: Kick = { ...STONE, from: 'along', at: vec3(0.08, 0.2, -0.7), over: 0.2 }
const ALL = { STONE, TRUNK, ICE, FAR, LOW, LEFT, LEAVES }
type Name = keyof typeof ALL
const NOWHERE = vec3(0, 0, 0)
const NAMES = Object.keys(ALL) as Name[]
/** A piece of wood of 5 kg takes this much of the speed that the boot has. */
const WOOD: Kick = { ...STONE, goesOn: 0.45 }

interface Picture { readonly time: number; readonly pose: FigurePose }
/** One picture for every step, from the last one before the kick until the leg stands again. `load`: what the arms carry, kilograms. */
const kick = (swing: Kick, dt = STEP, load = 0): readonly Picture[] => {
  const { seconds } = kickTimes(swing.goesOn)
  const figure = new Figure()
  for (let time = 0; time < 0.8; time += dt) figure.update({ ...standing, load }, dt)
  const pictures: Picture[] = [{ time: 0, pose: figure.update({ ...standing, load }, dt) }]
  for (let time = dt; time < seconds; time += dt) {
    const now = { ...swing, time }
    pictures.push({ time, pose: figure.update({ ...standing, load, level: add(standing.level, headDuring(kickedBody(now, standing.feet, 0), 0)), kick: now }, dt) })
  }
  for (let time = seconds; time < seconds + 0.2; time += dt) pictures.push({ time, pose: figure.update({ ...standing, load }, dt) })
  return pictures
}
const at = (pictures: readonly Picture[], time: number): Picture => pictures.reduce((best, now) => (Math.abs(now.time - time) < Math.abs(best.time - time) ? now : best))
const angleBetween = (a: Vec3, b: Vec3): number => Math.atan2(length(cross(a, b)), dot(a, b))
const along = (pose: FigurePose, from: Bone, to: Bone): Vec3 => sub(place(pose, to), place(pose, from))
const kneeOf = (pose: FigurePose, side = 'right' as Swing['side']): number => angleBetween(along(pose, `${side}:thigh`, `${side}:shin`), along(pose, `${side}:shin`, `${side}:foot`))
/** The middle of the sole, below and ahead of the ankle of a foot with this pitch. */
const soleBelow = (ankle: Vec3, pitch: number): Vec3 =>
  add(ankle, vec3(0, -Math.cos(pitch) * BODY.ankle + Math.sin(pitch) * SOLE, -Math.sin(pitch) * BODY.ankle - Math.cos(pitch) * SOLE))
const soleOf = (pose: FigurePose, side: Swing['side']): Vec3 => {
  const [ankle, toes] = [place(pose, `${side}:foot`), place(pose, `${side}:toes`)]
  const front = sub(toes, ankle)
  return soleBelow(ankle, Math.atan2(front.y, -front.z) + Math.atan2(BODY.ankle - 0.03, 0.115))
}
/** Speed of something in every picture but the first. */
interface Moment { readonly time: number; readonly speed: number }
const speeds = (pictures: readonly Picture[], change: (before: FigurePose, now: FigurePose) => number): readonly Moment[] =>
  pictures.slice(1).map(({ time, pose }, i) => ({ time, speed: change(pictures[i]!.pose, pose) / (time - pictures[i]!.time) }))
const fastest = (all: readonly Moment[]): Moment => all.reduce((best, now) => (now.speed > best.speed ? now : best))
const moving = (bone: Bone) => (before: FigurePose, now: FigurePose): number => distance(place(now, bone), place(before, bone))

describe('a kick', () => {
  it('at a stone or a trunk begins behind the body, with a bent knee', () => {
    for (const swing of [STONE, TRUNK]) {
      const pictures = kick(swing)
      const [rest, drawn, bent] = [0, KICK.swings, 0.2].map((time) => at(pictures, time).pose) as [FigurePose, FigurePose, FigurePose]
      expect(place(drawn, 'right:foot').z).toBeGreaterThan(place(rest, 'right:foot').z + 0.2)
      expect(kneeOf(bent)).toBeGreaterThan(1)
      expect(kneeOf(at(pictures, KICK.lands).pose)).toBeLessThan(kneeOf(bent) - 0.3)
    }
  })

  it('through leaves stays close to the ground until the boot is well ahead, and swings up then', () => {
    const pictures = kick(LEAVES)
    const soles = pictures.filter(({ time }) => time > 0.18 && time < 0.4).map(({ pose }) => soleOf(pose, 'right'))
    const low = soles.filter(({ z }) => z < 0.1 && z > -0.4)
    expect(low.length).toBeGreaterThan(3)
    for (const { y } of low) expect(y).toBeLessThan(0.08)
    expect(Math.max(...soles.map(({ y }) => y))).toBeGreaterThan(0.22)
  })

  it('of a walker goes through leaves just as low, from behind the body on, and up at the end', () => {
    const ankle = vec3(0.095, 0.17, 0.33)
    const behind = { at: sub(ankle, vec3(0, BODY.ankle, 0)), yaw: 0, tilt: -0.5, slope: 0, lifted: 0, ankle }
    const soles = Array.from({ length: Math.round(kickTimes(1).leaves / STEP) }, (_, n) => {
      const foot = kickedFoot(behind, vec3(0.095, 0.93, 0), { ...LEAVES, walking: true, time: n * STEP }, 0)
      return soleBelow(foot.ankle, foot.tilt)
    })
    const low = soles.filter(({ z }) => z < 0.1 && z > -0.4)
    expect(low.length).toBeGreaterThan(3)
    for (const { y, z } of low) expect(y, `at ${z.toFixed(2)}`).toBeLessThan(0.1)
    for (const { y, z } of soles) expect(y, `at ${z.toFixed(2)}`).toBeGreaterThan(0)
    expect(Math.max(...soles.map(({ y }) => y))).toBeGreaterThan(0.2)
  })

  it('pushes on until the leg is nearly straight and well up in the air, waits there for a moment, and comes back slowly', () => {
    for (const swing of [WOOD, STONE, { ...WOOD, ...LEFT, goesOn: 0.45 }]) {
      const { highest, leaves, seconds } = kickTimes(swing.goesOn)
      const [pictures, bone] = [kick(swing), `${swing.side}:foot` as const]
      const [landed, up, still] = [KICK.lands, highest, leaves].map((time) => place(at(pictures, time).pose, bone)) as [Vec3, Vec3, Vec3]
      // As in the film: up for a fifth of a second, and back for a third.
      expect(highest - KICK.lands).toBeGreaterThan(0.15)
      expect(seconds - leaves).toBeGreaterThan(0.3)
      expect(up.y).toBeGreaterThan(0.4)
      expect(up.y).toBeLessThan(0.75)
      expect(up.z).toBeLessThan(landed.z - 0.1)
      expect(kneeOf(at(pictures, highest).pose, swing.side)).toBeLessThan(0.35)
      expect(distance(still, up)).toBeLessThan(0.02)
      expect(Math.max(...pictures.map(({ pose }) => place(pose, bone).y))).toBeLessThan(up.y + 0.02)
      // The toes point ahead and up, and nobody looks at the whole sole.
      const toes = along(at(pictures, highest).pose, bone, `${swing.side}:toes`)
      expect(Math.atan2(toes.y, -toes.z)).toBeLessThan(0.3)
      expect(Math.atan2(toes.y, -toes.z)).toBeGreaterThan(-0.3)
    }
  })

  it('goes less far the heavier the thing is, and no further than to a trunk', () => {
    const heights = [0.45, 0.2, 0.15, 0].map((goesOn) => {
      const pictures = kick({ ...STONE, goesOn })
      return Math.max(...pictures.filter(({ time }) => time >= KICK.lands).map(({ pose }) => place(pose, 'right:foot').y)) - place(at(pictures, KICK.lands).pose, 'right:foot').y
    })
    expect(heights).toEqual(heights.toSorted((a, b) => b - a))
    // The boot is only lifted a little on its way back.
    expect(heights.at(-1)).toBeLessThan(0.08)
    expect(kickTimes(0).seconds).toBeLessThan(kickTimes(0.45).seconds)
  })

  it('on ice begins with a lifted knee, and the boot comes from above', () => {
    const pictures = kick(ICE)
    const lifted = at(pictures, 0.2).pose
    expect(place(lifted, 'right:shin').z).toBeLessThan(place(lifted, 'right:thigh').z - 0.25)
    expect(place(lifted, 'right:foot').y).toBeGreaterThan(BODY.ankle + 0.12)
    for (const { time, pose } of pictures) if (time > KICK.swings && time < KICK.lands) expect(soleOf(pose, 'right').y, `at ${time.toFixed(2)}`).toBeGreaterThan(ICE.at.y)
  })

  it.each(NAMES)('%s: the boot is there when it counts, with the knee still bent, and never as fast as then', (name) => {
    const { side, at: goal } = ALL[name]
    const pictures = kick(ALL[name])
    const landed = at(pictures, KICK.lands).pose
    expect(distance(soleOf(landed, side), goal)).toBeLessThan(0.03)
    expect(kneeOf(landed, side)).toBeGreaterThan(0.45)
    const all = speeds(pictures, moving(`${side}:foot`))
    const { time, speed } = fastest(all)
    // Through leaves it is fastest on the way there.
    const counts = name === 'LEAVES' ? KICK.lands - 0.06 : KICK.lands
    expect(Math.abs(time - counts)).toBeLessThan(0.06)
    expect(all.reduce((best, now) => (Math.abs(now.time - counts) < Math.abs(best.time - counts) ? now : best)).speed).toBeGreaterThan(speed * 0.8)
    expect(speed).toBeGreaterThan(4)
    expect(speed).toBeLessThan(11)
    // Nobody is that fast from the first moment on.
    expect(all[0]!.speed).toBeLessThan(1.5)
  })

  it('moves the thigh first and then the shin, like a whip', () => {
    const turning = (from: Bone, to: Bone) => fastest(speeds(kick(STONE, 1 / 240), (before, now) => angleBetween(along(before, from, to), along(now, from, to))).filter(({ time }) => time > KICK.swings && time <= KICK.lands + 0.01))
    const [thigh, shin] = [turning('right:thigh', 'right:shin'), turning('right:shin', 'right:foot')]
    expect(thigh.time).toBeLessThan(shin.time - 0.03)
    expect(shin.speed).toBeGreaterThan(thigh.speed)
  })

  it.each(NAMES)('%s: the other leg stands still and carries the body', (name) => {
    const pictures = kick(ALL[name])
    const rest = pictures[0]!.pose
    const other = SIDES.find((side) => side !== ALL[name].side)!
    // Whoever stamps down bends that knee so far that the heel comes up. The toes stay.
    for (const { time, pose } of pictures) expect(distance(place(pose, `${other}:toes`), place(rest, `${other}:toes`)), `at ${time.toFixed(2)}`).toBeLessThan(0.006)
    const { pose } = at(pictures, KICK.lands)
    const off = (now: FigurePose): number => Math.abs(centreOf(now).x - place(now, `${other}:foot`).x)
    expect(off(pose)).toBeLessThan(off(rest) - 0.02)
  })

  it('takes the opposite arm along, and the back leans away from the leg', () => {
    for (const swing of [STONE, LEFT]) {
      const pictures = kick(swing)
      const [rest, drawn, landed] = [0, KICK.swings, KICK.lands].map((time) => at(pictures, time).pose) as [FigurePose, FigurePose, FigurePose]
      const [same, other] = [swing.side, SIDES.find((side) => side !== swing.side)!]
      expect(place(landed, `${other}:hand`).y).toBeGreaterThan(place(drawn, `${other}:hand`).y + 0.1)
      expect(place(landed, `${same}:hand`).y).toBeLessThan(place(drawn, `${same}:hand`).y - 0.1)
      expect(place(landed, 'pelvis').z).toBeLessThan(place(rest, 'pelvis').z - 0.05)
      expect((place(landed, 'pelvis').x - place(rest, 'pelvis').x) * signOf(same)).toBeLessThan(-0.03)
    }
  })

  it('with a heavy rock in the arms leans further back, but turns neither chest nor hips round to there', () => {
    for (const swing of [STONE, LEFT, LEAVES]) for (const { time, pose } of kick(swing, STEP, 25)) {
      const { backTurned, neckTurned } = jointsOf(pose, swing.side)
      expect(Math.abs(backTurned), `back, ${swing.side} at ${time.toFixed(2)}`).toBeLessThan(0.45)
      expect(Math.abs(neckTurned), `neck, ${swing.side} at ${time.toFixed(2)}`).toBeLessThan(0.45)
    }
  })

  it.each(NAMES)('%s: the boot stays above the ground, except where it lands', (name) => {
    const { side, at: goal } = ALL[name]
    for (const { time, pose } of kick(ALL[name])) {
      if (goal.y < 0 && place(pose, `${side}:foot`).z < goal.z + 0.25) continue
      const [toes, ankle] = [place(pose, `${side}:toes`), place(pose, `${side}:foot`)]
      const tip = add(toes, vec3(0, ((toes.y - ankle.y + 0.07) / 0.115) * 0.065, 0))
      expect(tip.y, `at ${time.toFixed(2)}`).toBeGreaterThan(0.005)
    }
  })

  it.each(NAMES)('%s: nothing jumps, and the leg stands where it stood', (name) => {
    const { side } = ALL[name]
    const pictures = kick(ALL[name])
    for (const bone of ['pelvis', 'chest', 'left:hand', 'right:hand'] as const) {
      const { time, speed } = fastest(speeds(pictures, moving(bone)))
      expect(speed, `${bone} at ${time.toFixed(2)}`).toBeLessThan(bone.endsWith('hand') ? 3.5 : 2.2)
    }
    expect(distance(place(pictures.at(-1)!.pose, `${side}:foot`), place(pictures[0]!.pose, `${side}:foot`))).toBeLessThan(0.01)
    const all = speeds(pictures, moving(`${side}:foot`))
    all.slice(1).forEach(({ time, speed }, i) => { if (Math.abs(time - KICK.lands) > 0.04) expect(Math.abs(speed - all[i]!.speed), `boot at ${time.toFixed(2)}`).toBeLessThan(3) })
  })

  it.each([['up a bank', 0.93, 0.4], ['up a low bank', 0.93, 0.2], ['of somebody who bends down', 0.55, 0.05], ['on level ground', 0.93, 0.03]] as const)('%s swings no leg up like that of a dancer', (_, hipUp, up) => {
    const hip = vec3(BODY.hip.x, hipUp, 0)
    const ankle = vec3(BODY.hip.x, BODY.ankle, 0.05)
    const foot = { at: vec3(BODY.hip.x, 0, 0.05), yaw: 0, tilt: 0, slope: 0, lifted: 0, ankle }
    for (const goesOn of [0, 0.25, 0.45, 1]) for (const walking of [false, true]) {
      const swing: Kick = { ...STONE, at: vec3(0.08, up, -0.62), over: 0.03, goesOn, walking }
      for (let time = 0; time < kickTimes(goesOn).seconds; time += STEP) {
        const { ankle } = kickedFoot(foot, hip, { ...swing, time }, 0)
        // As far below the hip as in the film, but for a bank that is higher itself.
        expect(ankle.y, `goes on with ${goesOn}, after ${time.toFixed(2)} s`).toBeLessThan(Math.max(hipUp - 0.3, up + BODY.ankle + 0.12))
      }
    }
  })

  it('that is given up for something else brings the foot back without a jerk', () => {
    const leg = new KickOfLeg()
    leg.start()
    const figure = new Figure()
    figure.update(standing, STEP)
    let [before, speed, worst] = [NOWHERE, NOWHERE, 0]
    for (let time = 0; time < 0.8; time += STEP) {
      if (time > 0.4) leg.giveUp()
      const now = leg.at()
      const pose = figure.update({ ...standing, kick: now && { ...STONE, ...now } }, STEP)
      const next = scale(sub(place(pose, 'right:foot'), before), 1 / STEP)
      if (time > 0.4) worst = Math.max(worst, length(sub(next, speed)))
      ;[before, speed] = [place(pose, 'right:foot'), next]
      leg.step(STEP, kickTimes(STONE.goesOn).seconds)
    }
    expect(leg.at()).toBeNull()
    expect(worst).toBeLessThan(2)
  })

  it('of a walker, whose leg is nearly straight behind the body, does not flutter when the hips go up and down a little', () => {
    const LITTLE = 0.01
    const ankleAt = (y: number, time: number): Vec3 => {
      const ankle = vec3(0.095, y, 0.33)
      return kickedFoot({ at: sub(ankle, vec3(0, BODY.ankle, 0)), yaw: 0, tilt: 0, slope: 0, lifted: 0, ankle }, vec3(0.095, 0.93, 0), { ...STONE, walking: true, time }, 0).ankle
    }
    for (let time = 0; time < KICK.lands; time += STEP) expect(distance(ankleAt(0.18, time), ankleAt(0.17, time)), `after ${time.toFixed(2)} s`).toBeLessThan(1.5 * LITTLE)
  })
})
