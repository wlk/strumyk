import { beforeAll, describe, expect, it } from 'vitest'
import { add, clamp, length, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { pressingDuring, startClimb } from '../src/player/ontoTrunk'
import { SIDES, TOES, type Side } from '../src/player/skeleton'
import { palmPoints } from '../src/player/touch'
import { AWAY, climbScene, type Climbed, type ClimbScene } from './climbScene'
import { beyondHuman } from './handScene'
import { EAST, solePoints, START } from './walkScene'

beforeAll(loadRapier)

/** Heights that are climbed by walking on, and those that take the jump key. */
const LOW = [0.3, 0.45, 0.6] as const
const HIGH = [0.75, 0.95, 1.15, 1.3] as const
const ALL = [...LOW, ...HIGH]

/** Up to the trunk and onto it. `late`: with another foot ahead. */
const climb = (scene: ClimbScene, seen: (moment: Climbed) => void, late = 0, run = false): void => {
  scene.go(late, { forward: -1, slow: true })
  scene.go(1, { forward: 1, run }, (moment) => { if (moment.share !== null) seen(moment) })
  if (!scene.player.isClimbing && scene.player.feet.y < 0.1) scene.go(STEP, { forward: 1, jump: true }, seen)
  while (scene.player.isClimbing) scene.go(STEP, {}, seen)
}
const point = ({ pose }: Climbed, bone: 'foot' | 'toes' | 'shin' | 'thigh', side: Side, at = vec3(0, 0, 0)): Vec3 => {
  const { position, rotation } = pose.get(`${side}:${bone}`)!
  return add(position, rotate(rotation, at))
}
/** From the joint of the toes down to what the foot stands on: ground or bark. */
const below = ({ toBark }: ClimbScene, moment: Climbed, side: Side): number => {
  const joint = point(moment, 'toes', side)
  return Math.min(joint.y, toBark(joint)) - TOES.up
}
const palmTo = ({ toBark }: ClimbScene, { pose }: Climbed, side: Side): number => Math.max(...palmPoints(side, pose.get(`${side}:hand`)!).map(toBark))

describe('onto a trunk', () => {
  it.each(ALL)('%s m high: a foot or a hand always carries the body', (top) => {
    const scene = climbScene({ top })
    let floating = 0
    climb(scene, (moment) => {
      const carried = SIDES.some((side) => below(scene, moment, side) < 0.02 || palmTo(scene, moment, side) < 0.02)
      floating = carried ? 0 : floating + STEP
      // A short moment without support is fine while the push of the legs still carries the body up.
      expect(floating, `at ${moment.share?.toFixed(2)}`).toBeLessThan(0.09)
    })
    expect(scene.player.feet.y).toBeCloseTo(top, 1)
  })

  it.each(ALL)('%s m high: both feet stand on it in the end', (top) => {
    const scene = climbScene({ top })
    climb(scene, () => {})
    const moment = scene.go(0.3)
    for (const side of SIDES) {
      expect(Math.abs(scene.toBark(point(moment, 'toes', side)) - TOES.up), side).toBeLessThan(0.025)
      expect(point(moment, 'foot', side).y).toBeGreaterThan(top)
    }
  })

  it.each(ALL)('%s m high: neither boots nor knees go through the wood, whatever foot is ahead', (top) => {
    for (const radius of [0.1, 0.18, 0.28]) for (const late of [0, 0.15, 0.3, 0.45, 0.6, 0.75]) {
      if (top < radius * 1.5) continue
      const scene = climbScene({ top, radius })
      climb(scene, (moment) => {
        for (const side of SIDES) {
          const where = `${side} at ${moment.share?.toFixed(2)}, ${radius} m thick, after ${late} s`
          expect(scene.toBark(point(moment, 'foot', side)), `ankle, ${where}`).toBeGreaterThan(0.025)
          for (const [i, sole] of solePoints(moment, side).entries()) expect(scene.toBark(sole), `${['heel', 'ball', 'tip'][i]}, ${where}`).toBeGreaterThan(-0.025)
          // Whoever pushes off close to a trunk leans on it with the knee.
          expect(scene.toBark(point(moment, 'shin', side)), `knee, ${where}`).toBeGreaterThan(-0.015)
        }
      }, late)
    }
  })

  it.each(ALL)('%s m high: a foot that carries stays where it is, and leaves without a jerk', (top) => {
    for (const radius of [0.1, 0.18, 0.28]) for (const late of [0, 0.15, 0.25, 0.4, 0.5, 0.65, 0.8]) {
      if (top < radius * 1.5) continue
      const scene = climbScene({ top, radius })
      let before: Climbed | null = null
      climb(scene, (moment) => {
        for (const side of SIDES) {
          if (!before || below(scene, before, side) > 0.008) continue
          const speed = length(sub(point(moment, 'toes', side), point(before, 'toes', side))) / STEP
          expect(speed, `${side} at ${moment.share?.toFixed(2)}, ${radius} m thick, after ${late} s`).toBeLessThan(below(scene, moment, side) > 0.008 ? 4 : 0.8)
        }
        before = moment
      }, late)
    }
  })

  it.each(ALL)('%s m high: a foot from behind swings forward below the hip, and then goes up in front of it', (top) => {
    let passed = 0
    for (const radius of [0.12, 0.2, 0.28]) for (const run of [false, true]) for (const late of [0, 0.12, 0.24, 0.36, 0.48, 0.6]) {
      if (top < radius * 1.5) continue
      const scene = climbScene({ top, radius })
      let before: Climbed | null = null
      const behindHip = (moment: Climbed, side: Side): number => point(moment, 'thigh', side).x - point(moment, 'foot', side).x
      climb(scene, (moment) => {
        for (const side of SIDES) {
          if (!before || behindHip(before, side) <= 0 || behindHip(moment, side) > 0) continue
          passed++
          expect(point(moment, 'thigh', side).y - point(moment, 'foot', side).y, `${side} at ${moment.share?.toFixed(2)}, ${radius} m thick, ${run ? 'running' : 'walking'}, after ${late} s`).toBeGreaterThan(0.25)
        }
        before = moment
      }, late, run)
    }
    expect(passed).toBeGreaterThan(10)
  })

  it.each(HIGH)('%s m high: both hands press on the bark, the way hands can', (top) => {
    const scene = climbScene({ top })
    const pressing = { left: 0, right: 0 }
    climb(scene, (moment) => {
      for (const side of SIDES) {
        if (palmTo(scene, moment, side) > 0.012) continue
        pressing[side] += STEP
        const { beyond, what } = beyondHuman(moment.pose, side)
        expect(beyond, `${side} at ${moment.share?.toFixed(2)}: ${what}`).toBeLessThan(3)
      }
    })
    expect(pressing.left).toBeGreaterThan(0.15)
    expect(pressing.right).toBeGreaterThan(0.15)
  })

  it('the hands stay on it until they have pushed the body up, and do not come back', () => {
    for (let top = 0.7; top < 1.35; top += 0.01) {
      const axis = { a: vec3(1, top - 0.18, -3), b: vec3(1, top - 0.18, 3), radius: 0.18 }
      const begun = startClimb({ from: vec3(0, 0, 0), to: vec3(1, top, 0), yaw: -Math.PI / 2, wood: axis })
      const presses = Array.from({ length: 200 }, (_, n) => pressingDuring({ ...begun, time: (n / 200) * begun.seconds }) !== null)
      const letsGo = presses.indexOf(false)
      expect(letsGo / 200, `${top.toFixed(2)} m`).toBeGreaterThan(0.35)
      expect(presses.lastIndexOf(true), `${top.toFixed(2)} m`).toBeLessThan(letsGo)
    }
  })

  it.each([0.3, 0.45])('%s m high: no hands are needed', (top) => {
    const scene = climbScene({ top })
    climb(scene, (moment) => { for (const side of SIDES) expect(palmTo(scene, moment, side)).toBeGreaterThan(0.1) })
  })

  it.each(ALL)('%s m high: nothing jumps', (top) => {
    const scene = climbScene({ top })
    let before: Climbed | null = null
    const watch = (moment: Climbed): void => {
      const speedOf = (bone: 'pelvis' | 'chest' | `${Side}:${'foot' | 'hand'}`): number => (before ? length(sub(moment.pose.get(bone)!.position, before.pose.get(bone)!.position)) / STEP : 0)
      const where = `at ${moment.share?.toFixed(2)}`
      expect(before ? length(sub(moment.eye, before.eye)) / STEP : 0, `eyes ${where}`).toBeLessThan(3.2)
      expect(speedOf('pelvis'), `hips ${where}`).toBeLessThan(3.4)
      expect(speedOf('chest'), `chest ${where}`).toBeLessThan(3.4)
      for (const side of SIDES) {
        expect(speedOf(`${side}:foot`), `${side} foot ${where}`).toBeLessThan(6.5)
        expect(speedOf(`${side}:hand`), `${side} hand ${where}`).toBeLessThan(6)
      }
      before = moment
    }
    climb(scene, watch)
    scene.go(0.5, {}, watch)
  })

  /** The fastest foot of a climb, m/s. */
  const hurry = (scene: ClimbScene, go: (seen: (moment: Climbed) => void) => void): number => {
    let [before, fastest] = [null as Climbed | null, -1]
    go((moment) => {
      if (moment.share !== null && before) for (const side of SIDES) fastest = Math.max(fastest, length(sub(point(moment, 'foot', side), point(before, 'foot', side))) / STEP)
      before = moment
    })
    expect(scene.player.feet.y).toBeGreaterThan(0.05)
    return fastest
  }

  it.each([0.1, 0.14, 0.19])('%s m high, after it was in the way for a moment: no foot has to hurry', (top) => {
    const scene = climbScene({ top, radius: top * 0.53 })
    let climbed = false
    expect(hurry(scene, (seen) => {
      for (let time = 0; time < 4 && !(climbed && !scene.player.isClimbing); time += STEP) { seen(scene.go(STEP, { forward: 1, slow: true })); climbed ||= scene.player.isClimbing }
    })).toBeLessThan(6)
    expect(climbed).toBe(true)
  })

  it.each([0.5, 0.8, 1.1, 1.3])('%s m high: a foot that is under it already comes out in front of it, and then goes over it', (top) => {
    for (const radius of [0.08, 0.16, 0.25]) for (const late of [0, 0.15, 0.3, 0.45, 0.6, 0.75]) {
      const scene = climbScene({ top, radius })
      let deepest = 0
      const fastest = hurry(scene, (seen) => climb(scene, (moment) => {
        for (const side of SIDES) deepest = Math.max(deepest, ...solePoints(moment, side).map(scene.depthOf))
        seen(moment)
      }, late))
      expect(fastest, `${radius} m thick, after ${late} s`).toBeLessThan(7)
      expect(deepest, `${radius} m thick, after ${late} s`).toBeLessThan(0.02)
    }
  })

  it.each([0.45, 0.6])('%s m high and thick: the foot that was left far behind does not have to hurry after the other one', (top) => {
    for (const radius of [0.2, 0.28]) for (const run of [false, true]) for (const late of [0, 0.12, 0.24, 0.36, 0.48, 0.6]) {
      const scene = climbScene({ top, radius })
      expect(hurry(scene, (seen) => climb(scene, seen, late, run)), `${radius} m thick, ${run ? 'running' : 'walking'}, after ${late} s`).toBeLessThan(7.2)
    }
  })

  it.each(ALL)('%s m high, while the view turns around quickly: no foot has to hurry', (top) => {
    for (const [radius, askew] of [[0.18, 0], [0.25, 0.6], [0.1, -0.6]] as const) for (const turn of [-2.5, 2.5]) for (const share of [0, 0.3, 0.5]) for (const late of [0, 0.3]) {
      if (top < radius * 1.5) continue
      const scene = climbScene({ top, radius, askew })
      const fastest = hurry(scene, (seen) => climb(scene, (moment) => {
        seen(moment)
        if (moment.share! >= share) scene.look.yaw += clamp(EAST + turn - scene.look.yaw, -0.2, 0.2)
      }, late))
      expect(fastest, `${radius} m thick, askew by ${askew}, turned by ${turn} from ${share} on, after ${late} s`).toBeLessThan(8.5)
    }
  })
})

describe('the head', () => {
  it('goes ahead and down over a high trunk, and ends above it', () => {
    const scene = climbScene({ top: 0.95 })
    const upright = scene.player.eye().y - scene.player.feet.y
    const most = { down: 0, ahead: 0 }
    climb(scene, ({ eye }) => {
      const { feet } = scene.player
      most.down = Math.max(most.down, upright - (eye.y - feet.y))
      most.ahead = Math.max(most.ahead, eye.x - feet.x)
    })
    expect(most.down).toBeGreaterThan(0.2)
    expect(most.ahead).toBeGreaterThan(0.2)
    expect(scene.player.eye().y).toBeCloseTo(0.95 + 1.64, 1)
  })

  it.each(ALL)('never touches the bark of a trunk %s m high', (top) => {
    const scene = climbScene({ top })
    climb(scene, ({ eye }) => expect(scene.toBark(eye)).toBeGreaterThan(0.2))
  })
})

describe('with something in the hands', () => {
  it('the free hand is put on the trunk, and the other one keeps its stone', () => {
    const scene = climbScene({ top: 0.95 })
    const { x, z } = scene.player.feet
    scene.world.addItem({ id: 1, kind: 'rock', variant: 0, scale: 0.5 }, vec3(x + 0.5, 0.1, z), { x: 0, y: 0, z: 0, w: 1 })
    scene.go(1.2)
    scene.hands.take(1)
    scene.go(1.8)
    expect(scene.hands.isReady).toBe(true)
    const near = { left: Infinity, right: Infinity }
    climb(scene, (moment) => { for (const side of SIDES) near[side] = Math.min(near[side], palmTo(scene, moment, side)) })
    expect(near.left).toBeLessThan(0.012)
    expect(near.right).toBeGreaterThan(0.1)
    expect(scene.hands.item?.id).toBe(1)
  })
})

describe('on a trunk', () => {
  it('the body of somebody who stands beside the middle of it does not sink into the wood', () => {
    for (const radius of [0.12, 0.18, 0.3]) for (const back of [0.05, 0.1, 0.15, 0.2, 0.25]) {
      const top = 0.55
      const scene = climbScene({ top, radius })
      climb(scene, () => {})
      const middle = START.x + AWAY
      for (let n = 0; n < 60 && middle - scene.player.feet.x < Math.min(back, radius * 0.75); n++) scene.go(STEP, { forward: -1, slow: true })
      scene.go(1)
      const { x, y } = scene.player.feetAt(1)
      const off = middle - x
      if (!scene.player.standsOnWood) continue
      const bark = top - radius + Math.sqrt(radius ** 2 - off ** 2)
      expect(bark - y, `${off.toFixed(2)} m beside the middle, ${radius} m thick`).toBeLessThan(0.02)
      expect(y - bark, `${off.toFixed(2)} m beside the middle, ${radius} m thick`).toBeLessThan(0.04)
    }
  })
})
