import { add, clamp, distance, dot, length, lerp, lerp3, normalize, quatFromYaw, quatInverse, quatMix, quatMultiply, rotate, scale, smoothstep, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'
import { SHOVEL } from '../world/itemShapes'
import { beginStroke, bentOf, bladeOf, downOf, phaseOf, spotAt, type Digging } from './digging'
import type { Grasp, Taken } from './grasp'
import { NO_GRIPS } from './grips'
import type { HandPose } from './handPose'
import { handOn, inLineWith, type Handle } from './handle'
import type { View } from './hands'
import { aheadOf, rightOf } from './head'
import { FOREARM, signOf, square, type BonePose, type Side } from './skeleton'
import { shouldersOf, yawOf } from './stoop'
import { LONG, shovelFrom, strokeWith, type SideUp, type Stand } from './strokePose'
import { LANDS, type Action, type Blade } from './strokes'

/**
 * The right hand stays on the bar at the end of the handle: there the forearm can go on in the direction of the handle, however
 * steep that is. The left hand slides on the handle, as far down as the arm reaches. Metres.
 */
const HANDS = { right: SHOVEL.grip, highest: SHOVEL.grip + 0.28, closer: 0.08, lowest: SHOVEL.grip + 0.52, reach: 0.53 } as const
/** The place of the left hand closest to the right one. `forearm`: from `alongOf`. Somebody who turns the blade over does that with the hands closer together. */
const highestFor = (forearm: number): number => HANDS.highest - HANDS.closer * forearm
/** The left hand carries: its palm faces the body and up. Seen from a body that looks ahead. */
const CARRYING = vec3(0.6, 0.3, 0)
/** Both elbows stay behind and below the hands, the right one a little to the side. The left one would be in front of the eyes if it was only behind. */
const ELBOWS: Readonly<Record<Side, Vec3>> = { left: vec3(0.15, -0.75, 0.6), right: vec3(0.4, -0.8, 0.7) }
/** With the blade beside the body the left elbow goes in front of the belly, so that the palm still faces up. `from`, `to`: sine of how far the handle is turned to the left. */
const CROSSWISE = { from: 0.5, to: 1, elbow: vec3(-0.5, -0.6, 0.5) } as const
/** Where any elbow has the forearm in the direction of the handle, it is where it usually is: that counts like this distance, metres. */
const USUALLY = 0.06
/** The left shoulder is ahead of the right one, more so in a stroke. When the blade goes back beside the body, the trunk turns along. Radians. */
const SHOULDERS = { carrying: -0.4, digging: -0.7, beside: 0.5 } as const

/**
 * How a shovel is carried, by the pitch of the view: height of the right hand and how far it is ahead, seen from the shoulders,
 * metres, and how steep the handle goes down to the blade, radians. The hands stay in front of the belly, and the blade
 * appears in the lower part of the picture.
 */
const CARRIED: readonly { readonly pitch: number; readonly up: number; readonly ahead: number; readonly angle: number }[] = [
  { pitch: 0.4, up: -0.22, ahead: 0.27, angle: -0.2 },
  { pitch: 0, up: -0.24, ahead: 0.26, angle: -0.12 },
  { pitch: -0.4, up: -0.27, ahead: 0.24, angle: 0.15 },
  { pitch: -0.85, up: -0.32, ahead: 0.2, angle: 0.8 },
  { pitch: -1.3, up: -0.3, ahead: 0.22, angle: 1 },
]
/** The right hand is in front of the hip on its side, and the handle crosses the body. The bar is tilted, which is easier for the forearm. Metres and radians. */
const HELD = { right: 0.14, toLeft: 0.3, roll: 0.5 } as const
/** Room between the tip of the blade and the ground, metres. */
const ABOVE = 0.08
/** With more room than this below the shovel it is carried as if there was nothing. Metres. */
export const ROOM_ENOUGH = LONG + ABOVE
/** Nobody lifts a shovel over something, or lowers it again behind that, faster than this, m/s. */
const LIFTING = 4

/** Over something high the blade is held up a little: sine of the angle. */
const UPWARD = 0.2
/**
 * Between these distances from the body, and up to this far beside the view, a shovel can dig. For a spot that comes behind the
 * back it goes on straight ahead. Metres and radians.
 */
const REACH = { least: 0.35, most: 2.4, beside: 0.7, behind: { from: 1.6, to: 2.8 } } as const
/** The body goes down with the blade, into the thrust, but only this much of the way, so that the picture stays calm. */
const ROCKING = 0.42

/** Which side of the blade is up in the hands that took it. */
export const sideUp = (grasp: Grasp): SideUp => {
  const { right } = grasp(0)
  return right && rotate(right.rotation, vec3(0, 0, -1)).z > 0 ? -1 : 1
}

const carriedRow = (pitch: number): { readonly up: number; readonly ahead: number; readonly angle: number } => {
  const next = CARRIED.findIndex((row) => row.pitch <= pitch)
  if (next === 0) return CARRIED[0]!
  if (next < 0) return CARRIED.at(-1)!
  const [above, below] = [CARRIED[next - 1]!, CARRIED[next]!]
  const t = (pitch - below.pitch) / (above.pitch - below.pitch)
  return { up: lerp(below.up, above.up, t), ahead: lerp(below.ahead, above.ahead, t), angle: lerp(below.angle, above.angle, t) }
}

/** The end of the handle, and the level direction of the blade. */
const carriedAlong = (view: View, { up, ahead }: { readonly up: number; readonly ahead: number }): { readonly end: Vec3; readonly flat: Vec3 } => {
  const yaw = yawOf(view)
  return { end: add(shouldersOf(view).middle, rotate(quatFromYaw(yaw), vec3(HELD.right, up, -ahead))), flat: aheadOf(yaw + HELD.toLeft) }
}
const pitchOf = ({ direction }: View): number => Math.asin(clamp(direction.y, -1, 1))

/** How much room there is below the shovel of somebody with this view, metres: half way between the right hand and the blade. */
export const roomBelow = (world: PhysicsWorld, view: View): number => {
  const { end, flat } = carriedAlong(view, carriedRow(pitchOf(view)))
  return world.castRay(add(end, scale(flat, LONG / 2)), vec3(0, -1, 0), ROOM_ENOUGH, FILTER.solid)?.distance ?? ROOM_ENOUGH
}
/** The same a step later. A wall begins and ends at once, but the shovel does not jump over it. */
export const roomAfter = (before: number, now: number, dt: number): number => before + clamp(now - before, -LIFTING * dt, LIFTING * dt)

/** Both hands in front of the body, the blade ahead. */
export const shovelCarried = (view: View, up: SideUp, room: number): BonePose => {
  const row = carriedRow(pitchOf(view))
  const { end, flat } = carriedAlong(view, row)
  const steep = Math.min(row.angle, Math.asin(clamp((room - ABOVE) / LONG, -UPWARD, 1)))
  return shovelFrom(end, add(scale(flat, Math.cos(steep)), vec3(0, -Math.sin(steep), 0)), HELD.roll, up)
}

/** The spot, or what is left of it for somebody who turns away or walks off in the middle of a stroke: shovel and hands come along. */
const within = (spot: Vec3, view: View): Vec3 => {
  const [from, yaw] = [shouldersOf(view).middle, yawOf(view)]
  const [x, z] = [spot.x - from.x, spot.z - from.z]
  const far = clamp(Math.hypot(x, z), REACH.least, REACH.most)
  const off = turnBetween(yaw, Math.atan2(-x, -z))
  const way = aheadOf(yaw + clamp(off, -REACH.beside, REACH.beside) * (1 - smoothstep(REACH.behind.from, REACH.behind.to, Math.abs(off))))
  return vec3(from.x + way.x * far, spot.y, from.z + way.z * far)
}
/** Where the blade works at the moment. */
export const spotNow = (digging: Digging, view: View): Vec3 => within(spotAt(digging), view)
/** The shovel of somebody who digs. */
const strokeAt = (digging: Digging, phase: number, stand: Stand, up: SideUp = 1): BonePose => strokeWith(bladeOf(digging, phase), spotNow(digging, stand.view), stand, up)

const onHandle = (at: BonePose, x: number): Vec3 => add(at.position, rotate(at.rotation, vec3(x, 0, 0)))
/** How far somebody has to go along `way` until an arm of this length gets from the shoulder to a place. */
const untilReached = (shoulder: Vec3, place: Vec3, way: Vec3): number => {
  const wanted = sub(place, shoulder)
  const along = dot(wanted, way)
  return along - Math.sqrt(Math.max(0, HANDS.reach ** 2 - (dot(wanted, wanted) - along * along)))
}
/** How far the shoulders are turned to the left in a stroke, radians: the trunk turns along when the blade goes back beside the body. */
const turnAt = ({ side }: Blade): number => lerp(SHOULDERS.digging, SHOULDERS.beside, side)
const wayTo = (digging: Digging, view: View): Vec3 => normalize(sub(spotNow(digging, view), view.eye))
/** How far the body has to go down so that both hands get to the handle: straight toward the spot, which stays under the crosshair. */
const neededFor = (digging: Digging, phase: number, stand: Stand): number => {
  const [at, way, blade] = [strokeAt(digging, phase, stand), wayTo(digging, stand.view), bladeOf(digging, phase)]
  const shoulders = shouldersOf(stand.view, turnAt(blade))
  return Math.max(0, untilReached(shoulders.right, onHandle(at, HANDS.right), way), untilReached(shoulders.left, onHandle(at, highestFor(blade.along)), way))
}
/** Somebody who digs, and does not stand up in between. */
const standOf = (digging: Digging, view: View, room: number): Stand => ({ view, room, bent: scale(wayTo(digging, view), digging.depth * (1 - ROCKING)) })
/** How far somebody has to bend for a stroke altogether, metres, whose shovel is held for a body that is bent by `depth`. */
const depthFor = (digging: Digging, view: View, room: number, depth = digging.depth): number =>
  bentOf(digging, neededFor(digging, LANDS[digging.action], { view, bent: scale(wayTo(digging, view), depth), room }))
/** `room`: from `roomBeside`. */
export const bendForStroke = (digging: Digging, view: View, room: number): Vec3 =>
  scale(wayTo(digging, view), lerp(depthFor(digging, view, room), neededFor(digging, phaseOf(digging), standOf(digging, view, room)), ROCKING))

/** Steps in which a first stroke looks for the depth that it needs, and the most that it tries, metres. */
const SEARCH = { step: 0.1, most: 1.8 } as const
/**
 * A first stroke. Somebody who bends further holds the shovel steeper, and so has to bend further: close to the feet of somebody who
 * crouches, and as far away as arms get, there are several answers. This is the smallest one, nearly.
 */
export const firstStroke = (action: Action, spot: Vec3, view: View, room: number): Digging => {
  const stroke = beginStroke(null, action, spot, spot, 0)
  let depth = 0
  while (depth < SEARCH.most && depthFor(stroke, view, room, depth) > depth) depth += SEARCH.step
  return beginStroke(null, action, spot, spot, length(bendForStroke({ ...stroke, depth }, view, room)), depth)
}
/** The depth goes this share of the way to what is needed with every step, but not faster than `most`, m/s. */
const FOLLOWS = { share: 0.5, most: 3 } as const
/**
 * The depth of a stroke goes after the player who walks and turns, and after the spot. Looked for anew it would jump with body and
 * shovel from one answer to another, as soon as there is none left close to the old one.
 */
export const followSpot = (digging: Digging, view: View, room: number, dt: number): Digging => {
  const missing = depthFor(digging, view, room) - digging.depth
  return { ...digging, depth: digging.depth + clamp(missing * FOLLOWS.share, -FOLLOWS.most * dt, FOLLOWS.most * dt) }
}

/** What is missing of the way that the body has to bend, for one that is bent like this. */
const stillMissing = (wanted: Vec3, bend: Vec3): Vec3 => sub(wanted, scale(bend, Math.min(1, length(wanted) / Math.max(1e-6, length(bend)))))
/** Where the shovel is. `view` is that of a player who does not bend, `bend` how far they are bent at the moment. `room`: below the shovel, and beside the body. */
export const shovelAt = (view: View, bend: Vec3, digging: Digging | null, up: SideUp, room: { readonly below: number; readonly beside: number }): BonePose => {
  const carried = shovelCarried({ eye: add(view.eye, bend), direction: view.direction }, up, room.below)
  if (!digging) return carried
  const stroke = strokeAt(digging, phaseOf(digging), standOf(digging, view, room.beside), up)
  // The arms do not get longer while the shoulders are still on their way, or if something keeps them back: then the blade does not get to the spot.
  const [t, missing] = [downOf(digging), stillMissing(bendForStroke(digging, view, room.beside), bend)]
  return { position: lerp3(carried.position, sub(stroke.position, missing), t), rotation: quatMix(carried.rotation, stroke.rotation, t) }
}

/** How far the shoulders of somebody with a shovel are turned to the left, radians. */
export const turnToShovel = (digging: Digging | null): number => (digging ? lerp(SHOULDERS.carrying, turnAt(bladeOf(digging)), downOf(digging)) : SHOULDERS.carrying)

/** Where the right elbow points when its forearm goes on along the handle, seen from a body that looks ahead. */
const elbowBehind = (hand: Vec3, along: Vec3, shoulder: Vec3, yaw: number): Vec3 => {
  const [way, elbow] = [normalize(sub(hand, shoulder)), sub(sub(hand, scale(along, FOREARM)), shoulder)]
  return add(rotate(quatFromYaw(-yaw), sub(elbow, scale(way, dot(elbow, way)))), scale(ELBOWS.right, USUALLY))
}
/** The bar across the end of the handle: the thumb of the right hand is on the left. */
export const barOf = (at: BonePose, up: SideUp): Handle => ({ place: onHandle(at, HANDS.right), toThumb: rotate(at.rotation, vec3(0, 0, -up)), radius: SHOVEL.bar.radius })
/** 0..1: how much the right forearm goes on in the direction of the handle. */
export const alongOf = (digging: Digging | null): number => (digging ? downOf(digging) * bladeOf(digging).along : 0)
/** Both hands on the shovel. `forearm`: from `alongOf`. */
export const gripShovel = (at: BonePose, view: View, twist: number, up: SideUp, forearm: number): Readonly<Record<Side, HandPose>> => {
  const [shoulders, yaw, along] = [shouldersOf(view, twist), yawOf(view), normalize(rotate(at.rotation, vec3(1, 0, 0)))]
  // The furthest point of the handle that the left arm reaches.
  const way = sub(shoulders.left, at.position)
  const beside = distance(way, scale(along, dot(way, along)))
  const furthest = dot(way, along) + Math.sqrt(Math.max(0, HANDS.reach ** 2 - beside ** 2))
  const handle = { place: onHandle(at, clamp(furthest, highestFor(forearm), HANDS.lowest)), toThumb: along, radius: SHOVEL.handle }
  const crosswise = smoothstep(CROSSWISE.from, CROSSWISE.to, -dot(along, rightOf(yaw)))
  const bar = barOf(at, up)
  return {
    left: handOn(handle, { side: 'left', at: shoulders.left, yaw, elbow: lerp3(ELBOWS.left, CROSSWISE.elbow, crosswise) }, rotate(quatFromYaw(yaw), CARRYING)),
    right: handOn(bar, { side: 'right', at: shoulders.right, yaw, elbow: lerp3(ELBOWS.right, elbowBehind(bar.place, along, shoulders.right, yaw), forearm) }, vec3(0, 0, 0)),
  }
}

/** From now on the right hand stays on the bar as it is at the moment, for example on the way into the backpack. */
export const keepShovel = (at: BonePose, view: View, twist: number, up: SideUp, forearm: number): Grasp => {
  const back = quatInverse(at.rotation)
  const { position, rotation, fingers } = gripShovel(at, view, twist, up, forearm).right
  const right = { position: rotate(back, sub(position, at.position)), rotation: quatMultiply(back, rotation), fingers }
  return () => ({ left: null, right })
}

/** A hand takes the bar, wherever the shovel stands or lies: from above, and with the thumb on the side of the other hand or ahead. */
export const graspShovel = ({ lain, reach, hands }: Taken): Grasp => {
  const side = hands[0] ?? 'right'
  const back = quatInverse(lain)
  const across = rotate(lain, vec3(0, 0, -1))
  const flat = square(reach, vec3(0, 1, 0))
  const end = dot(across, add(scale(vec3(flat.z, 0, -flat.x), signOf(side)), flat)) >= 0 ? 1 : -1
  const { position, rotation, ...fist } = inLineWith(reach, side, { place: vec3(0, 0, 0), toThumb: scale(across, end), radius: SHOVEL.bar.radius }, vec3(0, -0.4, 0))
  const hand = { ...fist, position: add(vec3(HANDS.right, 0, 0), rotate(back, position)), rotation: quatMultiply(back, rotation) }
  return () => ({ ...NO_GRIPS, [side]: hand })
}
