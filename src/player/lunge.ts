import { add, clamp01, dot, lerp, levelLength, placedBy, scale, sub, vec3, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import type { WoodShape } from '../world/itemShapes'
import { standingAt, type Lunge } from './gait'
import type { View } from './hands'
import { aheadOf, rightOf } from './head'
import { SIDES, signOf, type Side } from './skeleton'
import { levelEyes, yawOf } from './stoop'

/**
 * With one foot forward the body can bend further without falling over. A body that bends further than `from` takes a step: `least`
 * long, plus `perMetre` for every metre beyond that. Whoever lifts a load steps closer to it, `perKilogram` and at most `most`. Metres.
 */
const STEP = { from: 0.26, least: 0.16, perMetre: 0.75, perKilogram: 0.003, most: 0.1 } as const
/** A walker does not put one foot forward, but both of them this far for every metre that the body is bent ahead, and more with a load. */
const WALKING = { from: 0.25, perMetre: 0.9, perKilogram: 0.0035, most: 0.12 } as const
/** Half the width of a boot, how far it goes behind and ahead of the ankle, and the room that it keeps to the bark, metres. */
const BOOT = { half: 0.055, heel: 0.07, toes: 0.18, room: 0.03 } as const
/** Where else a foot can go if there is wood in the way: with a shorter step, or further out, metres. The best place first. */
const PLACES = [1, 0.85, 0.7, 0.55, 0.4, 0.25]
  .flatMap((share) => [0, 0.04, 0.08, 0.12, 0.16, 0.2].map((out) => ({ share, out, worse: (1 - share) * 0.5 + out })))
  .sort((a, b) => a.worse - b.worse)
/** The other foot steps forward only if that is so much better: nobody hesitates between the two. */
const OTHER_FOOT = 0.1

/** The left foot goes forward for a body that bends this far for something of this mass. Null for what is close. */
export const stepFor = ({ x, z }: Vec3, mass: number): Lunge | null => {
  const far = Math.hypot(x, z)
  if (far <= STEP.from) return null
  const long = (length: number): Vec3 => scale(vec3(x / far, 0, z / far), length)
  return {
    side: 'left', by: long(STEP.least + (far - STEP.from) * STEP.perMetre + Math.min(STEP.most, mass * STEP.perKilogram)),
    both: long((far - WALKING.from) * WALKING.perMetre + Math.min(WALKING.most, mass * WALKING.perKilogram)),
  }
}

/** Whether a point on the ground is far enough from a piece of wood for the middle of a boot, seen from above. */
const roomBeside = ({ body, scale: size }: Item, { limbs }: WoodShape): ((point: Vec3) => boolean) => {
  const [place, turn] = [body.translation(), body.rotation()]
  const inWorld = placedBy(place, turn, size)
  const nodes = limbs[0]!.map((node) => ({ at: inWorld(node), r: node.r * size }))
  return ({ x, z }) => nodes.slice(1).every((b, i) => {
    const a = nodes[i]!
    const [way, from] = [vec3(b.at.x - a.at.x, 0, b.at.z - a.at.z), vec3(x - a.at.x, 0, z - a.at.z)]
    const t = clamp01(dot(from, way) / Math.max(1e-6, dot(way, way)))
    const apart = sub(from, scale(way, t))
    return levelLength(apart) > lerp(a.r, b.r, t) + BOOT.half + BOOT.room
  })
}

/** The same with the foot that has more room beside a piece of wood, `usual` if there is no difference. Null if there is no room at all. */
export const stepBeside = ({ by, both }: Lunge, view: View, item: Item, shape: WoodShape, usual: Side): Lunge | null => {
  const [yaw, isFree] = [yawOf(view), roomBeside(item, shape)]
  const front = aheadOf(yaw)
  const best = SIDES.flatMap((side) => {
    const ankle = standingAt(side, levelEyes(view), yaw)
    const stepTo = ({ share, out }: (typeof PLACES)[number]): Vec3 => add(scale(by, share), scale(rightOf(yaw), signOf(side) * out))
    const place = PLACES.find((one) => [-BOOT.heel, (BOOT.toes - BOOT.heel) / 2, BOOT.toes].every((along) => isFree(add(add(ankle, stepTo(one)), scale(front, along)))))
    return place ? [{ side, both, by: stepTo(place), worse: place.worse + (side === usual ? 0 : OTHER_FOOT) }] : []
  })
  return best.length ? best.reduce((a, b) => (b.worse < a.worse ? b : a)) : null
}
