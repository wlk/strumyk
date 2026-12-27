import { add, rotate, scale, type Vec3 } from '../../core/math'
import type { Item } from '../../physics/physicsWorld'
import type { Sole } from '../../player/soles'
import type { LeafLitter, LitterWeather } from './leafLitter'
import { TILE, type LeafTile } from './leafTile'
import { SNOWED_IN } from './looseDepth'
import type { Print } from './sweep'

/**
 * Leaves are flat up to here from the middle of a thing, metres, and further for each metre of their depth: over the edge of
 * a narrower hollow nobody would see a stick that lies at the bottom of it.
 */
const HOLLOW = { least: 0.055, perDepth: 0.8 } as const
/** Around everything that is thicker than that, metres. */
const RIM = 0.01
/** The leaves end up this far below its underside where the ground is lower, metres, and not on top of a thin stick. */
const BELOW = 0.012
/** No thing reaches further from its middle, metres. */
const FARTHEST = 2

/** One piece of a thing: its lowest place, how it lies, and how large it is, seen from above. */
interface Piece { readonly at: Sole; readonly print: Print }
const NONE: readonly LeafTile[] = []
const AWAY = { x: Infinity, z: Infinity } as const

/** A straight piece from one end to the other. */
const pieceOf = (a: Vec3, b: Vec3, radius: number, height: number, litter: LeafLitter): Piece => {
  const [dx, dz] = [b.x - a.x, b.z - a.z]
  const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - height - BELOW, z: (a.z + b.z) / 2, yaw: Math.atan2(-dx, -dz) }
  const wide = Math.max(HOLLOW.least + HOLLOW.perDepth * litter.loftAt(at.x, at.z), radius + RIM)
  return { at, print: { long: Math.hypot(dx, dz) / 2 + wide, wide } }
}

const piecesOf = ({ shape, scale: size, body }: Item, litter: LeafLitter): readonly Piece[] => {
  const [place, rotation] = [body.translation(), body.rotation()]
  if (shape.kind === 'rock') return [pieceOf(place, place, ((shape.radii.x + shape.radii.z) / 2) * size, shape.radii.y * size, litter)]
  const inWorld = (v: Vec3): Vec3 => add(place, rotate(rotation, scale(v, size)))
  return shape.capsules.map(({ a, b, radius }) => pieceOf(inWorld(a), inWorld(b), radius * size, radius * size, litter))
}

/** Sticks, rocks and logs push leaves aside when they move, and press them flat where they come to lie. */
export class ThingsInLeaves {
  /** Where the pieces of everything that moves were last. */
  private readonly moving = new Map<number, readonly Piece[]>()
  /** Which leaves of a square things have pressed already. */
  private readonly pressed = new Map<LeafTile, number>()
  private arrivals = 0

  constructor(private readonly litter: LeafLitter) {}

  /** Call once per picture, before the boots move. `dt` is how far the simulation went on, which may be nothing. */
  update(dt: number, items: Iterable<Item>, eye: Pick<Vec3, 'x' | 'z'>, weather: LitterWeather): void {
    if (weather.snowCover > SNOWED_IN) return this.forget()
    const fresh = this.arrived()
    for (const item of items) {
      const { id, body } = item
      const lies = body.isSleeping()
      // Most things lie still most of the time: ask for their place only if there is something to do.
      const { x, z } = !body.isEnabled() || (lies && fresh.length === 0) ? AWAY : body.translation()
      if (Math.hypot(x - eye.x, z - eye.z) > this.litter.plan.reach + TILE * Math.SQRT2 + FARTHEST) this.moving.delete(id)
      else if (!lies) this.move(item, dt, weather)
      else if (fresh.some((tile) => tile.outside(x, z) < FARTHEST)) this.lay(piecesOf(item, this.litter), weather)
    }
  }

  private move(item: Item, dt: number, weather: LitterWeather): void {
    const before = this.moving.get(item.id)
    if (before && dt <= 0) return
    const pieces = piecesOf(item, this.litter)
    this.moving.set(item.id, pieces)
    if (!before) return this.lay(pieces, weather)
    pieces.forEach(({ at, print }, n) => this.litter.move(before[n]!.at, at, print, dt, weather))
  }

  private lay(pieces: readonly Piece[], weather: LitterWeather): void {
    for (const { at, print } of pieces) this.litter.lay(at, print, weather)
  }

  /** Squares that got their leaves since the last time. */
  private arrived(): readonly LeafTile[] {
    const { litter, pressed } = this
    if (litter.arrivals === this.arrivals) return NONE
    this.arrivals = litter.arrivals
    const fresh = litter.tiles.filter((tile) => pressed.get(tile) !== tile.filled)
    for (const tile of fresh) pressed.set(tile, tile.filled)
    return fresh
  }

  /** Nothing moves below snow. Once it has melted, all things press the leaves again. */
  private forget(): void {
    this.moving.clear()
    this.pressed.clear()
    this.arrivals = 0
  }
}
