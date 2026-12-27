import { add, lerp, vec3, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { FallenWood } from '../layout'
import type { Frame, Place, Spot } from '../site'
import type { BranchNode } from '../treeSkeleton'
import { onGround, pole, wood } from './timber'

/** Two cones of sticks with a low wall between them, as children build them. Metres. */
const CONE = { height: 1.95, foot: 1.12, beyond: 0.75, poles: 30 } as const
/** Half of the angle that stays open toward the stream, radians. */
const DOOR = 0.62
const TOWARD_STREAM = -Math.PI / 2
const WALL = { poles: 10, spacing: 0.085, thick: [0.028, 0.05] } as const
const THICK = [0.014, 0.042] as const
/** Branches are not poles: so far they bend to a side, metres. */
const CROOKED = 0.09

/** `open` leaves a door to crawl in. */
const cone = (frame: Frame, [a, b]: Place, open: boolean, random: Random): readonly FallenWood[] => {
  const top = onGround(frame, [a, b], CONE.height)
  const free = open ? DOOR : 0
  return Array.from({ length: CONE.poles }, (_, n) => {
    const angle = TOWARD_STREAM + free + ((n + between(random, 0.1, 0.9)) / CONE.poles) * 2 * (Math.PI - free)
    const reach = CONE.foot * between(random, 0.9, 1.15)
    const foot = onGround(frame, [a + Math.cos(angle) * reach, b + Math.sin(angle) * reach], -0.06)
    // The sticks lean on each other and cross at the top.
    const lean = vec3(between(random, -0.1, 0.1), 0, between(random, -0.1, 0.1))
    const tip = add(top, lean)
    const past = 1 + (CONE.beyond * random() ** 1.5) / CONE.height
    // Some are too short to reach the top.
    const long = random() < 0.25 ? between(random, 0.6, 0.85) : past
    const r = between(random, ...THICK)
    const [aside, wave] = [between(random, -CROOKED, CROOKED), between(random, 2, 6)]
    return wood([0, 0.3, 0.65, 1].map((s): BranchNode => {
      const t = s * long
      const off = aside * Math.sin(s * wave)
      return { x: lerp(foot.x, tip.x, t) + off * Math.sin(angle), y: lerp(foot.y, tip.y, t), z: lerp(foot.z, tip.z, t) - off * Math.cos(angle), r: r * lerp(1, 0.5, s) }
    }), { moss: random() * 0.6, ...(n % 3 === 0 ? { skin: 'smooth' } : n % 5 === 0 ? { skin: 'bare' } : {}) })
  })
}

/** Poles stacked between posts, from one cone to the other. */
const wall = (frame: Frame, from: Place, to: Place, random: Random): readonly FallenWood[] => {
  const at = (t: number, aside: number, up: number): Vec3 => onGround(frame, [lerp(from[0], to[0], t), lerp(from[1], to[1], t) + aside], up)
  const stacked = Array.from({ length: WALL.poles }, (_, n) => {
    const r = between(random, ...WALL.thick)
    const [start, end] = [between(random, -0.08, 0.06), between(random, 0.94, 1.1)]
    return pole(at(start, between(random, -0.03, 0.03), 0.04 + n * WALL.spacing), at(end, between(random, -0.03, 0.03), 0.04 + n * WALL.spacing + between(random, -0.02, 0.03)), r, r * 0.75, { moss: random() * 0.7 })
  })
  const posts = [0.12, 0.5, 0.88].flatMap((t) => [-0.1, 0.1].map((aside) => pole(at(t, aside, -0.2), at(t, aside * 1.3, 1.02 + random() * 0.15), 0.028, 0.02, { moss: 0.2 })))
  return [...stacked, ...posts]
}

export interface Shelter { readonly wood: readonly FallenWood[]; /** In front of the door, and inside. */ readonly door: Spot; readonly middle: Spot }

export const makeShelter = (frame: Frame, first: Place, second: Place, random: Random): Shelter => {
  const spot = (place: Place): Spot => { const { x, z } = onGround(frame, place); return [x, z] }
  const [da, db] = [second[0] - first[0], second[1] - first[1]]
  const share = (CONE.foot * 0.85) / Math.hypot(da, db)
  const along = (t: number): Place => [first[0] + da * t, first[1] + db * t + 0.35]
  return {
    wood: [...cone(frame, first, true, random), ...cone(frame, second, false, random), ...wall(frame, along(share), along(1 - share), random)],
    door: spot([first[0], first[1] - 2.3]), middle: spot(first),
  }
}
