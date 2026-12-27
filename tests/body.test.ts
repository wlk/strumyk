import { beforeAll, describe, expect, it } from 'vitest'
import {
  add, cross, dot, length, normalize, quatBetween, quatFromAxes, quatFromAxis, quatInverse, quatMix, quatMultiply, rotate, scale, sub, vec3, type Vec3,
} from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { Figure, type Posture } from '../src/player/figure'
import { Gait, type Stride, type Walk } from '../src/player/gait'
import { TWO_HANDED, type Grips } from '../src/player/grips'
import { handlingOf } from '../src/player/handling'
import { HALF_CLOSED } from '../src/player/handPose'
import { Hands } from '../src/player/hands'
import { eyesAt } from '../src/player/head'
import { KICK } from '../src/player/kick'
import { gripsOnTree } from '../src/player/shaking'
import { bend, BODY, BONES, FOREARM, SHIN, SIDES, THIGH, UPPER_ARM, type Bone, type FigurePose } from '../src/player/skeleton'
import { HANDS_FREE } from './handScene'

beforeAll(loadRapier)

const near = (a: Vec3, b: Vec3, digits = 5) => { for (const axis of ['x', 'y', 'z'] as const) expect(a[axis]).toBeCloseTo(b[axis], digits) }
const distance = (a: Vec3, b: Vec3) => length(sub(a, b))

describe('rotations', () => {
  const directions = [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1), normalize(vec3(-1, 2, 0.5)), normalize(vec3(0.2, -1, -3))]

  it('turns one direction into another, also into the opposite one', () => {
    for (const a of directions) for (const b of [...directions, scale(a, -1)]) near(rotate(quatBetween(a, b), a), b)
  })

  it('turns the world axes into three given ones', () => {
    for (const x of directions) for (const helper of directions) {
      if (Math.abs(dot(x, helper)) > 0.99) continue
      const y = normalize(cross(helper, x))
      const z = cross(x, y)
      const turn = quatFromAxes(x, y, z)
      near(rotate(turn, vec3(1, 0, 0)), x)
      near(rotate(turn, vec3(0, 1, 0)), y)
      near(rotate(turn, vec3(0, 0, 1)), z)
    }
  })

  it('mixes the short way round and undoes a turn', () => {
    const [a, b] = [quatFromAxis(vec3(0, 1, 0), 0.2), quatFromAxis(vec3(0, 1, 0), 1.2)]
    const far = { x: -b.x, y: -b.y, z: -b.z, w: -b.w }
    near(rotate(quatMix(a, far, 0.5), vec3(1, 0, 0)), rotate(quatFromAxis(vec3(0, 1, 0), 0.7), vec3(1, 0, 0)))
    near(rotate(quatMultiply(quatInverse(b), b), vec3(1, 2, 3)), vec3(1, 2, 3))
  })
})

describe('head', () => {
  const level = vec3(4, 1.64, -2)

  it('has the eyes ahead of the spine, at the same height while looking ahead', () => {
    const eyes = eyesAt(level, 0, 0)
    expect(eyes.y).toBeCloseTo(level.y, 6)
    expect(eyes.z).toBeLessThan(level.z - 0.05)
    expect(eyes.x).toBeCloseTo(level.x, 6)
  })

  it('lowers the eyes when it nods, and never leaves the room that the player takes up', () => {
    expect(eyesAt(level, 1, -1.45).y).toBeLessThan(level.y - 0.1)
    for (let pitch = -1.45; pitch <= 1.45; pitch += 0.05) {
      const eyes = eyesAt(level, 2, pitch)
      expect(Math.hypot(eyes.x - level.x, eyes.z - level.z)).toBeLessThan(0.19)
    }
  })
})

describe('a bent limb', () => {
  it('keeps the length of its bones and points its joint toward the pole', () => {
    const [from, to] = [vec3(0, 1, 0), vec3(0.1, 0.4, -0.2)]
    const { joint, end } = bend(from, to, THIGH, SHIN, vec3(0, 0, -1))
    near(end, to)
    expect(distance(from, joint)).toBeCloseTo(THIGH, 5)
    expect(distance(joint, end)).toBeCloseTo(SHIN, 5)
    expect(joint.z).toBeLessThan((from.z + to.z) / 2)
  })

  it('stretches toward what is out of reach', () => {
    const { joint, end } = bend(vec3(0, 0, 0), vec3(0, -9, 0), 0.4, 0.4, vec3(0, 0, -1))
    expect(end.y).toBeCloseTo(-0.8, 2)
    expect(Math.abs(joint.z)).toBeLessThan(0.05)
  })
})

const NEXT: Stride = { count: 0, progress: 0, length: 0.78 }
/** Walks on level ground the way the simulation does it: one step for every length of way, and half of one to begin with. */
const walker = (footing: Walk['footing'] = () => 0) => {
  const gait = new Gait()
  let [walked, x, z] = [0.39, 0, 0]
  const go = (seconds: number, motion: Vec3, yaw = 0, grounded = true, seen: () => void = () => {}) => {
    for (let t = 0; t < seconds; t += STEP) {
      x += motion.x * STEP
      z += motion.z * STEP
      walked += Math.hypot(motion.x, motion.z) * STEP
      const stride = { count: Math.floor(walked / 0.78), progress: (walked / 0.78) % 1, length: 0.78 }
      gait.update({ feet: vec3(x, footing(x, z) ?? 0, z), yaw, motion, grounded, stride, footing, lunge: null }, STEP)
      seen()
    }
  }
  return { gait, go, at: () => vec3(x, 0, z) }
}

describe('feet', () => {
  it('stand side by side below the body', () => {
    const { gait, go } = walker()
    go(0.1, vec3(0, 0, 0))
    expect(gait.foot('left').at.x).toBeCloseTo(-0.1, 3)
    expect(gait.foot('right').at.x).toBeCloseTo(0.1, 3)
    expect(gait.foot('left').at.y).toBe(0)
  })

  it('take turns while walking, and the one on the ground never slides', () => {
    const { gait, go, at } = walker()
    go(0.1, vec3(0, 0, 0))
    let before = { left: gait.foot('left').at, right: gait.foot('right').at }
    const lifted = { left: 0, right: 0 }
    go(3, vec3(0, 0, -2.1), 0, true, () => {
      const now = { left: gait.foot('left').at, right: gait.foot('right').at }
      const inTheAir = SIDES.filter((side) => now[side].y > 0.004)
      expect(inTheAir.length).toBeLessThan(2)
      for (const side of inTheAir) lifted[side]++
      for (const side of SIDES) if (now[side].y === 0 && before[side].y === 0) expect(distance(now[side], before[side])).toBeLessThan(0.03)
      for (const side of SIDES) expect(Math.abs(now[side].z - at().z)).toBeLessThan(0.65)
      before = now
    })
    expect(lifted.left).toBeGreaterThan(20)
    expect(lifted.right).toBeGreaterThan(20)
  })

  it('come together again when the player stops', () => {
    const { gait, go, at } = walker()
    go(1.13, vec3(1.6, 0, 1.2))
    go(1.2, vec3(0, 0, 0))
    for (const side of SIDES) expect(Math.hypot(gait.foot(side).at.x - at().x, gait.foot(side).at.z - at().z)).toBeLessThan(0.22)
    expect(gait.foot('left').at.y).toBe(0)
  })

  it('come down again when a trunk stops the player in the middle of a step', () => {
    const { gait, go } = walker()
    go(1.13, vec3(0, 0, -2.1))
    expect(Math.max(gait.foot('left').at.y, gait.foot('right').at.y)).toBeGreaterThan(0.01)
    const { x, z } = gait.foot('left').at
    const stuck: Walk = {
      feet: vec3(0, 0, -2.37), yaw: 0, motion: vec3(0, 0, 0), grounded: true, footing: () => 0, stride: { count: 3, progress: 0.54, length: 0.78 }, lunge: null,
    }
    expect(Math.hypot(x, z + 2.37)).toBeLessThan(1)
    for (let t = 0; t < 1.5; t += STEP) gait.update(stuck, STEP)
    for (const side of SIDES) {
      expect(gait.foot(side).at.y).toBe(0)
      expect(distance(gait.foot(side).at, stuck.feet)).toBeLessThan(0.22)
    }
  })

  it('stay while the view turns a little, and follow with small steps when it turns further', () => {
    const { gait, go } = walker()
    go(0.1, vec3(0, 0, 0))
    const before = gait.foot('right').at
    go(1, vec3(0, 0, 0), 0.4)
    expect(gait.foot('right').at).toEqual(before)
    go(2, vec3(0, 0, 0), Math.PI / 2)
    expect(gait.yaw).toBeGreaterThan(1.4)
    // Turned to the left the right foot is ahead, seen from the start.
    expect(gait.foot('right').at.z).toBeLessThan(gait.foot('left').at.z - 0.1)
  })

  it('stand at different heights on uneven ground, and hang in the air', () => {
    const { gait, go } = walker((x) => (x > 0 ? 0.2 : 0))
    go(0.5, vec3(0, 0, 0))
    expect(gait.foot('right').at.y - gait.foot('left').at.y).toBeCloseTo(0.2, 5)
    go(0.5, vec3(0, 0, 0), 0, false)
    expect(gait.foot('left').at.y).toBeGreaterThan(0.03)
    expect(gait.foot('left').tilt).toBeGreaterThan(0.2)
  })

  it('do not stretch across the forest after a jump to another place', () => {
    const gait = new Gait()
    const walk: Walk = { feet: vec3(0, 0, 0), yaw: 0, motion: vec3(0, 0, 0), grounded: true, stride: NEXT, footing: () => null, lunge: null }
    expect(() => gait.foot('left')).toThrow()
    gait.update(walk, STEP)
    gait.update({ ...walk, feet: vec3(50, 3, 0), yaw: 1 }, STEP)
    expect(distance(gait.foot('left').at, vec3(50, 3, 0))).toBeLessThan(0.2)
    expect(gait.yaw).toBe(1)
  })
})

const LEVEL = vec3(0, 1.64, 0)
const standing: Posture = {
  feet: vec3(0, 0, 0), level: LEVEL, yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true, stride: NEXT, footing: () => 0, ...HANDS_FREE,
}
const place = (pose: FigurePose, bone: Bone) => pose.get(bone)!.position
/** Angle below the middle of the picture, radians. */
const belowCentre = (point: Vec3, pitch: number, level = LEVEL) => {
  const way = sub(point, eyesAt(level, 0, pitch))
  return pitch - Math.atan2(way.y, -way.z)
}
/** Half the height of the picture, radians. */
const EDGE = (34 * Math.PI) / 180

describe('the whole figure', () => {
  const settle = (posture: Posture, figure = new Figure(), seconds = 1) => {
    let pose = figure.update(posture, STEP)
    for (let t = 0; t < seconds; t += STEP) pose = figure.update(posture, STEP)
    return pose
  }

  it('places every bone, with limbs of the right length', () => {
    for (const pitch of [0, -1.4, 1.2]) {
      const pose = settle({ ...standing, pitch })
      expect([...pose.keys()].sort()).toEqual([...BONES].sort())
      for (const { position, rotation } of pose.values()) {
        expect(Number.isFinite(position.x + position.y + position.z)).toBe(true)
        expect(Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w)).toBeCloseTo(1, 5)
      }
      for (const side of SIDES) {
        expect(distance(place(pose, `${side}:thigh`), place(pose, `${side}:shin`))).toBeCloseTo(THIGH, 4)
        expect(distance(place(pose, `${side}:upperArm`), place(pose, `${side}:foreArm`))).toBeCloseTo(UPPER_ARM, 4)
        expect(distance(place(pose, `${side}:foreArm`), place(pose, `${side}:hand`))).toBeCloseTo(FOREARM, 2)
      }
    }
  })

  /** How far the hand that is seen best reaches above the lower edge of the picture, radians: below 0 while both are out of it. */
  const shownBy = (pose: FigurePose, pitch: number): number =>
    EDGE - Math.min(...SIDES.flatMap((side) => (['hand', 'finger10', 'finger22'] as const).map((bone) => belowCentre(place(pose, `${side}:${bone}`), pitch))))

  it('leaves the view free while the player stands and looks ahead: the arms hang', () => {
    for (const pitch of [0.4, 0, -0.3]) {
      const figure = new Figure()
      const posture = { ...standing, pitch }
      settle(posture, figure, 1.5)
      for (let t = 0; t < 5; t += STEP) expect(shownBy(figure.update(posture, STEP), pitch), `pitch ${pitch}`).toBeLessThan(0)
    }
  })

  it('shows both hands beside the body to somebody who looks down, and they do not move with the view', () => {
    const ahead = settle(standing)
    for (const pitch of [-0.95, -1.2, -1.4]) {
      const pose = settle({ ...standing, pitch })
      for (const side of SIDES) {
        expect(belowCentre(place(pose, `${side}:finger10`), pitch), `pitch ${pitch}`).toBeLessThan(EDGE)
        expect(distance(place(pose, `${side}:hand`), place(ahead, `${side}:hand`)), `pitch ${pitch}`).toBeLessThan(0.12)
      }
    }
  })

  it('looks alive: the hands differ, the fingers close one after the other, and nothing is quite still', () => {
    const figure = new Figure()
    const pose = settle(standing, figure)
    const [left, right] = SIDES.map((side) => place(pose, `${side}:hand`))
    expect(Math.abs(left!.y - right!.y)).toBeGreaterThan(0.005)
    const { rotation: palm, position: wrist } = pose.get('right:hand')!
    // Angle between the hand and the end of each finger.
    const bent = [1, 2, 3, 4].map((n) => 2 * Math.acos(Math.abs(quatMultiply(quatInverse(palm), pose.get(`right:finger${n}2`)!.rotation).w)))
    expect(bent).toEqual([...bent].sort((a, b) => a - b))
    const moved = Array.from({ length: 240 }, () => distance(place(figure.update(standing, STEP), 'right:hand'), wrist))
    expect(Math.max(...moved)).toBeGreaterThan(0.002)
    expect(Math.max(...moved)).toBeLessThan(0.02)
  })

  it('shows feet and knees while looking down, with nothing of the chest in between', () => {
    const pitch = -1.4
    const pose = settle({ ...standing, pitch })
    for (const bone of ['left:foot', 'right:foot', 'left:shin', 'right:shin'] as const) expect(Math.abs(belowCentre(place(pose, bone), pitch))).toBeLessThan(EDGE)
    // Seen from the eyes the front of the chest is further back than the feet.
    const eyes = eyesAt(LEVEL, 0, pitch)
    const chest = add(place(pose, 'chest'), rotate(pose.get('chest')!.rotation, vec3(0, 0.1, -0.11)))
    const slope = (p: Vec3) => (p.z - eyes.z) / (eyes.y - p.y)
    expect(slope(chest)).toBeGreaterThan(slope(place(pose, 'left:foot')) + 0.1)
  })

  it('does not look at its feet while looking ahead', () => {
    expect(belowCentre(place(settle(standing), 'left:foot'), 0)).toBeGreaterThan(EDGE)
  })

  it('crouches with bent knees and the feet on the ground', () => {
    const level = vec3(0, 0.86, 0)
    const pose = settle({ ...standing, level })
    expect(place(pose, 'pelvis').y).toBeLessThan(0.45)
    for (const side of SIDES) {
      expect(place(pose, `${side}:foot`).y).toBeCloseTo(BODY.ankle, 2)
      expect(place(pose, `${side}:shin`).y).toBeGreaterThan(place(pose, 'pelvis').y)
    }
  })

  it('kicks with the right leg, as far as it reaches, and stays on the left one', () => {
    const [rest, kick] = [settle(standing), settle({ ...standing, kick: { side: 'right', onto: null, walking: false, time: KICK.lands, from: 'behind', goesOn: 0, share: 1, at: vec3(0.05, 0.1, -0.6), over: 0.1 } })]
    expect(place(kick, 'right:foot').z).toBeLessThan(place(rest, 'right:foot').z - 0.35)
    expect(place(kick, 'right:foot').y).toBeGreaterThan(BODY.ankle)
    expect(distance(place(kick, 'right:thigh'), place(kick, 'right:shin'))).toBeCloseTo(THIGH, 4)
    expect(distance(place(kick, 'right:shin'), place(kick, 'right:foot'))).toBeCloseTo(SHIN, 4)
    near(place(kick, 'left:foot'), place(rest, 'left:foot'))
    // The legs stay in their joints.
    for (const side of SIDES) expect(distance(place(kick, `${side}:thigh`), place(kick, 'pelvis'))).toBeCloseTo(BODY.hip.x, 4)
  })

  it('takes hold of something within a moment, and lets go slowly', () => {
    const figure = new Figure()
    const free = place(settle(standing, figure), 'right:hand')
    const goal = vec3(0.1, 1.5, -0.45)
    const grip = { position: goal, rotation: { x: 0, y: 0, z: 0, w: 1 }, fingers: HALF_CLOSED } as const
    const holding: Posture = { ...standing, grips: { left: null, right: grip } }
    expect(distance(place(figure.update(holding, STEP), 'right:hand'), goal)).toBeGreaterThan(0.02)
    // Nearly a metre away: that takes an arm half a second.
    near(place(settle(holding, figure, 0.55), 'right:hand'), goal, 4)
    const after = place(figure.update(standing, STEP), 'right:hand')
    expect(distance(after, goal)).toBeLessThan(0.06)
    // Breathing moves the hands a little all the time.
    expect(distance(place(settle(standing, figure, 1), 'right:hand'), free)).toBeLessThan(0.015)
  })

  it('a hand that was fast when it let go moves on, and comes back without a jump', () => {
    const figure = new Figure()
    settle(standing, figure)
    const grip = (z: number): Posture => ({ ...standing, grips: { left: null, right: { position: vec3(0.2, 1.6, z), rotation: { x: 0, y: 0, z: 0, w: 1 }, fingers: HALF_CLOSED } } })
    settle(grip(-0.1), figure, 0.3)
    for (let z = -0.1; z > -0.35; z -= 0.05) figure.update(grip(z), STEP)
    const way = [place(figure.update(grip(-0.35), STEP), 'right:hand')]
    for (let t = 0; t < 1; t += STEP) way.push(place(figure.update(standing, STEP), 'right:hand'))
    expect(Math.min(...way.map(({ z }) => z))).toBeLessThan(-0.35 - 0.07)
    // Quickly at first, as fast as an arm can be stopped.
    expect(distance(way[1]!, way[0]!)).toBeGreaterThan(0.025)
    for (let i = 1; i < way.length; i++) expect(distance(way[i]!, way[i - 1]!)).toBeLessThan(0.13)
    expect(distance(way.at(-1)!, place(settle(standing), 'right:hand'))).toBeLessThan(0.02)
  })

  it('draws the hands back in front of a trunk', () => {
    expect(place(settle({ ...standing, free: 0.3 }), 'left:hand').z).toBeGreaterThan(place(settle(standing), 'left:hand').z + 0.1)
  })

  it('does not tear the arm off when something is too far away', () => {
    const grip = { position: vec3(0, 0, -3), rotation: { x: 0, y: 0, z: 0, w: 1 }, fingers: HALF_CLOSED } as const
    const pose = settle({ ...standing, grips: { left: null, right: grip } })
    expect(distance(place(pose, 'right:hand'), place(pose, 'chest'))).toBeLessThan(1)
  })
})

describe('grips', () => {
  const carry = (kind: 'rock' | 'stick' | 'shovel' | 'bark' | 'fungus' | 'moss', size: number) => {
    const world = new PhysicsWorld()
    const item = world.addItem({ id: 1, kind, variant: 0, scale: size }, vec3(0, 1, -1), { x: 0, y: 0, z: 0, w: 1 })
    const hands = new Hands(world)
    hands.take(1)
    const view = { eye: eyesAt(LEVEL, 0, 0), direction: vec3(0, 0, -1) }
    for (let t = 0; t < 0.8; t += STEP) { hands.step(view, STEP); world.step() }
    const at = { position: item.body.translation(), rotation: item.body.rotation() }
    return { item, at, grips: handlingOf(hands, view, () => at, 0).grips }
  }
  const palmOf = (side: 'left' | 'right', grip: NonNullable<Grips['left']>) => rotate(grip.rotation, vec3(side === 'right' ? -1 : 1, 0, 0))

  it('a small stone takes one hand, a heavy one takes both, with the palms toward it', () => {
    const small = carry('rock', 0.65)
    expect(small.item.mass).toBeLessThan(TWO_HANDED)
    expect(small.grips.left).toBeNull()
    const big = carry('rock', 1.2)
    expect(big.item.mass).toBeGreaterThan(TWO_HANDED)
    for (const { grips, at } of [small, big]) for (const side of SIDES) {
      const grip = grips[side]
      if (!grip) continue
      expect(dot(palmOf(side, grip), normalize(sub(at.position, grip.position)))).toBeGreaterThan(0.6)
      expect(distance(grip.position, LEVEL)).toBeLessThan(0.95)
    }
    expect(big.grips.left!.position.x).toBeLessThan(big.grips.right!.position.x - 0.15)
  })

  it.each(['bark', 'fungus', 'moss'] as const)('%s takes one hand, which touches it', (kind) => {
    const { item, at, grips } = carry(kind, 1)
    expect(item.mass).toBeLessThan(1.5)
    expect(grips.left).toBeNull()
    expect(distance(grips.right!.position, at.position)).toBeLessThan(0.3)
    expect(distance(grips.right!.position, LEVEL)).toBeLessThan(0.95)
  })

  it('a stick is enclosed by the right hand, close to the wood', () => {
    const { item, at, grips } = carry('stick', 1)
    expect(grips.left).toBeNull()
    const axis = rotate(at.rotation, vec3(1, 0, 0))
    const way = sub(grips.right!.position, at.position)
    const beside = length(sub(way, scale(axis, dot(way, axis))))
    expect(beside).toBeLessThan(0.14)
    // Behind the middle, so that most of it is in the picture.
    expect(way.z).toBeGreaterThan(0)
    expect(item.mass).toBeLessThan(TWO_HANDED)
  })

  it('the shovel takes both hands, the left one further down the handle', () => {
    const { at, grips } = carry('shovel', 1)
    const axis = rotate(at.rotation, vec3(1, 0, 0))
    const along = (p: Vec3) => dot(sub(p, at.position), axis)
    expect(along(grips.left!.position)).toBeGreaterThan(along(grips.right!.position) + 0.1)
  })

  it('both hands push a tree', () => {
    const { left, right } = gripsOnTree(vec3(0, 1.4, -0.7), null, 0)
    expect(left!.position.x).toBeLessThan(right!.position.x)
    for (const [side, grip] of [['left', left!], ['right', right!]] as const) expect(palmOf(side, grip).z).toBeLessThan(-0.8)
  })
})
