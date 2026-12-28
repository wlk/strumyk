import { shareAlong, type Vec3 } from '../core/math'

/** Where something touches something else. `by`: the name of another built thing, or null for what holds by itself: ground, trunks, walls, and things at rest. */
export interface Contact { readonly by: string | null; readonly at: Vec3 }

interface Common { readonly name: string; readonly middle: Vec3; readonly contacts: readonly Contact[] }
/** `isLight`: a single lump of mud holds it. `isPlanted`: it was pushed upright into the soil and stands by itself. */
export interface BuiltThing extends Common { readonly type: 'thing'; readonly isLight: boolean; readonly isPlanted: boolean }
export interface BuiltMud extends Common { readonly type: 'mud' }
export type Built = BuiltThing | BuiltMud

/**
 * How far mud holds on mud that lies on nothing else, and what each lump takes off that: on top of the next one, beside it, or
 * hanging from it. So a wall of nothing but mud can be six lumps high, but no roof hangs in the air.
 */
const REACH = 2
const COSTS = { above: 0.35, beside: 1, below: 2 } as const
/** One lump lies above another one if it is this much higher, metres. */
const HIGHER = 0.07
/** What rests on two points has its middle between them, or this much further along, as a share of the way, and at most so far beside it, metres. */
const BETWEEN = { over: 0.08, beside: 0.3 } as const
/** One point below the middle is enough to rest on, metres beside it. */
const BALANCED = 0.12

/** Wood that stands steeper than this, and reaches so far into the soil, stands by itself: cosine of the angle to the vertical, and metres. */
export const PLANTED = { steep: 0.93, deep: 0.03 } as const

const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z)

/** Whether something with its middle there lies on these points and does not tip over. */
export const restsOn = (middle: Vec3, points: readonly Vec3[]): boolean => points.some((a, n) => {
  if (a.y < middle.y && flat(a, middle) < BALANCED) return true
  return points.slice(n + 1).some((b) => {
    const [dx, dz] = [(b.x - a.x) * BETWEEN.over, (b.z - a.z) * BETWEEN.over]
    const t = shareAlong(a.x - dx, a.z - dz, b.x + dx, b.z + dz, middle.x, middle.z)
    if (t <= 0 || t >= 1) return false
    return Math.hypot(a.x + (b.x - a.x) * t - middle.x, a.z + (b.z - a.z) * t - middle.z) < BETWEEN.beside
  })
})

const costOf = (mud: BuiltMud, below: Built): number => {
  if (below.type === 'thing') return 0
  const higher = mud.middle.y - below.middle.y
  return higher > HIGHER ? COSTS.above : higher < -HIGHER ? COSTS.below : COSTS.beside
}

/**
 * The names of all that has lost its hold. Whatever holds must itself be held, in the end by the ground, a trunk or a wall: two
 * things that only hold each other fall together.
 */
export const unsupported = (all: readonly Built[]): ReadonlySet<string> => {
  const byName = new Map(all.map((built) => [built.name, built]))
  /** What is held, and for mud how much of its reach is used up. */
  const held = new Map<string, number>()
  const strainOf = (mud: BuiltMud): number => Math.min(...mud.contacts.map(({ by }) => {
    if (by === null) return 0
    const [other, strain] = [byName.get(by), held.get(by)]
    return other && strain !== undefined ? costOf(mud, other) + (other.type === 'mud' ? strain : 0) : Infinity
  }))
  const isHeld = ({ middle, contacts, isLight, isPlanted }: BuiltThing): boolean => {
    if (isPlanted) return true
    const holding = contacts.filter(({ by }) => by === null || held.has(by))
    if (isLight && holding.some(({ by }) => by !== null && byName.get(by)?.type === 'mud')) return true
    return restsOn(middle, holding.map(({ at }) => at))
  }
  // Every round what was found holds more. It ends when nothing new is found.
  for (let isNew = true; isNew;) {
    isNew = false
    for (const built of all) {
      if (built.type === 'thing') {
        if (held.has(built.name) || !isHeld(built)) continue
        held.set(built.name, 0)
        isNew = true
      } else {
        const strain = strainOf(built)
        if (strain > REACH || strain >= (held.get(built.name) ?? Infinity) - 1e-6) continue
        held.set(built.name, strain)
        isNew = true
      }
    }
  }
  return new Set(all.flatMap(({ name }) => (held.has(name) ? [] : [name])))
}
