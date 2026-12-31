import { add, cross, distance, dot, lerp3, normalize, quatMix, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { PhysicsWorld, STEP, type Item } from '../src/physics/physicsWorld'
import { Figure, type Posture } from '../src/player/figure'
import { NO_GRIPS } from '../src/player/grips'
import { handlingOf, type Handling } from '../src/player/handling'
import { boneEnd, fingerJoints, type HandPose } from '../src/player/handPose'
import { Hands, type View } from '../src/player/hands'
import { eyesAt } from '../src/player/head'
import { HAND, signOf, SIDES, type BonePose, type FigurePose, type Side } from '../src/player/skeleton'
import type { ItemKind } from '../src/world/layout'
import { walkerFrom } from './walkOn'

/** Eyes of somebody who stands on ground of height 0. */
export const EYES = 1.64
/** And of somebody who crouches there. */
export const LOW_EYES = 0.86
const LEVEL: Quat = { x: 0, y: 0, z: 0, w: 1 }
/** The part of a posture that says what somebody does who has nothing in their hands, and nothing in the way. */
export const HANDS_FREE = {
  grips: NO_GRIPS, things: { left: null, right: null }, reaching: { left: null, right: null }, drawn: 0, twist: 0, stoop: 0, load: 0, lunge: null, free: 2, touched: () => null, kick: null,
} satisfies Partial<Posture>

export interface Lying { readonly kind: ItemKind; readonly size: number; readonly at: Vec3; readonly turn?: Quat; readonly variant?: number }
/** `view` is that of the camera: it goes down and ahead with the body. */
export interface Picture { readonly pose: FigurePose; readonly handling: Handling; readonly at: BonePose; readonly view: View }

/** A player on level ground with something in front of them: hands, body and physics, but no stream. */
export const handScene = ({ kind, size, at, turn = LEVEL, variant = 0 }: Lying) => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }, 0.5)
  const item: Item = world.addItem({ id: 1, kind, variant, scale: size }, at, turn)
  const hands = new Hands(world)
  const figure = new Figure()
  // The way the player looks can be changed at any time.
  const player = { yaw: 0, pitch: -0.7, feet: vec3(0, 0, 0), eyes: EYES, charge: 0 }
  const standing = (): Vec3 => add(player.feet, vec3(0, player.eyes, 0))
  const viewFrom = (level: Vec3): View => {
    const cos = Math.cos(player.pitch)
    return { eye: eyesAt(level, player.yaw, player.pitch), direction: vec3(-Math.sin(player.yaw) * cos, Math.sin(player.pitch), -Math.cos(player.yaw) * cos) }
  }
  let before: BonePose = { position: item.body.translation(), rotation: item.body.rotation() }
  const walkOn = walkerFrom(player.feet)
  let walk = walkOn(player.feet, player.yaw)
  const now = (): BonePose => ({ position: item.body.translation(), rotation: item.body.rotation() })
  const draw = (alpha: number): Picture => {
    const level = add(standing(), hands.bendAt(alpha))
    const shown = { position: lerp3(before.position, now().position, alpha), rotation: quatMix(before.rotation, now().rotation, alpha) }
    const view = viewFrom(level)
    const handling = handlingOf(hands, view, () => shown, (1 - alpha) * STEP)
    const pose = figure.update({
      ...walk, level, yaw: player.yaw, pitch: player.pitch, grounded: true,
      footing: () => 0, kick: null, free: 2, touched: () => null, lunge: hands.lunge, twist: hands.twistAt(alpha), drawn: hands.drawn, stoop: hands.stoop, load: hands.load, ...handling,
    }, STEP)
    return { pose, handling, at: shown, view }
  }
  /** One step of the simulation and one picture of it. */
  const step = (alpha = 1): Picture => {
    before = now()
    walk = walkOn(player.feet, player.yaw)
    hands.step(viewFrom(standing()), STEP, player.charge)
    world.step()
    return draw(alpha)
  }
  const go = (seconds: number, seen?: (picture: Picture) => void): Picture => {
    let picture = draw(1)
    for (let t = 0; t < seconds - 1e-9; t += STEP) { picture = step(); seen?.(picture) }
    return picture
  }
  // Stones roll a little until they lie still.
  go(2)
  return { world, item, hands, player, step, go, view: () => viewFrom(standing()) }
}

export type Scene = ReturnType<typeof handScene>

/** Somebody who has just taken a shovel and looks at the ground in front of them. */
export const withShovel = (pitch = -0.85): Scene => {
  const scene = handScene({ kind: 'shovel', size: 1, at: vec3(0, 0.3, -0.9) })
  scene.hands.take(1, scene.item.body.translation())
  scene.go(2)
  scene.player.pitch = pitch
  scene.go(0.6)
  return scene
}
/** Where a place on the shovel is, metres from its middle along the handle. */
export const onShovel = ({ at }: Picture, x: number): Vec3 => add(at.position, rotate(at.rotation, vec3(x, 0, 0)))
/** The point of the ground that a player who does not bend sees in the middle of the picture. */
export const spotOf = (scene: Scene): Vec3 => {
  const { eye, direction } = scene.view()
  return vec3(eye.x - (direction.x * eye.y) / direction.y, 0, eye.z - (direction.z * eye.y) / direction.y)
}

/** Ends of all finger bones of a hand, in the world, each with the thickness of the glove around it. */
export const fingerEnds = (side: Side, hand: HandPose): readonly { readonly finger: number; readonly joint: number; readonly at: Vec3; readonly glove: number }[] =>
  hand.fingers.flatMap((bends, finger) => fingerJoints(side, finger, bends).map((pose, joint) =>
    ({ finger, joint, glove: HAND[finger]!.radius, at: add(hand.position, rotate(hand.rotation, boneEnd(side, finger, joint, pose))) })))

/** How far a hand is bent against its forearm in the picture, degrees: toward the palm (or back), and toward the little finger (or the thumb). */
export const wristIn = (pose: FigurePose, side: Side): { readonly flex: number; readonly aside: number } => {
  const [hand, elbow] = [pose.get(`${side}:hand`)!, pose.get(`${side}:foreArm`)!]
  const arm = normalize(sub(hand.position, elbow.position))
  const along = (axis: Vec3): number => dot(arm, rotate(hand.rotation, axis))
  const angle = Math.acos(Math.min(1, Math.max(-1, along(vec3(0, -1, 0))))) * (180 / Math.PI)
  const [palm, thumb] = [along(vec3(-signOf(side), 0, 0)), along(vec3(0, 0, -1))]
  const across = Math.max(1e-6, Math.hypot(palm, thumb))
  return { flex: (-angle * palm) / across, aside: (angle * thumb) / across }
}

/**
 * How far a forearm is turned around itself, degrees: 0 with the thumb on the side of the shoulder, 90 or -90 with the palm facing
 * straight down or up in front of the body. Null for an arm that is almost straight: then the upper arm turns, too, and anything goes.
 */
export const turnIn = (pose: FigurePose, side: Side): number | null => {
  if (elbowIn(pose, side) > 150) return null
  const [shoulder, elbow, hand] = [pose.get(`${side}:upperArm`)!.position, pose.get(`${side}:foreArm`)!.position, pose.get(`${side}:hand`)!]
  const arm = normalize(sub(hand.position, elbow))
  const thumb = rotate(hand.rotation, vec3(0, 0, -1))
  const up = sub(shoulder, elbow)
  return Math.atan2(dot(cross(up, thumb), arm) * -signOf(side), dot(up, thumb) - dot(up, arm) * dot(thumb, arm)) * (180 / Math.PI)
}

/** Angle inside an elbow, degrees: 180 for a straight arm. */
export const elbowIn = (pose: FigurePose, side: Side): number => {
  const [shoulder, elbow, wrist] = [pose.get(`${side}:upperArm`)!.position, pose.get(`${side}:foreArm`)!.position, pose.get(`${side}:hand`)!.position]
  return Math.acos(Math.min(1, Math.max(-1, dot(normalize(sub(shoulder, elbow)), normalize(sub(wrist, elbow)))))) * (180 / Math.PI)
}

/** Half the vertical field of view of the game, as a tangent. */
const HALF_PICTURE = Math.tan((34 * Math.PI) / 180)
/** Height of a point in the picture: -1 is the lower edge, 0 the middle, 1 the upper edge. */
export const heightIn = ({ eye, direction }: View, point: Vec3): number => {
  const up = cross(normalize(cross(direction, vec3(0, 1, 0))), direction)
  const way = sub(point, eye)
  return dot(way, up) / Math.max(1e-6, dot(way, direction)) / HALF_PICTURE
}

/** Degrees that a wrist can be bent and a forearm turned, a little more than what is comfortable: a hand that pushes may be bent back that far. */
const HUMAN = { palm: 75, back: 78, little: 45, thumb: 32, turn: 105 } as const
/** By how many degrees an arm in the picture goes beyond what people can do: below 0 for all that they can. */
export const beyondHuman = (pose: FigurePose, side: Side): { readonly beyond: number; readonly what: string } => {
  const [{ flex, aside }, turn] = [wristIn(pose, side), turnIn(pose, side)]
  return {
    beyond: Math.max(flex - HUMAN.palm, -flex - HUMAN.back, aside - HUMAN.little, -aside - HUMAN.thumb, Math.abs(turn ?? 0) - HUMAN.turn),
    what: `flex ${flex.toFixed(0)}, aside ${aside.toFixed(0)}, turn ${turn?.toFixed(0) ?? 'free'}`,
  }
}

/**
 * How far a hand is turned away from the way it should lie on what it holds, degrees: rather than bend a wrist too far the figure lets it lie
 * askew. 0 on the way there, where the wrist is free.
 */
export const askew = ({ pose, handling: { grips, reaching } }: Pick<Picture, 'pose' | 'handling'>, side: Side): number => {
  const grip = grips[side]
  if (!grip || (reaching[side]?.hand ?? 1) < 1) return 0
  const { x, y, z, w } = pose.get(`${side}:hand`)!.rotation
  const same = x * grip.rotation.x + y * grip.rotation.y + z * grip.rotation.z + w * grip.rotation.w
  return 2 * Math.acos(Math.min(1, Math.abs(same))) * (180 / Math.PI)
}

/** What is closer to the eyes than this is cut off in the picture, metres: `NEAR` in `render/gameView.ts`. */
const CLOSEST = 0.08
/** Half the width of a picture compared with its height. */
const WIDE = 1.5
/** How thick a warm sleeve is around the bones, metres. */
const SLEEVES = { upperArm: 0.075, foreArm: 0.06 } as const
/** From a point to the straight line between two others, metres. */
const toBone = (point: Vec3, from: Vec3, to: Vec3): number => {
  const way = sub(to, from)
  const t = Math.min(1, Math.max(0, dot(sub(point, from), way) / dot(way, way)))
  return distance(point, add(from, scale(way, t)))
}
/** Room between the sleeves and the eyes, metres. Below 0 one is cut open, and the player looks into it. */
export const roomBeforeEyes = (pose: FigurePose, { eye, direction }: View): number => {
  const right = normalize(cross(direction, vec3(0, 1, 0)))
  const [middle, up, high] = [add(eye, scale(direction, CLOSEST)), cross(right, direction), CLOSEST * HALF_PICTURE]
  const picture = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => add(middle, add(scale(right, x * WIDE * high), scale(up, y * high)))))
  const rooms = SIDES.flatMap((side) => {
    const [shoulder, elbow, wrist] = [pose.get(`${side}:upperArm`)!.position, pose.get(`${side}:foreArm`)!.position, pose.get(`${side}:hand`)!.position]
    return picture.flatMap((point) => [toBone(point, shoulder, elbow) - SLEEVES.upperArm, toBone(point, elbow, wrist) - SLEEVES.foreArm])
  })
  return Math.min(...rooms)
}
