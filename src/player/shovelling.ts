import { add, clamp, cross, dot, length, lerp, lerp3, normalize, quatFromAxes, quatFromYaw, quatInverse, quatMix, quatMultiply, rotate, scale, smoothstep, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'
import { SHOVEL } from '../world/itemShapes'
import { BITES, downOf, phaseOf, spotAt, type Digging } from './digging'
import type { Grasp, Taken } from './grasp'
import { NO_GRIPS } from './grips'
import type { HandPose } from './handPose'
import { handOn, inLineWith, type Handle } from './handle'
import type { View } from './hands'
import { aheadOf } from './head'
import { signOf, square, type BonePose, type Side } from './skeleton'
import { shouldersOf, yawOf } from './stoop'

/**
 * The right hand stays on the bar at the end of the handle: there the forearm can go on in the direction of the handle, however
 * steep that is. The left hand slides on the handle, as far down as the arm reaches. Metres.
 */
const HANDS = { right: SHOVEL.grip, highest: SHOVEL.grip + 0.28, lowest: SHOVEL.grip + 0.52, reach: 0.53 } as const
/** From the right hand to the tip of the blade, metres. */
const LONG = SHOVEL.tip - HANDS.right
/** The left hand carries: its palm faces the body and up. Seen from a body that looks ahead. */
const CARRYING = vec3(0.6, 0.3, 0)
/** Both elbows stay behind the hands, the left one with the palm up, the right one a little to the side. */
const ELBOWS: Readonly<Record<Side, Vec3>> = { left: vec3(0.1, -0.2, 1), right: vec3(0.4, -0.8, 0.7) }
/** The left shoulder is ahead of the right one, more so in a stroke. Radians. */
const SHOULDERS = { carrying: -0.4, digging: -0.7 } as const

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

/** The shovel in a stroke, seen from the spot on the ground: tip of the blade beyond it and above it, how steep the handle stands, and how far the blade is turned over. Metres and radians. */
interface Blade { readonly beyond: number; readonly up: number; readonly angle: number; readonly roll: number }
const RAISED: Blade = { beyond: -0.1, up: 0.17, angle: 0.68, roll: 0.2 }
const BITTEN: Blade = { beyond: 0, up: -0.12, angle: 0.85, roll: 0 }
/** The handle goes down, and the soil breaks loose. */
const LEVERED: Blade = { beyond: -0.02, up: -0.07, angle: 0.62, roll: 0 }
const TURNED_OVER: Blade = { beyond: 0, up: 0.3, angle: 0.45, roll: 2 }
/**
 * The right hand does not come closer to the body than this, metres, and is that far beside the line to the spot. Close to the
 * feet the handle has to stand steeper: `level` is the least that it still reaches along the ground, and of that at most the
 * share `aslant` goes to the side.
 */
const HAND = { ahead: 0.25, beside: 0.14, level: 0.2, aslant: 0.7 } as const
/** A spot closer to the point below the shoulders than this, metres, has no direction. */
const BELOW = 0.05
/** Over something high the blade is held up a little: sine of the angle. */
const UPWARD = 0.2
/**
 * Between these distances from the body, and up to this far beside the view, a shovel can dig. For a spot that comes behind the
 * back it goes on straight ahead. Metres and radians.
 */
const REACH = { least: 0.35, most: 2.4, beside: 0.7, behind: { from: 1.6, to: 2.8 } } as const
/** The body goes along with the blade only this much, so that the picture stays calm. */
const ROCKING = 0.35

/**
 * Half a turn around the handle makes hardly any difference for a shovel. So the side that was up when the hand closed around the
 * bar stays up, and nobody has to let go of it to turn it round: 1 for the hollow side of the blade, -1 for its back.
 */
export type SideUp = 1 | -1
export const sideUp = (grasp: Grasp): SideUp => {
  const { right } = grasp(0)
  return right && rotate(right.rotation, vec3(0, 0, -1)).z > 0 ? -1 : 1
}

/** Right hand at `end`, blade in the direction `way`. Without `roll` the blade lies flat. */
const shovelFrom = (end: Vec3, way: Vec3, roll: number, up: SideUp): BonePose => {
  const flat = square(vec3(0, up, 0), way)
  const face = add(scale(flat, Math.cos(roll)), scale(cross(way, flat), Math.sin(roll)))
  return { position: sub(end, scale(way, HANDS.right)), rotation: quatFromAxes(way, face, cross(way, face)) }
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

const mixBlades = (a: Blade, b: Blade, t: number): Blade =>
  ({ beyond: lerp(a.beyond, b.beyond, t), up: lerp(a.up, b.up, t), angle: lerp(a.angle, b.angle, t), roll: lerp(a.roll, b.roll, t) })
/** Parts of a stroke: from here on the soil is loose. A blade with soil begins to turn over, and turns back. */
const PHASES = { loose: 0.7, turning: 0.08, back: 0.58 } as const
/** Down into the ground with force, then the soil is levered out and lifted. Or carried there, and the blade turned over. */
const bladeAt = (action: Digging['action'], phase: number): Blade => {
  const { loose, turning, back } = PHASES
  if (action === 'heap') return mixBlades(RAISED, TURNED_OVER, smoothstep(turning, BITES, phase) * (1 - smoothstep(back, 1, phase)))
  const thrust = phase / BITES
  if (thrust < 1) return mixBlades(RAISED, BITTEN, thrust * thrust * (2 - thrust))
  return phase < loose ? mixBlades(BITTEN, LEVERED, smoothstep(BITES, loose, phase)) : mixBlades(LEVERED, RAISED, smoothstep(loose, 1, phase))
}

const strokeWith = ({ beyond, up, angle, roll }: Blade, spot: Vec3, view: View, side: SideUp): BonePose => {
  const from = shouldersOf(view).middle
  const flat = vec3(spot.x - from.x, 0, spot.z - from.z)
  const far = length(flat)
  const ahead = far > BELOW ? scale(flat, 1 / far) : aheadOf(yawOf(view))
  const level = Math.min(Math.cos(angle) * LONG, Math.max(HAND.level, far + beyond - HAND.ahead))
  const across = Math.min(HAND.beside, level * HAND.aslant)
  const right = vec3(-ahead.z, 0, ahead.x)
  const tip = add(add(spot, scale(ahead, beyond)), vec3(0, up, 0))
  const back = add(scale(ahead, -Math.sqrt(level * level - across * across)), add(scale(right, across), vec3(0, Math.sqrt(LONG * LONG - level * level), 0)))
  return shovelFrom(add(tip, back), scale(back, -1 / LONG), roll, side)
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
/** The shovel of somebody who digs. `view` is that of a player who does not bend. */
const strokeAt = (digging: Digging, phase: number, view: View, up: SideUp = 1): BonePose => strokeWith(bladeAt(digging.action, phase), spotNow(digging, view), view, up)

const onHandle = (at: BonePose, x: number): Vec3 => add(at.position, rotate(at.rotation, vec3(x, 0, 0)))
/** How far somebody has to go along `way` until an arm of this length gets from the shoulder to a place. */
const untilReached = (shoulder: Vec3, place: Vec3, way: Vec3): number => {
  const wanted = sub(place, shoulder)
  const along = dot(wanted, way)
  return along - Math.sqrt(Math.max(0, HANDS.reach ** 2 - (dot(wanted, wanted) - along * along)))
}
/** How far the body has to go down so that both hands get to the handle: straight toward the spot, which stays under the crosshair. */
export const bendForStroke = (digging: Digging, view: View): Vec3 => {
  const shoulders = shouldersOf(view, SHOULDERS.digging)
  const way = normalize(sub(spotNow(digging, view), view.eye))
  const needed = (phase: number): number => {
    const at = strokeAt(digging, phase, view)
    return Math.max(0, untilReached(shoulders.right, onHandle(at, HANDS.right), way), untilReached(shoulders.left, onHandle(at, HANDS.highest), way))
  }
  return scale(way, lerp(needed(BITES), needed(phaseOf(digging)), ROCKING))
}

/** What is missing of the way that the body has to bend, for one that is bent like this. */
const stillMissing = (wanted: Vec3, bend: Vec3): Vec3 => sub(wanted, scale(bend, Math.min(1, length(wanted) / Math.max(1e-6, length(bend)))))
/** Where the shovel is. `view` is that of a player who does not bend, `bend` how far they are bent at the moment. */
export const shovelAt = (view: View, bend: Vec3, digging: Digging | null, up: SideUp, room: number): BonePose => {
  const carried = shovelCarried({ eye: add(view.eye, bend), direction: view.direction }, up, room)
  if (!digging) return carried
  // The arms do not get longer while the shoulders are still on their way, or if something keeps them back: then the blade does not get to the spot.
  const [t, stroke, missing] = [downOf(digging), strokeAt(digging, phaseOf(digging), view, up), stillMissing(bendForStroke(digging, view), bend)]
  return { position: lerp3(carried.position, sub(stroke.position, missing), t), rotation: quatMix(carried.rotation, stroke.rotation, t) }
}

/** How far the shoulders of somebody with a shovel are turned to the left, radians. */
export const turnToShovel = (digging: Digging | null): number => lerp(SHOULDERS.carrying, SHOULDERS.digging, digging ? downOf(digging) : 0)

/** The bar across the end of the handle: the thumb of the right hand is on the left. */
export const barOf = (at: BonePose, up: SideUp): Handle => ({ place: onHandle(at, HANDS.right), toThumb: rotate(at.rotation, vec3(0, 0, -up)), radius: SHOVEL.bar.radius })
/** Both hands on the shovel. */
export const gripShovel = (at: BonePose, view: View, twist: number, up: SideUp): Readonly<Record<Side, HandPose>> => {
  const [shoulders, yaw, along] = [shouldersOf(view, twist), yawOf(view), normalize(rotate(at.rotation, vec3(1, 0, 0)))]
  // The furthest point of the handle that the left arm reaches.
  const way = sub(shoulders.left, at.position)
  const beside = length(sub(way, scale(along, dot(way, along))))
  const furthest = dot(way, along) + Math.sqrt(Math.max(0, HANDS.reach ** 2 - beside ** 2))
  const handle = { place: onHandle(at, clamp(furthest, HANDS.highest, HANDS.lowest)), toThumb: along, radius: SHOVEL.handle }
  return {
    left: handOn(handle, { side: 'left', at: shoulders.left, yaw, elbow: ELBOWS.left }, rotate(quatFromYaw(yaw), CARRYING)),
    right: handOn(barOf(at, up), { side: 'right', at: shoulders.right, yaw, elbow: ELBOWS.right }, vec3(0, 0, 0)),
  }
}

/** From now on the right hand stays on the bar as it is at the moment, for example on the way into the backpack. */
export const keepShovel = (at: BonePose, view: View, twist: number, up: SideUp): Grasp => {
  const back = quatInverse(at.rotation)
  const { position, rotation, fingers } = gripShovel(at, view, twist, up).right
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
