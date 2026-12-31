import { describe, expect, it } from 'vitest'
import { add, quatFromAxis, quatMultiply, rotate, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { BODY, FINGERS, fingerBone, HAND, PHALANGES, signOf, SIDES, TOES, type Bone, type BonePose, type FigurePose, type Side } from '../src/player/skeleton'
import { beyondLimits, insideEachOther, jointsOf, weightOf, type Joint } from './anatomy'

const NOT_TURNED: Quat = { x: 0, y: 0, z: 0, w: 1 }
const [ACROSS, UPWARD, BACKWARD] = [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)]
/** Every bone with the one that it hangs on, and where it begins in somebody who stands upright. */
const HANGING: readonly (readonly [Bone, Bone | null, Vec3])[] = [
  ['pelvis', null, vec3(0, BODY.hip.y, 0)], ['chest', 'pelvis', vec3(0, BODY.waist, 0)], ['head', 'chest', vec3(0, BODY.head, 0)],
  ...SIDES.flatMap((side): (readonly [Bone, Bone, Vec3])[] => {
    const [leg, arm] = [signOf(side) * BODY.hip.x, signOf(side) * BODY.shoulder.x]
    return [
      [`${side}:thigh`, 'pelvis', vec3(leg, BODY.hip.y, 0)], [`${side}:shin`, `${side}:thigh`, vec3(leg, BODY.knee, 0)], [`${side}:foot`, `${side}:shin`, vec3(leg, BODY.ankle, 0)],
      [`${side}:toes`, `${side}:foot`, vec3(leg, TOES.up, -TOES.ahead)],
      [`${side}:upperArm`, 'chest', vec3(arm, BODY.shoulder.y, 0)], [`${side}:foreArm`, `${side}:upperArm`, vec3(arm, BODY.elbow, 0)], [`${side}:hand`, `${side}:foreArm`, vec3(arm, BODY.wrist, 0)],
      ...Array.from({ length: FINGERS * PHALANGES }, (_, i): readonly [Bone, Bone, Vec3] => {
        const [finger, joint] = [Math.floor(i / PHALANGES), i % PHALANGES]
        return [fingerBone(side, finger, joint), joint === 0 ? `${side}:hand` : fingerBone(side, finger, joint - 1), add(vec3(arm, BODY.wrist, 0), add(HAND[finger]!.base, vec3(0, -0.03 * joint, 0)))]
      }),
    ]
  }),
]
const RESTS = new Map(HANGING.map(([bone, , at]) => [bone, at]))
/** Somebody who stands upright, except for the bones that are turned against the ones that they hang on. */
const doll = (turns: Readonly<Partial<Record<Bone, Quat>>> = {}): FigurePose => {
  const pose = new Map<Bone, BonePose>()
  for (const [bone, on, at] of HANGING) {
    const [parent, turn] = [on && pose.get(on)!, turns[bone] ?? NOT_TURNED]
    pose.set(bone, parent ? { position: add(parent.position, rotate(parent.rotation, sub(at, RESTS.get(on!)!))), rotation: quatMultiply(parent.rotation, turn) } : { position: at, rotation: turn })
  }
  return pose
}
const by = (axis: Vec3, angle: number): Quat => quatFromAxis(axis, angle)
/** Wrists are measured in `wrists.test.ts`, against an arm that is bent, and the fingers of this one are spread like those of the shape. */
const ELSEWHERE: ReadonlySet<string> = new Set<Joint>(['palmTurned', 'palmBent', 'palmAside', 'fingers', 'fingersBack'])
const anglesOf = (pose: FigurePose, side: Side): readonly (readonly [string, number])[] => Object.entries(jointsOf(pose, side)).filter(([joint]) => !ELSEWHERE.has(joint))
const bent = (side: Side): Partial<Record<Bone, Quat>> => ({ [`${side}:shin`]: by(ACROSS, -0.6) })

/** What is turned, and what a doctor would say about that. */
const cases = (side: Side): readonly (readonly [string, Partial<Record<Bone, Quat>>, Partial<Record<Joint, number>>])[] => {
  const out = signOf(side)
  return [
    ['a thigh that is lifted ahead', { [`${side}:thigh`]: by(ACROSS, 0.8) }, { hipAhead: 0.8 }],
    ['a thigh that is behind the body', { [`${side}:thigh`]: by(ACROSS, -0.4) }, { hipAhead: -0.4 }],
    ['a leg that is spread', { [`${side}:thigh`]: by(BACKWARD, out * 0.5) }, { hipAside: 0.5 }],
    ['a leg that is turned outward', { [`${side}:thigh`]: by(UPWARD, -out * 0.4) }, { hipTurned: 0.4 }],
    ['a bent knee', { [`${side}:shin`]: by(ACROSS, -1.2) }, { knee: 1.2 }],
    ['toes toward the shin', { [`${side}:foot`]: by(ACROSS, 0.3) }, { ankle: 0.3 }],
    ['a foot on its toes', { [`${side}:foot`]: by(ACROSS, -0.6) }, { ankle: -0.6 }],
    ['a foot turned outward below a bent knee', { ...bent(side), [`${side}:foot`]: by(UPWARD, -out * 0.3) }, { knee: 0.6, footTurned: 0.3 }],
    ['bent toes', { [`${side}:toes`]: by(ACROSS, 0.5) }, { toes: 0.5 }],
    ['a chest that is turned to the left', { chest: by(UPWARD, 0.7) }, { backTurned: 0.7 }],
    ['a back that is bent', { chest: by(ACROSS, -0.5) }, { backBent: 0.5 }],
    ['a head that looks to the left', { head: by(UPWARD, 1.1) }, { neckTurned: 1.1 }],
    ['a head that looks up', { head: by(ACROSS, 0.6) }, { neckBent: 0.6 }],
    ['a head that is tilted', { head: by(BACKWARD, 0.4) }, { neckTilted: 0.4 }],
    ['an arm that is lifted ahead', { [`${side}:upperArm`]: by(ACROSS, 1.2) }, { armRaised: 1.2, armBehind: -1.2 }],
    ['a bent elbow', { [`${side}:foreArm`]: by(ACROSS, 1.4) }, { elbow: 1.4 }],
  ]
}

describe('the measures of a body', () => {
  it('are all zero for somebody who stands upright with hanging arms', () => {
    for (const side of SIDES) for (const [joint, angle] of anglesOf(doll(), side)) expect(angle, `${side}, ${joint}`).toBeCloseTo(0, 5)
    // A hand that hangs touches the thigh.
    expect(insideEachOther(doll()).filter(({ depth }) => depth > 0.01)).toEqual([])
  })

  it.each(SIDES.flatMap((side) => cases(side).map(([what, turns, angles]) => [side, what, turns, angles] as const)))('%s: %s', (side, _, turns, angles) => {
    // Whatever is not turned stays where it is.
    for (const [joint, angle] of anglesOf(doll(turns), side)) expect(angle, joint).toBeCloseTo(angles[joint as Joint] ?? 0, 2)
  })

  it('tell by how much a joint is bent too far', () => {
    const tooFar = beyondLimits(jointsOf(doll({ 'left:foot': by(ACROSS, 1), head: by(UPWARD, -2) }), 'left')).filter(([, angle]) => angle > 0)
    expect(tooFar).toEqual([['ankle', expect.closeTo(0.2, 2)], ['neckTurned', expect.closeTo(0.5, 2)]])
  })

  it('see what goes into each other, and where the weight is', () => {
    const [crossed] = insideEachOther(doll({ 'left:thigh': by(BACKWARD, 0.14), 'right:thigh': by(BACKWARD, -0.14) }))
    expect(crossed!.pair).toBe('left shin, right shin')
    // The middle of the weight of a body is a little above its hips, and goes along with a leg.
    expect(weightOf(doll()).y).toBeGreaterThan(BODY.hip.y)
    expect(weightOf(doll()).y).toBeLessThan(BODY.hip.y + 0.12)
    expect(weightOf(doll({ 'left:thigh': by(ACROSS, 1) })).z).toBeLessThan(-0.03)
  })
})
