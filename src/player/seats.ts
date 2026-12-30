import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp, clamp01, dot, length, lerp3, normalize, quatFromYaw, scale, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import { FILTER, solidOf, type Owner, type PhysicsWorld, type RayHit, type Segment } from '../physics/physicsWorld'
import { limitToRange } from '../world/land/range'
import { aheadOf } from './head'
import { aroundPlace, ledgeAhead } from './ledge'
import type { Carrying } from './player'
import { eyesDuring, HIPS_ABOVE, type Seat } from './sitting'
import { BODY, BOOT_SIZE } from './skeleton'

/** From the ground below the boots up to the seat, metres. A log on the ground is a seat for somebody who stretches the legs, a `stone` as low as that is not. */
const HEIGHT = { least: 0.24, stone: 0.3, most: 0.78 } as const
/** Loose things that weigh less would tip or roll away under somebody who sits down on them, kilograms. */
const FIRM = { log: 20, rock: 30 } as const
/** Where seats are looked for, metres from the middle of the player, and how far aside of the view, radians: what is ahead can be seen, and goes first. */
const PROBES = { ahead: [0.4, 0.54, 0.68, 0.82, 0.96], behind: [0.38, 0.52, 0.66], aside: [0, 0.35, -0.35, 0.7, -0.7] } as const
/** A ray that ends this soon began inside something, metres. */
const INSIDE = 0.015
/** Wood: no thinner than this, metres, no steeper, and stumps are nearly upright, as the height of a piece for its length. */
const WOOD = { thin: 0.075, stump: 0.13, steep: 0.32, upright: 0.85 } as const
/** The hips are no further behind the front of the seat than this, or the thighs would lie on it up to the knees. On stone these are tried one after the other. Metres. */
const FRONT = { hips: 0.22, stone: [0.2, 0.14, 0.27] } as const
/** Level enough: the most that the surface may differ this far around the hips, metres, and how upright its normal has to be. */
const EVEN = { aside: 0.12, along: 0.07, differs: 0.075, upright: 0.86 } as const
/** The front face of a stone says where the legs point, if it looks toward the player give or take so many radians. */
const FACES = 0.8
/**
 * Boots: the ankles are so far `ahead` of the hips and no further than `most`, with room for `heel` and `calf` in front of the seat, and no
 * further away than a leg reaches that is not quite straight. The knees of somebody who sits low are up, and the boots further away: by so
 * much for every metre below `usual`. Metres.
 */
const LEGS = { ahead: 0.42, most: 0.6, heel: BOOT_SIZE.heel + 0.025, calf: 0.075, reach: 0.785, usual: 0.5, perMetre: 0.25, apart: 0.12 } as const
/** The point between the boots is this far ahead of the ankles, metres. */
const ANKLES_BEHIND = 0.05
/** Seats higher than `from` above the ground leave the boots hanging, so far below them, if nothing is in the way of the shins: metres. */
const HANGING = { from: 0.55, soles: 0.44, front: 0.35, clear: 0.05 } as const
/** The ground for the boots is looked for this far above and below the feet of the player, metres. */
const GROUND = { up: 0.36, down: 0.6 } as const
/** No further than this from where the player stands to the boots of a sitter, metres. */
const REACH = 0.95
/** Room for the upper body, seen from the hips, and for the head on its way. A look goes from the chest of somebody who stands to the waist of a sitter. Metres. */
const ROOM = { radius: 0.16, height: 0.84, above: 0.03, head: 0.15, chest: 1, waist: 0.35 } as const
/** Shares of the way down at which the head must have room. */
const ON_THE_WAY = [0.3, 0.65] as const
/** The boots of somebody on an edge first stand right behind it, with the point between them so far away from it, metres. */
const BEFORE_EDGE = 0.16
/**
 * Whoever sits down where they stand: the seat is no higher or lower than this, seen from their feet, and on the ground no steeper to the side
 * nor to the front, as differences over the lengths of `EVEN`. The hips go down a little behind the feet. Metres.
 */
const HERE = { differs: 0.13, across: 0.045, along: 0.05, behind: 0.15 } as const
/** Wood that lies this much lower than the feet is not part of the floor that they stand on, metres. */
const BEARER = 0.06
/** On the ground the boots may be a little higher than the seat, metres: no bank is quite level. */
const LOWEST = -0.05
/** Nobody sits with a rail, a post or a stem in front of the chest: a round room, so far ahead of the hips and above the seat, metres. */
const VIEW = { ahead: 0.3, above: 0.65, half: 0.3, radius: 0.19 } as const
/** On a stair the next step is right behind the hips: the room for the back begins above it, so far above them, metres. */
const ABOVE_STEP = 0.14
/** What moves slower than this lies still, m/s and radians per second. */
const STILL = 0.04
const DOWN = vec3(0, -1, 0)
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

/**
 * Where somebody could sit, before anybody has asked whether there is room: the hips above `at`, and the legs toward `out`. The collider of
 * a stump is round on top, which is not to be seen: `dome` is its radius, metres, and 0 for everything else.
 */
interface Place { readonly at: Vec3; readonly out: Vec3; readonly dome: number }
/** Whether the ground is a place to sit down on, for somebody there who looks this way: beside water it is. */
export type Bank = (at: Vec3, out: Vec3) => boolean
/** What the search cannot know by itself. `suits`: whether they would take this seat. If not it goes on: another one may be dry. */
export interface Wishes { readonly bank?: Bank; readonly suits?: (seat: Seat) => boolean }

const level = ({ x, z }: Vec3): Vec3 => normalize(vec3(x, 0, z))
const isSame = (a: Owner, b: Owner): boolean => a.type === b.type && (a.type !== 'item' || (b.type === 'item' && a.id === b.id))

/** What does not move and carries somebody. A tree does not: it stands. */
const carries = (world: PhysicsWorld, owner: Owner): boolean => {
  if (owner.type !== 'item') return owner.type === 'wood' || owner.type === 'stone' || owner.type === 'planks'
  const item = world.items.get(owner.id)
  if (!item || (item.kind !== 'log' && item.kind !== 'rock') || world.isTaken(owner.id)) return false
  const { body, kind, mass } = item
  // What mud holds in its place is the best bench of all.
  const isFirm = mass >= FIRM[kind] && body.isDynamic() && (body.isSleeping() || (length(body.linvel()) < STILL && length(body.angvel()) < STILL))
  return body.isEnabled() && (world.isFast(item) || isFirm)
}

/** The search for one seat. */
class Search {
  constructor(private readonly world: PhysicsWorld, private readonly feet: Vec3, private readonly iceAt: Carrying, private readonly wishes: Wishes) {}

  /** The highest thing at a place that is no higher than a seat may be. */
  private topAt({ x, z }: Vec3, down: number = HEIGHT.most): RayHit | null {
    return this.world.castRay(vec3(x, this.feet.y + HEIGHT.most + INSIDE, z), DOWN, down + INSIDE, FILTER.boots)
  }

  /** The nearest seat in this direction. Nobody climbs over a wall or past a tree to sit down behind it. */
  toward(yaw: number, distances: readonly number[]): Seat | null {
    for (const distance of distances) {
      const hit = this.topAt(add(this.feet, scale(aheadOf(yaw), distance)))
      if (!hit || hit.owner.type === 'ground') continue
      if (hit.distance < INSIDE) return null
      // Mud at the foot of a log is stepped over. Whether a wall of it is in the way shows when there has to be room for the legs.
      if (hit.owner.type === 'mud') continue
      if (!carries(this.world, hit.owner)) return null
      const seat = this.on(hit)
      if (seat) return seat
    }
    return null
  }

  /** Where the player stands: across the trunk below them, or on an edge ahead with the legs over it. A footbridge, a step and a flat stone have one. */
  below(yaw: number): Seat | null {
    // Not the bearer that shows between two poles of a deck.
    const [hit, ahead] = [this.floorAt(this.feet), aheadOf(yaw)]
    if (hit?.segment && hit.segment.radius >= WOOD.thin) {
      const [place] = this.onWood(hit.point, hit.segment, ahead)
      const isAhead = place && place.dome === 0 && Math.abs(turnBetween(yaw, Math.atan2(-place.out.x, -place.out.z))) < FACES
      const seat = isAhead ? this.here(place, this.feet) : null
      return seat && { ...seat, hangs: true }
    }
    const ledge = ledgeAhead((x, z) => this.floorHeightAt(x, z), this.feet, yaw)
    if (!ledge) return null
    const { at, out } = ledge
    for (const behind of FRONT.stone) {
      const seat = this.here({ at: sub(at, scale(out, behind)), out, dome: 0 }, sub(at, scale(out, BEFORE_EDGE)))
      // The legs go over the edge together with the body, whether or not they reach the ground there.
      if (seat) return { ...seat, hangs: true }
    }
    return null
  }

  /** On the ground itself. */
  onGround(yaw: number): Seat | null {
    const out = aheadOf(yaw)
    const seat = this.here({ at: sub(this.feet, scale(out, HERE.behind)), out, dome: 0 }, this.feet)
    // Nobody sits down in the middle of a floor or of a stone.
    return seat?.onGround ? seat : null
  }

  /** The bearers of a deck stick out below its last pole, too high up to be a drop. They are no floor to go on, so the edge is above them. */
  private floorHeightAt(x: number, z: number): number | null {
    const hit = this.topAt(vec3(x, 0, z), HEIGHT.most + 2 * HERE.differs)
    return !hit || (hit.owner.type === 'wood' && hit.point.y < this.feet.y - BEARER) ? null : hit.point.y
  }

  /** The highest thing around a place, so that no gap between two poles counts. */
  private floorAt(at: Vec3): RayHit | null {
    return aroundPlace(at, (x, z) => this.topAt(vec3(x, 0, z), HEIGHT.most + 2 * HERE.differs))
      .reduce((highest, hit) => (hit && (!highest || hit.point.y > highest.point.y) ? hit : highest), null)
  }

  /** `before`: where the boots stand until the hips are down. */
  private here({ at, out }: Place, before: Vec3): Seat | null {
    const hit = this.floorAt(at)
    if (!hit || Math.abs(hit.point.y - this.feet.y) > HERE.differs) return null
    const onGround = hit.owner.type === 'ground'
    // Ice is no ground, and what lies below it no seat.
    if (onGround ? this.iceAt(at.x, at.z, true) !== null : !carries(this.world, hit.owner)) return null
    const top = vec3(at.x, hit.point.y, at.z)
    if (!this.isLevel(top, out, onGround ? HERE : { across: EVEN.differs, along: EVEN.differs }) || (onGround && !this.wishes.bank?.(top, out))) return null
    const boots = this.bootsFor(top, out, onGround ? LOWEST : this.lowestOn(hit.owner))
    if (!boots) return null
    const seat: Seat = {
      from: this.feet, before: vec3(before.x, top.y, before.z), ...boots, top, yaw: Math.atan2(-out.x, -out.z), item: hit.owner.type === 'item' ? hit.owner.id : null, onGround,
    }
    return this.isWanted(seat) && this.hasRoom(seat, 0, hit.owner.type === 'stone' ? ABOVE_STEP : ROOM.above) && this.hasView(seat) ? seat : null
  }

  /** Whether it goes on at this height all around the hips, no further up or down than these, metres. */
  private isLevel(top: Vec3, out: Vec3, { across, along }: { readonly across: number; readonly along: number }): boolean {
    const right = vec3(-out.z, 0, out.x)
    return ([[right, EVEN.aside, across], [right, -EVEN.aside, across], [out, EVEN.along, along], [out, -EVEN.along, along]] as const).every(([way, by, differs]) => {
      const there = this.floorAt(add(top, scale(way, by)))
      return there !== null && Math.abs(there.point.y - top.y) < differs
    })
  }

  private hasView({ top, yaw }: Seat): boolean {
    const at = add(top, add(scale(aheadOf(yaw), VIEW.ahead), vec3(0, VIEW.above, 0)))
    return this.world.rapier.intersectionWithShape(at, quatFromYaw(yaw), new RAPIER.Cylinder(VIEW.half, VIEW.radius), undefined, FILTER.world) === null
  }

  private on(hit: RayHit): Seat | null {
    for (const place of this.placesOn(hit)) {
      const seat = this.sitting(place, hit.owner)
      if (seat) return seat
    }
    return null
  }

  private placesOn(hit: RayHit): readonly Place[] {
    const piece = hit.segment ?? this.pieceOfLog(hit)
    if (piece) return this.onWood(hit.point, piece)
    return this.onStone(hit)
  }

  private pieceOfLog({ owner, point }: RayHit): Segment | null {
    const item = owner.type === 'item' ? this.world.items.get(owner.id)! : null
    const solid = item && solidOf(item)
    if (solid?.kind !== 'capsules') return null
    const from = (piece: Segment): number => length(sub(point, nearestOn(piece, point))) - piece.radius
    return solid.segments.reduce((best, piece) => (from(piece) < from(best) ? piece : best))
  }

  /** `toward`: roughly where the legs should point. */
  private onWood(point: Vec3, piece: Segment, toward: Vec3 = sub(this.feet, point)): readonly Place[] {
    const { a, b, radius } = piece
    const axis = normalize(sub(b, a))
    if (Math.abs(axis.y) > WOOD.upright) {
      const [end, out] = [a.y > b.y ? a : b, level(toward)]
      return radius < WOOD.stump ? [] : [{ at: add(end, scale(out, Math.max(0, radius - FRONT.hips))), out, dome: radius }]
    }
    if (radius < WOOD.thin || Math.abs(axis.y) > WOOD.steep) return []
    const across = level(vec3(-axis.z, 0, axis.x))
    const out = dot(across, toward) < 0 ? scale(across, -1) : across
    // On thick wood in front of its middle: further there it falls off too steeply.
    return [{ at: add(nearestOn(piece, point), scale(out, clamp(radius - FRONT.hips, 0, radius / 2))), out, dome: 0 }]
  }

  /** On the edge of a stone that looks toward the player. */
  private onStone({ point, owner }: RayHit): readonly Place[] {
    const here = level(sub(this.feet, point))
    const face = this.front(point, here, (this.feet.y + point.y) / 2, 1)
    const wall = face && isSame(face.owner, owner) && Math.hypot(face.normal.x, face.normal.z) > 0.5 ? level(face.normal) : null
    const out = wall && dot(wall, here) > Math.cos(FACES) ? wall : here
    const edge = this.front(point, out, point.y - EVEN.differs, 1)
    if (!edge) return []
    return FRONT.stone.map((behind) => ({ at: sub(edge.point, scale(out, behind)), out, dome: 0 }))
  }

  /** What somebody meets who comes from the front toward a place, at this height. */
  private front(at: Vec3, out: Vec3, y: number, from: number): RayHit | null {
    return this.world.castRay(add(vec3(at.x, y, at.z), scale(out, from)), scale(out, -1), from, FILTER.boots)
  }
  /** How far ahead of a place something is in the way of the legs at this height, metres. All of the way for a leg that would begin inside something. */
  private frontOf(at: Vec3, out: Vec3, y: number, from: number): number {
    const right = vec3(-out.z, 0, out.x)
    return Math.max(...[-LEGS.apart, LEGS.apart].map((aside) => {
      const hit = this.front(add(at, scale(right, aside)), out, y, from)
      return hit ? from - hit.distance : 0
    }))
  }

  private sitting({ at, out, dome }: Place, owner: Owner): Seat | null {
    const hit = this.topAt(at, HEIGHT.most + GROUND.down)
    if (!hit || !isSame(hit.owner, owner) || (dome === 0 && !this.isEven(hit, out))) return null
    const top = dome > 0 ? at : hit.point
    const boots = this.bootsFor(top, out, this.lowestOn(owner))
    if (!boots) return null
    const seat: Seat = { from: this.feet, before: null, ...boots, top, yaw: Math.atan2(-out.x, -out.z), item: owner.type === 'item' ? owner.id : null, onGround: false }
    // Looking for room takes much longer than asking them, and beside a log in a pond every ray finds a seat that is wet.
    return this.isWanted(seat) && this.hasRoom(seat, dome) ? seat : null
  }

  private isWanted(seat: Seat): boolean { return this.wishes.suits?.(seat) ?? true }

  /** How high above the boots a seat on this has to be, metres. */
  private lowestOn(owner: Owner): number {
    return owner.type === 'stone' || (owner.type === 'item' && this.world.items.get(owner.id)?.kind === 'rock') ? HEIGHT.stone : HEIGHT.least
  }

  private isEven({ point, normal }: RayHit, out: Vec3): boolean {
    if (normal.y < EVEN.upright) return false
    const right = vec3(-out.z, 0, out.x)
    return [scale(right, EVEN.aside), scale(right, -EVEN.aside), scale(out, EVEN.along), scale(out, -EVEN.along)].every((by) => {
      const there = this.topAt(add(point, by))
      return there !== null && there.owner.type !== 'ground' && Math.abs(there.point.y - point.y) < EVEN.differs
    })
  }

  /** The ground for a boot, or null if it is far below, or too high. Ice that carries a walker carries boots as well: no ray knows of it. */
  private groundAt({ x, z }: Vec3): number | null {
    const heights = aroundPlace({ x, z }, (px, pz) => this.world.castRay(vec3(px, this.feet.y + GROUND.up, pz), DOWN, GROUND.up + GROUND.down, FILTER.boots)?.point.y ?? -Infinity)
    const highest = Math.max(...heights)
    const solid = highest > -Infinity ? highest : null
    const ice = this.iceAt(x, z, true)
    // Below a footbridge it is as far away as the ground there, and the legs hang.
    const isInReach = ice !== null && ice - this.feet.y < GROUND.up && this.feet.y - ice < GROUND.down
    return isInReach && ice > (solid ?? -Infinity) ? ice : solid
  }

  private bootsFor(top: Vec3, out: Vec3, lowest: number): Pick<Seat, 'boots' | 'hangs'> | null {
    const placed = (ahead: number, y: number): Vec3 => add(vec3(top.x, y, top.z), scale(out, ahead + ANKLES_BEHIND))
    const ground = this.groundAt(placed(LEGS.ahead, 0))
    const height = ground === null ? Infinity : top.y - ground
    if (height < lowest || (ground !== null && height > HEIGHT.most)) return null
    if (ground !== null && height < HANGING.from) {
      const front = Math.max(this.frontOf(top, out, ground + BODY.ankle, LEGS.most + BOOT_SIZE.tip) + LEGS.heel, this.frontOf(top, out, ground + height * 0.6, LEGS.most) + LEGS.calf)
      const ahead = Math.max(LEGS.ahead + Math.max(0, LEGS.usual - height) * LEGS.perMetre, front)
      // Beside the foot of a stone the ground may be lower than on it.
      const there = this.groundAt(placed(ahead, 0))
      if (ahead <= LEGS.most && there !== null && Math.hypot(ahead, top.y - there + HIPS_ABOVE - BODY.ankle) < LEGS.reach) return { boots: placed(ahead, there), hangs: false }
    }
    if (height < HANGING.soles + HANGING.clear) return null
    const isFree = [0.12, 0.3, HANGING.soles - BODY.ankle].every((below) => this.frontOf(top, out, top.y - below, LEGS.ahead + BOOT_SIZE.tip) < HANGING.front)
    return isFree ? { boots: placed(LEGS.ahead, top.y - HANGING.soles), hangs: true } : null
  }

  /** `above`: from the hips up to where the room for the back begins, metres. */
  private hasRoom(seat: Seat, dome: number, above: number = ROOM.above): boolean {
    const { from, boots, top, yaw } = seat
    if (Math.hypot(boots.x - from.x, boots.z - from.z) > REACH || limitToRange(boots.x, boots.z).limited) return false
    const [hips, out, chest] = [add(top, vec3(0, HIPS_ABOVE, 0)), aheadOf(yaw), add(from, vec3(0, ROOM.chest, 0))]
    // Nothing on the lap, and nothing between the player and the seat.
    if (this.world.castRay(add(hips, scale(out, LEGS.ahead)), scale(out, -1), LEGS.ahead - Math.max(dome, ROOM.radius), FILTER.world)) return false
    const way = sub(add(hips, vec3(0, ROOM.waist, 0)), chest)
    if (this.world.castRay(chest, normalize(way), length(way), FILTER.boots)) return false
    const body = new RAPIER.Capsule((ROOM.height - above) / 2 - ROOM.radius, ROOM.radius)
    if (this.touches(body, add(hips, vec3(0, (ROOM.height + above) / 2, 0)), top, dome)) return false
    const head = new RAPIER.Ball(ROOM.head)
    return ON_THE_WAY.every((share) => !this.touches(head, eyesDuring(seat, share), top, dome))
  }

  /** Whether something is in this shape, other than the end of a stump that is not to be seen. */
  private touches(shape: RAPIER.Shape, at: Vec3, top: Vec3, dome: number): boolean {
    const counts = (collider: RAPIER.Collider): boolean => { const { x, z } = collider.translation(); return Math.hypot(x - top.x, z - top.z) > dome }
    return this.world.rapier.intersectionWithShape(at, LEVEL, shape, undefined, FILTER.world, undefined, undefined, dome > 0 ? counts : undefined) !== null
  }
}

const nearestOn = ({ a, b }: Segment, point: Vec3): Vec3 => {
  const along = sub(b, a)
  return lerp3(a, b, clamp01(dot(sub(point, a), along) / Math.max(1e-9, dot(along, along))))
}

/**
 * A place to sit down on within reach of somebody who stands there and looks this way, or null. What they see goes first, then the edge that
 * they stand on, what is right behind them, and last of all the ground. `iceAt`: the ice that carries them.
 */
export const findSeat = (world: PhysicsWorld, feet: Vec3, yaw: number, iceAt: Carrying = () => null, wishes: Wishes = {}): Seat | null => {
  const search = new Search(world, feet, iceAt, wishes)
  const first = (around: number, distances: readonly number[]): Seat | null =>
    PROBES.aside.reduce<Seat | null>((found, aside) => found ?? search.toward(around + aside, distances), null)
  return first(yaw, PROBES.ahead) ?? search.below(yaw) ?? first(yaw + Math.PI, PROBES.behind) ?? search.onGround(yaw)
}
