import { describe, expect, it } from 'vitest'
import { dot, normalize, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { Figure, type Posture } from '../src/player/figure'
import { HALF_CLOSED } from '../src/player/handPose'
import { eyesOnTheMove } from '../src/player/player'
import { signOf, SIDES, type Bone, type FigurePose, type Side } from '../src/player/skeleton'
import { stepLength, swayOf, swingingAt } from '../src/player/sway'
import { HANDS_FREE } from './handScene'

const DEGREES = 180 / Math.PI
const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, 1.64, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true,
  stride: { count: 0, progress: 0, length: 0.75 }, footing: () => 0, ...HANDS_FREE,
}
const settle = (posture: Posture, figure = new Figure(1, 'hanging'), seconds = 1.5): FigurePose => {
  let pose = figure.update(posture, STEP)
  for (let t = 0; t < seconds; t += STEP) pose = figure.update(posture, STEP)
  return pose
}
/** Pictures of somebody who has been on the move for a while. */
const walk = (speed: number, figure = new Figure(1, 'hanging')): readonly FigurePose[] => {
  const step = stepLength(speed)
  const pictures: FigurePose[] = []
  for (let t = 0; t < 4; t += STEP) {
    const walked = step / 2 + speed * t
    const stride = { count: Math.floor(walked / step), progress: (walked / step) % 1, length: step }
    const sway = swayOf(stride, swingingAt(speed))
    const at = vec3(0, 0, -speed * t)
    pictures.push(figure.update({ ...standing, feet: at, level: vec3(sway.aside, eyesOnTheMove(speed) + sway.up, at.z), motion: vec3(0, 0, -speed), stride }, STEP))
  }
  return pictures.slice(pictures.length / 2)
}
const place = (pose: FigurePose, bone: Bone): Vec3 => pose.get(bone)!.position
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
const range = (values: readonly number[]): number => Math.max(...values) - Math.min(...values)
const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length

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

  it('still point where something is thrown, and still reach for things', () => {
    const [free, aiming] = [settle(standing), settle({ ...standing, drawn: 1 })]
    expect(handOf(aiming, 'left').z).toBeLessThan(handOf(free, 'left').z - 0.3)
    expect(place(aiming, 'left:hand').y).toBeGreaterThan(1.2)
    const goal = vec3(0.1, 1.2, -0.4)
    const holding = settle({ ...standing, grips: { left: null, right: { position: goal, rotation: { x: 0, y: 0, z: 0, w: 1 }, fingers: HALF_CLOSED } } })
    expect(Math.hypot(...Object.values(sub(place(holding, 'right:hand'), goal)))).toBeLessThan(0.01)
  })
})
