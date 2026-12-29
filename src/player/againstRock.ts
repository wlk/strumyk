import { add, clamp, dot, normalize, quatInverse, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import type { PhysicsWorld, RayHit } from '../physics/physicsWorld'
import type { RockShape } from '../world/shapes'
import { awkward, buriedIn, floorBelow, nearby, palmTowards } from './grasp'
import { NO_GRIPS, palmOn, type Grips } from './grips'
import type { HandPose } from './handPose'
import { rightOf } from './head'
import { SIDES, signOf, type BonePose, type Side } from './skeleton'
import { closedOn, rockSurface, type Surface } from './touch'

/**
 * Palms on a loose rock lie on its upper edge behind, this far up from level, radians: further down no wrist could bend back far enough.
 * Half the distance between them, metres, and how far around the rock they go for that, radians.
 */
const ON_ROCK = { up: 1.05, apart: 0.088, around: [0.35, 1] } as const
/** Fingers point ahead over the edge, a little up and to the middle. */
const FINGERS = { up: 0.35, inward: 0.12 } as const
/**
 * Palms that pull lie on both sides of the rock, this far up from level and this far beyond its middle, radians: from there the fingers,
 * which point ahead and down, get behind it.
 */
const AROUND_ROCK = { up: 0.42, beyond: 0.3, down: 0.75, inward: 0.45 } as const
/** Two hands lie beside each other: closer than this the second one looks for another place, metres, and what each metre that is missing costs. */
const BESIDE = { least: 0.15, cost: 2 } as const
/**
 * On a boulder: at these heights above the feet, metres, the first one where it is in the way of both hands. They are this far to the side of
 * the shoulders' middle, and the rock is looked for from so far behind the hands up to so far ahead of the feet.
 */
const ON_BOULDER = { heights: [1.12, 0.98, 0.84, 0.7, 0.56, 0.42, 0.3], aside: 0.15, reach: 1.15, uneven: 0.25 } as const
/** Boulders are nearly as flat as a wall for a hand: the fingers lie along them. */
const FLAT: HandPose['fingers'] = [[0.1, 0.1, 0.1], [0.05, 0.12, 0.08], [0.05, 0.12, 0.08], [0.06, 0.14, 0.1], [0.08, 0.16, 0.1]]

/** `first`: the other hand, which has its place already. */
const both = (one: (side: Side, first: HandPose | null) => HandPose | null): Grips =>
  SIDES.reduce<Grips>((grips, side) => ({ ...grips, [side]: one(side, grips.left ?? grips.right) }), NO_GRIPS)
/** `right`: seen from the rock, like the hands. */
const crowded = (first: HandPose | null, { position }: BonePose, right: Vec3): number =>
  (first ? BESIDE.cost * Math.max(0, BESIDE.least - Math.abs(dot(sub(position, first.position), right))) : 0)

/** Directions from the middle of a rock to a palm on it, and along the fingers. In the world. */
interface Wished { readonly out: Vec3; readonly fingers: Vec3 }

/** The best places for both hands on a loose rock near the wished ones, seen from the rock. `turn`: how it lies there. */
const gripsNear = (surface: Surface, turn: Quat, right: Vec3, wish: (side: Side) => Wished): Grips => {
  const back = quatInverse(turn)
  const aside = rotate(back, right)
  const floor = floorBelow(surface, rotate(back, vec3(0, -1, 0)))
  return both((side, first) => {
    const [wanted, fingers] = [rotate(back, wish(side).out), rotate(back, normalize(wish(side).fingers))]
    const places = nearby(wanted).map(({ out, off }) => {
      const palm = palmTowards(side, out, fingers, surface)
      return { palm, cost: awkward(side, palm, off, wanted, surface) + buriedIn(floor, side, palm) + crowded(first, palm, aside) }
    })
    const { palm } = places.reduce((a, b) => (b.cost < a.cost ? b : a))
    return { ...palm, fingers: closedOn(side, palm, surface) }
  })
}
const upBy = (level: Vec3, angle: number): Vec3 => add(scale(level, Math.cos(angle)), vec3(0, Math.sin(angle), 0))

/** Hands on the edge of a loose rock that is closest to somebody who pushes it along `ahead`, seen from the rock. `turn`: how it lies there. */
export const gripsOnRock = (shape: RockShape, size: number, turn: Quat, ahead: Vec3): Grips => {
  const surface = rockSurface(shape, size)
  const right = rightOf(Math.atan2(-ahead.x, -ahead.z))
  const wide = -surface(scale(rotate(quatInverse(turn), right), 1e-3)) * Math.cos(ON_ROCK.up)
  const around = Math.asin(clamp(ON_ROCK.apart / Math.max(1e-3, wide), Math.sin(ON_ROCK.around[0]), Math.sin(ON_ROCK.around[1])))
  return gripsNear(surface, turn, right, (side) => ({
    out: upBy(add(scale(ahead, -Math.cos(around)), scale(right, Math.sin(around) * signOf(side))), ON_ROCK.up),
    fingers: add(ahead, add(vec3(0, FINGERS.up, 0), scale(right, -FINGERS.inward * signOf(side)))),
  }))
}

/** Hands around both sides of a loose rock, for somebody who sees it in the direction `ahead` and pulls it along. Seen from the rock. */
export const gripsAroundRock = (shape: RockShape, size: number, turn: Quat, ahead: Vec3): Grips => {
  const right = rightOf(Math.atan2(-ahead.x, -ahead.z))
  const { up, beyond, down, inward } = AROUND_ROCK
  return gripsNear(rockSurface(shape, size), turn, right, (side) => ({
    out: upBy(add(scale(right, Math.cos(beyond) * signOf(side)), scale(ahead, Math.sin(beyond))), up),
    fingers: add(ahead, add(vec3(0, -down, 0), scale(right, -inward * signOf(side)))),
  }))
}

/** Both hands flat on a rock that belongs to the ground, in front of somebody whose feet are here. Null if there is none that hands can push. */
export const gripsOnBoulder = (world: PhysicsWorld, feet: Vec3, ahead: Vec3): Grips | null => {
  const right = rightOf(Math.atan2(-ahead.x, -ahead.z))
  for (const height of ON_BOULDER.heights) {
    const met = SIDES.map((side): RayHit | null =>
      world.castRay(add(feet, add(vec3(0, height, 0), scale(right, ON_BOULDER.aside * signOf(side)))), ahead, ON_BOULDER.reach))
    const isThere = met.every((hit) => hit?.owner.type === 'stone' && Math.abs(hit.distance - met[0]!.distance) < ON_BOULDER.uneven)
    if (!isThere) continue
    return both((side) => {
      const { point, normal } = met[SIDES.indexOf(side)]!
      const fingers = add(vec3(0, 1, 0), scale(right, -FINGERS.inward * signOf(side)))
      return { ...palmOn(side, point, scale(normal, -1), fingers), fingers: FLAT }
    })
  }
  return null
}
