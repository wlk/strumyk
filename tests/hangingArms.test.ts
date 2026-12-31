import { beforeAll, describe, expect, it } from 'vitest'
import { add, distance, dot, lerp3, mean, normalize, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { Figure, type Posture } from '../src/player/figure'
import type { Touched } from '../src/player/footing'
import type { Footing } from '../src/player/foothold'
import { HALF_CLOSED } from '../src/player/handPose'
import { eyesOnTheMove } from '../src/player/player'
import { fingerBone, FINGERS, PHALANGES, signOf, SIDES, type FigurePose, type Side } from '../src/player/skeleton'
import { stepLength, swayOf, swingingAt } from '../src/player/sway'
import { insideEachOther } from './anatomy'
import { place } from './bones'
import { HANDS_FREE } from './handScene'
import { range } from './measures'
import { START, walkScene } from './walkScene'

const DEGREES = 180 / Math.PI
/** Half the thickness of a finger in a glove, metres. */
const FINGER = 0.013
beforeAll(loadRapier)

const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, 1.64, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true,
  stride: { count: 0, progress: 0, length: 0.75 }, footing: () => 0, ...HANDS_FREE,
}
/** A slope that goes up by `rise` metres for each one toward −z, as feet and as hands find it. */
const slopeOf = (rise: number): { readonly footing: Footing; readonly touched: Touched } => {
  const above = ({ y, z }: Vec3): number => y + z * rise
  return {
    footing: (_, z) => -z * rise,
    touched: (from, to) => (above(to) < 0 ? { point: lerp3(from, to, above(from) / (above(from) - above(to))), normal: normalize(vec3(0, 1, rise)) } : null),
  }
}
const settle = (posture: Posture, figure = new Figure(1, 'hanging'), seconds = 1.5): FigurePose => {
  let pose = figure.update(posture, STEP)
  for (let t = 0; t < seconds; t += STEP) pose = figure.update(posture, STEP)
  return pose
}
/** Pictures of somebody who has been on the move for a while. `who` crouches does not bob. */
const walk = (speed: number, figure = new Figure(1, 'hanging'), who: Posture = standing): readonly FigurePose[] => {
  const step = stepLength(speed)
  const pictures: FigurePose[] = []
  for (let t = 0; t < 4; t += STEP) {
    const walked = step / 2 + speed * t
    const stride = { count: Math.floor(walked / step), progress: (walked / step) % 1, length: step }
    const sway = swayOf(stride, swingingAt(speed))
    const at = vec3(0, who.footing(0, -speed * t)!, -speed * t)
    const eyes = who.crouch ? who.level.y : eyesOnTheMove(speed) + sway.up
    pictures.push(figure.update({ ...who, feet: at, level: vec3(sway.aside, at.y + eyes, at.z), motion: vec3(0, 0, -speed), stride }, STEP))
  }
  return pictures.slice(pictures.length / 2)
}
/** Room between both hands, metres: from any joint of one to any joint of the other, without the thickness of two fingers. */
const betweenHands = (pose: FigurePose): number => {
  const jointsOf = (side: Side): readonly Vec3[] => [place(pose, `${side}:hand`), ...Array.from({ length: FINGERS * PHALANGES }, (_, i) => place(pose, fingerBone(side, Math.floor(i / PHALANGES), i % PHALANGES)))]
  const right = jointsOf('right')
  return Math.min(...jointsOf('left').flatMap((one) => right.map((other) => distance(one, other)))) - 2 * FINGER
}
/** Seen from the shoulder. */
const handOf = (pose: FigurePose, side: Side): Vec3 => sub(place(pose, `${side}:hand`), place(pose, `${side}:upperArm`))
/** Degrees that an elbow is bent. */
const elbowOf = (pose: FigurePose, side: Side): number => {
  const [shoulder, elbow, hand] = (['upperArm', 'foreArm', 'hand'] as const).map((bone) => place(pose, `${side}:${bone}`)) as [Vec3, Vec3, Vec3]
  return Math.acos(dot(normalize(sub(elbow, shoulder)), normalize(sub(hand, elbow)))) * DEGREES
}
/** Degrees that an upper arm is ahead of hanging straight down. */
const raisedOf = (pose: FigurePose, side: Side): number => {
  const way = sub(place(pose, `${side}:foreArm`), place(pose, `${side}:upperArm`))
  return Math.atan2(-way.z, -way.y) * DEGREES
}

describe('the arms of somebody who is seen by others', () => {
  it('hang beside the body, a little bent, with the palms toward it, wherever their owner looks', () => {
    for (const pitch of [0.4, 0, -1.2]) {
      const pose = settle({ ...standing, pitch })
      for (const side of SIDES) {
        const hand = place(pose, `${side}:hand`)
        expect(hand.x * signOf(side)).toBeGreaterThan(0.2)
        expect(hand.x * signOf(side)).toBeLessThan(0.34)
        expect(hand.y).toBeGreaterThan(0.75)
        expect(hand.y).toBeLessThan(0.98)
        expect(Math.abs(hand.z)).toBeLessThan(0.2)
        expect(elbowOf(pose, side)).toBeGreaterThan(8)
        expect(elbowOf(pose, side)).toBeLessThan(35)
        const palm = rotate(pose.get(`${side}:hand`)!.rotation, vec3(-signOf(side), 0, 0))
        expect(palm.x * signOf(side)).toBeLessThan(-0.7)
      }
    }
  })

  it('swing against the legs of a walker, as far as people swing them, and the elbow bends in front', () => {
    const pictures = walk(2.1)
    for (const side of SIDES) {
      const [raised, elbow] = [pictures.map((pose) => raisedOf(pose, side)), pictures.map((pose) => elbowOf(pose, side))]
      expect(range(raised)).toBeGreaterThan(25)
      expect(range(raised)).toBeLessThan(65)
      expect(Math.min(...raised)).toBeLessThan(-8)
      const foot = pictures.map((pose) => place(pose, `${side}:foot`).z - place(pose, 'pelvis').z)
      const against = pictures.map((pose, i) => handOf(pose, side).z * foot[i]!)
      expect(mean(against)).toBeLessThan(0)
      const [ahead, behind] = [raised.indexOf(Math.max(...raised)), raised.indexOf(Math.min(...raised))]
      expect(elbow[ahead]!).toBeGreaterThan(elbow[behind]! + 5)
    }
  })

  it('are bent to a right angle by runners', () => {
    const pictures = walk(4.3)
    for (const side of SIDES) {
      const elbow = mean(pictures.map((pose) => elbowOf(pose, side)))
      expect(elbow).toBeGreaterThan(65)
      expect(elbow).toBeLessThan(115)
      expect(range(pictures.map((pose) => raisedOf(pose, side)))).toBeGreaterThan(40)
    }
  })

  it('do not go through hips and thighs', () => {
    for (const speed of [1.05, 2.1, 4.3]) for (const pose of walk(speed)) for (const side of SIDES) {
      const off = sub(place(pose, `${side}:hand`), place(pose, 'pelvis'))
      // The jacket is 40 cm wide there and 26 cm deep. In front of the body the hands may meet, but not cross.
      if (off.y < 0.1) expect(Math.hypot(off.x / 0.235, off.z / 0.165), `${speed} m/s, ${side}, ${JSON.stringify(off)}`).toBeGreaterThan(1)
      expect(off.x * signOf(side)).toBeGreaterThan(0)
    }
  })

  it('stay above the ground and the knees of somebody who crouches', () => {
    for (const eyes of [1.2, 1, 0.86]) {
      const pose = settle({ ...standing, level: vec3(0, eyes, 0), crouch: (1.64 - eyes) / 0.78 })
      for (const side of SIDES) for (const finger of [1, 2, 3]) expect(place(pose, `${side}:finger${finger}2`).y, `eyes at ${eyes}`).toBeGreaterThan(0.1)
    }
  })

  it('rest between the knees of somebody who crouches, and do not go through them', () => {
    // On the way down as well.
    for (const manner of ['hanging', 'carried'] as const) for (const eyes of [1.4, 1.3, 1.2, 1.1, 1, 0.93, 0.86]) for (const speed of [0, 1.05]) for (const pitch of [0.2, -0.4, -1]) {
      const crouching = { ...standing, pitch, level: vec3(0, eyes, 0), crouch: (1.64 - eyes) / 0.78 }
      for (const pose of walk(speed, new Figure(1, manner), crouching)) {
        const inside = insideEachOther(pose).filter(({ pair }) => /arm|hand/.test(pair) && /thigh|shin/.test(pair))
        for (const { pair, depth } of inside) expect(depth, `${manner}, ${speed} m/s, eyes at ${eyes}, pitch ${pitch}: ${pair}`).toBeLessThan(0.03)
      }
    }
  })

  it('come up with a slope that somebody creeps up, and are never in the ground', () => {
    for (const manner of ['hanging', 'carried'] as const) for (const rise of [0.3, 0.6, 0.9]) for (const speed of [0, 1.05]) {
      const pictures = walk(speed, new Figure(1, manner), { ...standing, level: vec3(0, 0.86, 0), crouch: 1, ...slopeOf(rise) })
      for (const pose of pictures) for (const side of SIDES) for (const finger of [1, 2, 3, 4]) {
        const { y, z } = place(pose, fingerBone(side, finger, 2))
        expect(y + z * rise, `${manner}, ${speed} m/s, up a slope of ${rise}`).toBeGreaterThan(-0.01)
      }
    }
  })

  it.each([
    ['a tree', vec3(0, -1, 0), vec3(0, 3, 0), 0.2], ['a stump', vec3(0, -1, 0), vec3(0, 0.75, 0), 0.25], ['wood that lies across at the height of the chest', vec3(0, 1, -2), vec3(0, 1, 2), 0.2],
  ] as const)('stay outside of %s that their owner walks up to', (_, a, b, radius) => {
    for (const manner of ['hanging', 'carried'] as const) for (const intent of [{ forward: 1 }, { forward: 1, crouch: true }]) for (const beside of [0, 0.15, 0.3]) {
      const off = vec3(START.x + 1.5, 0, START.z + beside)
      const scene = walkScene({ manner, build: (world) => world.addCapsule(add(off, a), add(off, b), radius, { type: 'tree', id: 1 }) })
      scene.look.pitch = -0.2
      const depths: number[] = []
      scene.go(intent.crouch ? 4 : 2.5, intent, ({ pose }) => {
        depths.push(Math.max(...SIDES.flatMap((side) => Array.from({ length: FINGERS }, (_, finger) => scene.depthOf(place(pose, fingerBone(side, finger, 2)))))))
      })
      const said = `${manner}, ${intent.crouch ? 'crouching' : 'upright'}, ${beside} m beside the way`
      expect(Math.max(...depths), said).toBeLessThan(0.06)
      // A hand needs a moment to go aside.
      expect(depths.filter((depth) => depth > 0.02).length, said).toBeLessThan(8)
    }
  })

  it('do not care about a thin stem that their owner walks through', () => {
    for (const manner of ['hanging', 'carried'] as const) for (const height of [0.9, 1.15, 1.3]) {
      const handsOf = (radius: number): readonly Vec3[] => {
        const places: Vec3[] = []
        const at = vec3(START.x + 1.2, height, START.z)
        walkScene({ manner, build: (world) => world.addCapsule(add(at, vec3(0, 0, -2)), add(at, vec3(0, 0, 2)), radius, { type: 'wood' }) })
          .go(2, { forward: 1 }, ({ pose }) => places.push(...SIDES.map((side) => handOf(pose, side))))
        return places
      }
      const [bare, through] = [handsOf(1e-4), handsOf(0.01)]
      through.forEach((hand, i) => expect(distance(hand, bare[i]!), `${manner}, a stem at ${height} m, picture ${Math.floor(i / 2)}`).toBeLessThan(0.02))
    }
  })

  it('keep both hands apart while somebody crouches or creeps: they may meet, but not go into each other', () => {
    for (const manner of ['hanging', 'carried'] as const) for (const speed of [0, 0.6, 1.05]) for (const pitch of [0.2, -0.6, -1.2]) {
      const crouching = { ...standing, pitch, level: vec3(0, 0.86, 0), crouch: 1 }
      for (const pose of walk(speed, new Figure(1, manner), crouching)) expect(betweenHands(pose), `${manner}, ${speed} m/s, pitch ${pitch}`).toBeGreaterThan(0.02)
    }
  })

  it('still point where something is thrown, and still reach for things', () => {
    const [free, aiming] = [settle(standing), settle({ ...standing, drawn: 1 })]
    expect(handOf(aiming, 'left').z).toBeLessThan(handOf(free, 'left').z - 0.3)
    expect(place(aiming, 'left:hand').y).toBeGreaterThan(1.2)
    const goal = vec3(0.1, 1.2, -0.4)
    const holding = settle({ ...standing, grips: { left: null, right: { position: goal, rotation: { x: 0, y: 0, z: 0, w: 1 }, fingers: HALF_CLOSED } } })
    expect(Math.hypot(...Object.values(sub(place(holding, 'right:hand'), goal)))).toBeLessThan(0.01)
  })
})
