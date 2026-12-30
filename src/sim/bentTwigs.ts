import { clamp, ease, lerp, smoothstep } from '../core/math'

/** Somebody who moves among twigs: the middle of the body, and from which height to which it reaches, metres. */
export interface Mover { readonly id: number; readonly x: number; readonly z: number; readonly low: number; readonly high: number }

/** A place around which twigs are bent. */
export interface Bend {
  readonly x: number
  readonly z: number
  readonly low: number
  readonly high: number
  /** Which way they are taken along, as shares of `BENDS.along`. Against the way of the walker when they swing back. */
  readonly alongX: number
  readonly alongZ: number
  /** 0..1: how much they part around a body. 0 where nobody is any more. */
  readonly parts: number
}

/**
 * How far twigs move at most, metres: along with the body, and out of its way. All of it ends smoothly at `reach` from the middle of the
 * body. More of it, or a shorter reach, would fold a twig back on itself, and a smaller `core` would tear one that hangs across the way.
 * Out of the way is mostly to the sides: only the share `lengthwise` of it is forward and back, or a rod would still pass before the face
 * while it is pushed back.
 */
export const BENDS = { reach: 1.15, along: 0.34, out: 0.27, core: 0.25, lengthwise: 0.2 } as const
/**
 * What hangs across the way has to part somewhere, and that must not be before the eyes. So it parts so far beside the middle, metres, and
 * most of it goes to the side where its own trunk is. For a trunk nearer than `clear` to the way, metres, chance has its say (`luck`).
 * A smaller `clear` lets fewer rods through the middle, but they change sides at once when somebody turns before them.
 */
export const PARTING = { beside: 0.32, clear: 0.12, luck: 0.5 } as const
/** The heights at which it ends are soft, metres. Nobody touches with the ankles what hangs in the air. */
export const SOFT = { low: 0.5, high: 0.45 } as const
/** Wood that moves less freely than the first stays where it is, and from the second on it goes along with the body, 0..1. */
export const YIELDS = { from: 0.06, all: 0.62 } as const

/** Twigs that somebody has let go of swing: how far compared with `BENDS.along`, how fast, radians per second, and how soon that is over, per second. */
const SWING = { far: 0.62, fast: 8.5, calms: 2.6, ends: 1.5 } as const
/** They are let go of at places so far apart, metres, when the body is so far away from there. */
const PLACES = { apart: 0.55, left: 0.5 } as const
/** Who is slower than this stands, m/s, and holds the twigs as they are. */
const STANDS = 0.25
/** How quickly the body takes them along in another direction, and how quickly they part around somebody who turns up, per second. */
const FOLLOWS = { way: 7, parts: 4 } as const
/** Further in one step nobody goes: they were put somewhere else, metres. */
const JUMP = 1
/** The shader goes through this many places. */
export const MOST_BENDS = 12

interface Body extends Mover { readonly beforeX: number; readonly beforeZ: number; readonly wayX: number; readonly wayZ: number; readonly parts: number }
/** Where somebody was, which way they went, and for how long the twigs there have been free, seconds. Null while they are still held. */
interface Swing extends Mover { readonly wayX: number; readonly wayZ: number; readonly free: number | null }

const appear = (mover: Mover): Body => ({ ...mover, beforeX: mover.x, beforeZ: mover.z, wayX: 0, wayZ: 0, parts: 0 })

const goOn = (body: Body, mover: Mover, dt: number): Body => {
  const [dx, dz] = [mover.x - body.x, mover.z - body.z]
  const far = Math.hypot(dx, dz)
  if (far > JUMP) return appear(mover)
  const isMoving = far > STANDS * dt
  const share = isMoving ? ease(FOLLOWS.way, dt) : 0
  return {
    ...mover, beforeX: body.x, beforeZ: body.z, parts: lerp(body.parts, 1, ease(FOLLOWS.parts, dt)),
    wayX: lerp(body.wayX, dx / Math.max(far, 1e-9), share), wayZ: lerp(body.wayZ, dz / Math.max(far, 1e-9), share),
  }
}

/**
 * Twigs give way to whoever walks through them: they are taken along and pushed aside, and swing back behind them. Which twigs there are
 * nobody has to know. This says around which places they are bent, and `bentAside` how: the picture does the same for every corner of them.
 */
export class BentTwigs {
  private bodies: ReadonlyMap<number, Body> = new Map()
  private swings: readonly Swing[] = []
  private stepped = 0

  step(dt: number, movers: readonly Mover[]): void {
    this.stepped = dt
    this.bodies = new Map(movers.map((mover) => {
      const known = this.bodies.get(mover.id)
      return [mover.id, known ? goOn(known, mover, dt) : appear(mover)]
    }))
    const going = this.swings.flatMap((swing) => this.swingOn(swing, dt))
    const places = [...this.bodies.values()].filter((body) => {
      const last = going.findLast(({ id }) => id === body.id)
      return Math.hypot(body.wayX, body.wayZ) > 0.5 && (!last || Math.hypot(last.x - body.x, last.z - body.z) > PLACES.apart)
    })
    this.swings = [...going, ...places.map(({ id, x, z, low, high, wayX, wayZ }): Swing => ({ id, x, z, low, high, wayX, wayZ, free: null }))]
      .slice(-Math.max(1, MOST_BENDS - this.bodies.size))
  }

  private swingOn(swing: Swing, dt: number): readonly Swing[] {
    const { id, x, z, free } = swing
    if (free !== null) return free + dt > SWING.ends ? [] : [{ ...swing, free: free + dt }]
    const body = this.bodies.get(id)
    return [!body || Math.hypot(body.x - x, body.z - z) > PLACES.left ? { ...swing, free: 0 } : swing]
  }

  /** `alpha`: share of the time between the last two steps. Those around bodies come first. */
  bendsAt(alpha: number): readonly Bend[] {
    const late = (1 - alpha) * this.stepped
    return [
      ...[...this.bodies.values()].map(({ x, z, beforeX, beforeZ, low, high, wayX, wayZ, parts }): Bend =>
        ({ x: lerp(beforeX, x, alpha), z: lerp(beforeZ, z, alpha), low, high, parts, alongX: wayX * parts, alongZ: wayZ * parts })),
      ...this.swings.flatMap(({ x, z, low, high, wayX, wayZ, free }): readonly Bend[] => {
        if (free === null || free <= late) return []
        const t = free - late
        // It fades to nothing at the end instead of stopping there.
        const much = -SWING.far * Math.sin(SWING.fast * t) * Math.exp(-SWING.calms * t) * (1 - smoothstep(SWING.ends * 0.6, SWING.ends, t))
        return [{ x, z, low, high, parts: 0, alongX: wayX * much, alongZ: wayZ * much }]
      }),
    ]
  }
}

/** The share of the way that wood goes along with the body, by how freely it moves. */
export const yields = (flex: number): number => smoothstep(YIELDS.from, YIELDS.all, flex)

interface Spot { readonly x: number; readonly z: number }
/** -1 or 1, the same for all of a tree. */
const luckOf = ({ x, z }: Spot): number => (Math.sin(x * 12.9898 + z * 78.233) > 0 ? 1 : -1)

/** How far a place on the finest twig moves, in metres. `trunk` is where its tree stands. The shader in `render/bending.ts` does the same. */
export const bentAside = (at: Spot & { readonly y: number }, trunk: Spot, bends: readonly Bend[]): Spot =>
  bends.reduce((sum: Spot, { x, z, low, high, alongX, alongZ, parts }) => {
    const [dx, dz] = [at.x - x, at.z - z]
    const near = (1 - smoothstep(0.1, 1, Math.hypot(dx, dz) / BENDS.reach)) * smoothstep(low, low + SOFT.low, at.y) * (1 - smoothstep(high, high + SOFT.high, at.y))
    if (near === 0) return sum
    const side = clamp(((trunk.z - z) * alongX - (trunk.x - x) * alongZ) / PARTING.clear + PARTING.luck * luckOf(trunk), -1, 1) * PARTING.beside
    const lengthwise = (dx * alongX + dz * alongZ) * (1 - BENDS.lengthwise)
    const [ox, oz] = [dx - alongX * lengthwise - alongZ * side, dz - alongZ * lengthwise + alongX * side]
    const out = (BENDS.out * parts) / Math.max(Math.hypot(ox, oz), BENDS.core)
    return { x: sum.x + near * (ox * out + alongX * BENDS.along), z: sum.z + near * (oz * out + alongZ * BENDS.along) }
  }, { x: 0, z: 0 })
