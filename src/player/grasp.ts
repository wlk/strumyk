import { add, cross, dot, lerp3, normalize, quatFromAxis, quatInverse, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import { lumpOf, type RockShape, type WoodShape } from '../world/shapes'
import { placeOn, roomOn } from './alongWood'
import { around, NO_GRIPS, palmOn, thumbSide, type Grips } from './grips'
import { mixHands, type HandPose } from './handPose'
import { graspShovel } from './shovelling'
import { signOf, square, type BonePose, type Side } from './skeleton'
import type { Places } from './stoop'
import { closedOn, facingOf, gapBelow, laidOn, outOf, palmPoints, rockSurface, thumbInside, type Surface } from './touch'

/** How a thing is turned when somebody takes it. All seen by a player who looks ahead: x to the right, y up, -z ahead. */
export interface Taken {
  /** The thing as it lies there, and as it will be carried. */
  readonly lain: Quat
  readonly held: Quat
  /** Direction from the shoulders to the thing on the ground. */
  readonly reach: Vec3
  readonly hands: readonly Side[]
  /** Directions of the forearms that will carry it, and where the palm around a stick will look. */
  readonly forearms: Readonly<Record<Side, Vec3>>
  readonly palm: Vec3
}

/**
 * Hands on a thing, seen from the thing: they stay where they are however it is carried, swung or thrown. Only while it is
 * lifted they slide a little, from where they can reach it on the ground (0) to where they carry its weight (1).
 */
export type Grasp = (lifted: number) => Grips

/** Where a palm lies on a stone: direction from the middle of the stone, right hand. */
const STONE = {
  one: { start: vec3(0.88, 0.16, 0.42), end: vec3(0.72, -0.56, 0.4) },
  two: { start: vec3(0.94, -0.05, 0.3), end: vec3(0.86, -0.42, 0.16) },
} as const
/** The palm that carries a stone lies along the forearm rather than below the stone: this much of the way. */
const IN_LINE = 0.55
/**
 * Hands look for the flattest place this close to where they would like to lie: rings around it, radians. A place further off,
 * or one that turns the palm away, has to be flatter by so many metres, and so does one on another side of the stone than the
 * place where the hand comes from: it would have to slide over an edge. How flat it is halfway there counts as much.
 * A palm that carries the stone has to look up at least a little, `up`, or it costs `carrying`.
 */
const SEARCH = { rings: [0.22, 0.44], around: 6, perRadian: 0.004, turned: 0.03, edge: 0.02, halfway: 1, up: 0.3, carrying: 0.08 } as const
/** Between the two ends of the way the hand is laid onto the stone again and again. */
const STAGES = 12

/** A stick is held about this far behind its middle, metres. */
const STICK_BEHIND = 0.08
/** The palm that picks up a stick comes from above. */
const OVER = vec3(0, -0.9, 0)

const mirrored = (side: Side, v: Vec3): Vec3 => vec3(v.x * signOf(side), v.y, v.z)
const mixed = (from: HandPose | null, to: HandPose | null, t: number): HandPose | null => (from && to ? mixHands(from, to, t) : null)

/** From a few places on the way to all of them. Each is worked out when it is needed for the first time. */
const inStages = (one: (stage: number) => Grips): Grasp => {
  const known = new Map<number, Grips>()
  const get = (stage: number): Grips => {
    const grips = known.get(stage) ?? one(stage / STAGES)
    known.set(stage, grips)
    return grips
  }
  return (lifted) => {
    const at = Math.min(1, Math.max(0, lifted)) * STAGES
    const [before, after] = [get(Math.floor(at)), get(Math.ceil(at))]
    return { left: mixed(before.left, after.left, at % 1), right: mixed(before.right, after.right, at % 1) }
  }
}

/** A palm on the stone in this direction from its middle, turned like the surface below it. */
export const palmTowards = (side: Side, out: Vec3, fingers: Vec3, surface: Surface): BonePose => {
  // A point on the surface: the distance along a ray from the middle is exact.
  const point = scale(out, -surface(scale(out, 1e-3)) + 1e-3)
  const into = scale(outOf(surface, point), -1)
  return laidOn(side, palmOn(side, point, normalize(add(into, scale(out, -0.6))), fingers), surface)
}

/** Direction from the middle of a stone to a palm, and where the palm looks. */
interface Place { readonly out: Vec3; readonly facing: Vec3 }
/** Directions around the wished one. */
export const nearby = (out: Vec3): readonly { readonly out: Vec3; readonly off: number }[] => {
  const a = square(vec3(0, 1, 0), out)
  const other = cross(out, a)
  return [{ out, off: 0 }, ...SEARCH.rings.flatMap((off) => Array.from({ length: SEARCH.around }, (_, i) => {
    const angle = (i / SEARCH.around) * 2 * Math.PI
    return { out: normalize(add(scale(out, Math.cos(off)), scale(add(scale(a, Math.cos(angle)), scale(other, Math.sin(angle))), Math.sin(off)))), off }
  }))]
}

/** The ground below a stone that lies there: which way is down, and how far that is from its middle. Seen from the stone, metres. */
export interface Floor { readonly down: Vec3; readonly at: number }
export const floorBelow = (surface: Surface, down: Vec3): Floor => ({ down, at: -surface(scale(down, 1e-3)) })
/** How deep a palm would be in the ground, metres. */
export const buriedIn = ({ down, at }: Floor, side: Side, hand: BonePose): number => Math.max(0, ...palmPoints(side, hand).map((point) => dot(point, down) - at))
/** What speaks against a palm `off` radians beside the wished place, metres: gaps below it, a thumb inside the stone, and one that looks elsewhere. */
export const awkward = (side: Side, hand: BonePose, off: number, wanted: Vec3, surface: Surface): number =>
  gapBelow(side, hand, surface) + off * SEARCH.perRadian + (1 + dot(facingOf(side, hand), wanted)) * SEARCH.turned + thumbInside(side, hand, surface)

const graspStone = (shape: RockShape, item: Item, { lain, reach, hands, forearms }: Taken): Grasp => {
  const surface = rockSurface(shape, item.scale)
  const local = quatInverse(lain)
  const down = rotate(local, vec3(0, -1, 0))
  // The ground touches the lowest point of the stone.
  const floor = floorBelow(surface, down)
  const { start, end } = hands.length > 1 ? STONE.two : STONE.one
  /** Below the stone and beside it, where the wrist does not have to bend much. */
  const below = (side: Side): Vec3 => {
    const wished = mirrored(side, end)
    return lerp3(wished, square(wished, normalize(forearms[side])), IN_LINE)
  }
  /** How flat the palm lies in the middle between two places. */
  const between = (side: Side, a: Vec3, b: Vec3, fingers: Vec3): number =>
    gapBelow(side, palmTowards(side, normalize(lerp3(a, b, 0.5)), rotate(local, lerp3(reach, fingers, 0.5)), surface), surface)
  /** The flattest place for a palm near the wished one, with room for the thumb. The first one is not in the ground. */
  const best = (side: Side, wished: Vec3, fingers: Vec3, before: Place | null): Place => {
    const wanted = rotate(local, normalize(wished))
    const rated = nearby(wanted).map(({ out, off }) => {
      const hand = palmTowards(side, out, rotate(local, fingers), surface)
      const facing = facingOf(side, hand)
      const buried = before ? 0 : buriedIn(floor, side, hand)
      const edge = before ? (1 - dot(facing, before.facing)) * SEARCH.edge + between(side, before.out, out, fingers) * SEARCH.halfway : 0
      const falling = before ? Math.max(0, SEARCH.up + dot(facing, down)) * SEARCH.carrying : 0
      return { out, facing, cost: awkward(side, hand, off, wanted, surface) + buried + edge + falling }
    })
    return rated.reduce((a, b) => (b.cost < a.cost ? b : a))
  }
  const places = new Map(hands.map((side) => {
    const from = best(side, mirrored(side, start), reach, null)
    return [side, { start: from.out, end: best(side, below(side), forearms[side], from).out }]
  }))
  const hold = (side: Side, t: number): HandPose | null => {
    const place = places.get(side)
    if (!place) return null
    const fingers = rotate(local, lerp3(reach, forearms[side], t))
    const palm = palmTowards(side, normalize(lerp3(place.start, place.end, t)), fingers, surface)
    return { ...palm, fingers: closedOn(side, palm, surface) }
  }
  return inStages((t) => ({ left: hold('left', t), right: hold('right', t) }))
}

/** Which end of a stick goes ahead when it is lifted: the one that already lies ahead of the hand, or to the left of it. +1 is its +x. */
export const leadingEnd = (lain: Quat, side: Side = 'right'): 1 | -1 => (dot(rotate(lain, vec3(1, 0, 0)), thumbSide(side)) >= 0 ? 1 : -1)

const graspStick = (shape: WoodShape, item: Item, { lain, held, reach, hands, palm }: Taken): Grasp => {
  const side = hands[0] ?? 'right'
  const lead = leadingEnd(lain, side)
  const { middle, axis, radius } = placeOn(shape, item.scale, roomOn(shape, item.scale, -lead * STICK_BEHIND, [0]))
  const ahead = scale(axis, lead)
  const onAxis = (turn: Quat, palm: Vec3): Vec3 => {
    const seen = rotate(quatInverse(turn), palm)
    return normalize(sub(seen, scale(ahead, dot(seen, ahead))))
  }
  const seenAhead = rotate(lain, ahead)
  const from = onAxis(lain, add(scale(cross(seenAhead, reach), signOf(side)), OVER))
  const to = onAxis(held, palm)
  const roll = Math.atan2(dot(cross(from, to), ahead), dot(from, to))
  return inStages((t) => ({ ...NO_GRIPS, [side]: around(side, middle, ahead, rotate(quatFromAxis(ahead, roll * t), from), radius) }))
}

/** How the hands take a stone or a stick, or something that is held like one of them. */
export const graspOf = (item: Item, taken: Taken): Grasp => {
  const { shape } = item
  const lump = lumpOf(shape)
  if (lump) return graspStone(lump, item, taken)
  if (shape.kind === 'shovel') return graspShovel(taken)
  return shape.kind === 'stick' ? graspStick(shape, item, taken) : () => NO_GRIPS
}

/** From the surface of a stone to the wrist of a hand that takes it, metres. */
const WRIST = 0.08
/**
 * About where the wrists will be on something that is held like a stone, in the world. To find the exact places takes
 * milliseconds, too long for every picture. These are often 10 cm off and sometimes 25, mostly sideways, where it changes little.
 */
export const roughGrips = ({ radii }: RockShape, { body, scale: size }: Item, hands: readonly Side[], yaw: Quat): Places => {
  const far = ((radii.x + radii.y + radii.z) / 3) * size + WRIST
  const { start } = hands.length > 1 ? STONE.two : STONE.one
  const at = (side: Side): Places[Side] =>
    hands.includes(side) ? { position: add(body.translation(), rotate(yaw, scale(normalize(mirrored(side, start)), far))) } : null
  return { left: at('left'), right: at('right') }
}

/** Hands that were worked out for a thing, where the thing is now. */
export const onThing = ({ left, right }: Grips, at: BonePose): Grips => {
  const placed = (hand: HandPose | null): HandPose | null =>
    hand && { ...hand, position: add(at.position, rotate(at.rotation, hand.position)), rotation: quatMultiply(at.rotation, hand.rotation) }
  return { left: placed(left), right: placed(right) }
}
