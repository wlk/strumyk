import { clamp01, ease, quatFromAxis, quatInverse, quatMultiply, rotate, scale, vec3, type Quat, type Vec3 } from '../../core/math'
import { between, createRandom, type Random } from '../../core/random'
import { SHOVEL } from '../../world/itemShapes'
import { NUMBERS } from './clodNumbers'

/** Where a shovel is. */
export interface BladeAt { readonly position: Vec3; readonly rotation: Quat }
/** Seconds since the last picture, the backpack of whoever holds the shovel, and how high the ground or anything on it is. */
export interface Around { readonly dt: number; readonly bag: Vec3; readonly floorAt: (x: number, z: number) => number }

/** The pile on a full blade: its middle and how far it reaches along the shovel, across it and up, metres. */
const PILE = { middle: (SHOVEL.neck + SHOVEL.tip) / 2, along: 0.155, across: 0.105, up: 0.085 } as const
/** It consists of large pieces inside, clods all over it, and crumbs that trickle off as soon as the blade moves. How many, and their radii, metres. */
const INSIDE = { at: [-0.07, 0, 0.07], radii: vec3(0.062, 0.034, 0.07), up: 0.055 } as const
const CLODS = { count: 40, radius: [0.011, 0.036], small: 1.4, inward: 0.72 } as const
const CRUMBS = { count: 20, radius: [0.003, 0.01], within: 0.55 } as const
/** The steel is bent by this much to one side, metres, and bumps make a clod so much larger than its radii: nothing sticks out of the back of the blade. */
const STEEL = { bent: 0.013, bumps: 1.15 } as const
/** Soil at the tip goes first: so much of the order is chance. */
const CHANCE = 0.35
/** Breaking loose, the pile grows from this share of its size, and so fast, per second. */
const GROWS = { from: 0.45, rate: 18 } as const
/** Above this lean of the blade to one side soil slides off to the ground, below it somebody tosses it into the bag. */
const TURNED = 0.3
/** Soil takes this share of the speed of the blade along, slides so fast, m/s, and tumbles, radians per second. */
const LEAVING = { share: 0.7, fastest: 2.5, slides: 0.55, astray: 0.12, tumbles: 7 } as const
/** On its way into the bag, seconds. */
const TOSSED = 0.24
const GRAVITY = 9.81
/** Once it has landed, the ground takes it up within this time, seconds. Until then it lies in it by this share of its size. */
const LANDED = { seconds: 0.13, sunk: 0.3 } as const
/** A stop of the picture is no reason to fly through the ground, seconds. */
const LONGEST = 0.05
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

/** A clod in the picture. `id` stays the same as long as it is on the blade, and as long as it flies. `piece`: its number in the pile. */
export interface Clod { readonly id: number; readonly isLoose: boolean; readonly at: Vec3; readonly turn: Quat; readonly radii: Vec3; readonly ochre: number; readonly piece: number }

/** One clod of the pile, seen from a shovel whose loaded side is up. `leaves`: the share of the load that goes before it, or `trickles`: seconds after loading. */
interface Piece { readonly at: Vec3; readonly turn: Quat; readonly radii: Vec3; readonly leaves: number; readonly trickles: number }

const turned = (random: Random, tip: number): Quat =>
  quatMultiply(quatFromAxis(vec3(0, 1, 0), random() * 6.28), quatFromAxis(vec3(1, 0, 0), between(random, -tip, tip)))
/** Not one of them is round. */
const uneven = (random: Random, radius: number): Vec3 => vec3(radius * between(random, 0.85, 1.3), radius * between(random, 0.65, 1), radius * between(random, 0.8, 1.15))

/** On the steel, and not through it: clods at the edge of the pile, where it is low, are smaller. */
const resting = ({ at, turn, radii, ...rest }: Piece): Piece => {
  const up = rotate(quatInverse(turn), vec3(0, 1, 0))
  const high = Math.hypot(up.x * radii.x, up.y * radii.y, up.z * radii.z) * STEEL.bumps
  return { ...rest, at, turn, radii: scale(radii, Math.min(1, Math.max(0, at.y - STEEL.bent) / high)) }
}

const makePile = (): readonly Piece[] => {
  const random = createRandom(4711)
  const inside = INSIDE.at.map((x) => ({ at: vec3(PILE.middle + x, INSIDE.up, between(random, -0.012, 0.012)), turn: turned(random, 0.15), radii: INSIDE.radii }))
  const outside = Array.from({ length: CLODS.count }, (_, n) => {
    const far = Math.sqrt((n + 0.5) / CLODS.count)
    const [x, z] = [Math.cos(n * GOLDEN) * far, Math.sin(n * GOLDEN) * far]
    const up = PILE.up * Math.sqrt(1 - far * far * 0.92) * between(random, CLODS.inward, 1.1)
    const radius = CLODS.radius[0] + (CLODS.radius[1] - CLODS.radius[0]) * random() ** CLODS.small
    return { at: vec3(PILE.middle + x * PILE.along, up, z * PILE.across), turn: turned(random, 3), radii: uneven(random, radius) }
  })
  const early = (x: number): number => 0.5 - (x - PILE.middle) / PILE.along / 2 + between(random, -CHANCE, CHANCE)
  const order = [...inside, ...outside].map((piece) => ({ piece, early: early(piece.at.x) })).sort((a, b) => a.early - b.early)
  const crumbs = Array.from({ length: CRUMBS.count }, (): Piece => {
    const [way, far] = [random() * 6.28, between(random, 0.7, 1.05)]
    return {
      at: vec3(PILE.middle + Math.cos(way) * far * PILE.along, 0.02, Math.sin(way) * far * PILE.across), turn: turned(random, 3),
      radii: uneven(random, between(random, ...CRUMBS.radius)), leaves: 1, trickles: 0.08 + random() * CRUMBS.within,
    }
  })
  return [...order.map(({ piece }, n) => ({ ...piece, leaves: (n + 0.5) / order.length, trickles: Infinity })), ...crumbs].map(resting)
}
const PIECES = makePile()
/** Another number for each piece, 0..1, and all of them spread evenly. */
const someOf = (piece: number): number => (piece * 0.618) % 1
/** So many clods can be in the air besides those on the blade: two loads. */
const IN_THE_AIR = PIECES.length * 2
/** Clods of one shovel, at most. */
export const MOST = PIECES.length + IN_THE_AIR

/** A clod that has left the blade. Changed in place: it moves in every picture. */
interface Flying {
  id: number
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  readonly turn: { x: number; y: number; z: number; w: number }
  readonly spin: Vec3
  radii: Vec3
  ochre: number
  piece: number
  /** Seconds until it is in the bag. */
  tossed: number
  /** Seconds until nothing is left to be seen of it. `Infinity` until it lands. */
  left: number
}

/** It turns on by its spin, in place. */
const tumble = ({ turn, spin }: Flying, seconds: number): void => {
  const speed = Math.hypot(spin.x, spin.y, spin.z)
  if (speed === 0) return
  const sin = Math.sin((speed * seconds) / 2) / speed
  const w = Math.cos((speed * seconds) / 2)
  const x = spin.x * sin
  const y = spin.y * sin
  const z = spin.z * sin
  const { x: tx, y: ty, z: tz, w: tw } = turn
  turn.x = w * tx + x * tw + y * tz - z * ty
  turn.y = w * ty - x * tz + y * tw + z * tx
  turn.z = w * tz + x * ty - y * tx + z * tw
  turn.w = w * tw - x * tx - y * ty - z * tz
}

/** The axes of a shovel whose loaded side is up, and where it is. */
interface Frame { readonly at: Vec3; readonly turn: Quat; readonly x: Vec3; readonly y: Vec3; readonly z: Vec3 }
const HALF_TURN = quatFromAxis(vec3(1, 0, 0), Math.PI)
const NOT_TURNED: Quat = { x: 0, y: 0, z: 0, w: 1 }
const frameOf = ({ position, rotation }: BladeAt, isUpsideDown: boolean): Frame => {
  const turn = isUpsideDown ? quatMultiply(rotation, HALF_TURN) : rotation
  return { at: position, turn, x: rotate(turn, vec3(1, 0, 0)), y: rotate(turn, vec3(0, 1, 0)), z: rotate(turn, vec3(0, 0, 1)) }
}
const placeIn = ({ at, x, y, z }: Frame, p: Vec3, size: number): Vec3 => {
  const [a, b, c] = [PILE.middle + (p.x - PILE.middle) * size, p.y * size, p.z * size]
  return vec3(at.x + x.x * a + y.x * b + z.x * c, at.y + x.y * a + y.y * b + z.y * c, at.z + x.z * a + y.z * b + z.z * c)
}

// These write rows for the graphics card, for every clod in every picture. So they make no new objects.
/** Which clod it is and how large, in the row that begins at `row`. */
const writeSize = (into: Float32Array, row: number, piece: number, radii: Vec3, size: number, ochre: number): void => {
  into[row + 3] = someOf(piece)
  into[row + 8] = radii.x * size
  into[row + 9] = radii.y * size
  into[row + 10] = radii.z * size
  into[row + 11] = ochre
}
/** The same as `quatMultiply`. */
const writeTurn = (into: Float32Array, row: number, a: Quat, b: Quat): void => {
  into[row + 4] = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y
  into[row + 5] = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x
  into[row + 6] = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w
  into[row + 7] = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
}
/** The same as `placeIn`. */
const writePlace = (into: Float32Array, row: number, { at, x, y, z }: Frame, p: Vec3, size: number): void => {
  const a = PILE.middle + (p.x - PILE.middle) * size
  const b = p.y * size
  const c = p.z * size
  into[row] = at.x + x.x * a + y.x * b + z.x * c
  into[row + 1] = at.y + x.y * a + y.y * b + z.y * c
  into[row + 2] = at.z + x.z * a + y.z * b + z.z * c
}

/** The soil on the blade of one shovel, and what has just left it: to the ground, or into the bag. */
export class BladeSoil {
  /** The most that lay on the blade since it was empty, 0..1. */
  private full = 0
  private size = 0
  private isUpsideDown = false
  private ochre = 0
  private loaded = 0
  /** Decided for all of a load by how the blade is held when the first clod leaves. */
  private isTossed: boolean | null = null
  private readonly isOn = PIECES.map(() => false)
  private frame: Frame | null = null
  private before: Frame | null = null
  private flying: Flying[] = []
  private number = 0

  /** `random`: the same for all loads of a picture, or every one of them would fall apart in the same way. */
  constructor(private readonly random: Random = createRandom(815)) {}

  /**
   * The next picture. `amount`: how much lies on the blade, 0..1, and `ochre`: how much of that is yellow earth from below. Without
   * a shovel whatever lay on it falls down.
   */
  update(blade: BladeAt | null, amount: number, ochre: number, around: Around): void {
    if (this.flying.length > 0) this.flying = this.flying.filter((clod) => this.fly(clod, around))
    const now = blade ? amount : 0
    if (blade && this.full === 0 && now > 0) this.fill(blade, ochre)
    this.full = Math.max(this.full, now)
    if (this.full === 0) return
    if (blade) this.frame = frameOf(blade, this.isUpsideDown)
    this.size += (Math.cbrt(this.full) - this.size) * ease(GROWS.rate, around.dt)
    this.loaded += around.dt
    const gone = 1 - now / this.full
    PIECES.forEach(({ leaves, trickles }, n) => { if (this.isOn[n] && (gone >= 1 || leaves < gone || trickles < this.loaded)) this.leave(n, around) })
    this.before = this.frame
    if (now <= 0) this.full = 0
  }

  private fill(blade: BladeAt, ochre: number): void {
    this.isUpsideDown = rotate(blade.rotation, vec3(0, 1, 0)).y < 0
    this.ochre = ochre
    this.size = GROWS.from
    this.loaded = 0
    this.isTossed = this.before = null
    this.isOn.fill(true)
  }

  private leave(n: number, { dt, bag }: Around): void {
    const { frame, before, random } = this
    this.isOn[n] = false
    if (!frame) return
    const piece = PIECES[n]!
    const at = placeIn(frame, piece.at, this.size)
    const astray = (): number => between(random, -LEAVING.astray, LEAVING.astray)
    // A crumb that trickles off goes down, wherever the rest will go.
    const isCrumb = piece.trickles < Infinity
    if (!isCrumb) this.isTossed ??= Math.abs(frame.z.y) < TURNED
    const isTossed = this.isTossed === true && !isCrumb
    const speed = isTossed ? this.tossTo(at, bag) : this.slideFrom(frame, before && placeIn(before, piece.at, this.size), at, dt)
    const some = (): number => between(random, -LEAVING.tumbles, LEAVING.tumbles)
    if (this.flying.length >= IN_THE_AIR) this.flying.shift()
    this.flying.push({
      id: ++this.number, x: at.x, y: at.y, z: at.z, vx: speed.x + astray(), vy: speed.y + astray(), vz: speed.z + astray(), turn: quatMultiply(frame.turn, piece.turn),
      spin: vec3(some(), some(), some()), radii: this.radiiOf(piece), ochre: this.ochreOf(n), piece: n, tossed: isTossed ? TOSSED : Infinity, left: Infinity,
    })
  }

  private tossTo(from: Vec3, bag: Vec3): Vec3 {
    return vec3((bag.x - from.x) / TOSSED, (bag.y - from.y) / TOSSED + (GRAVITY * TOSSED) / 2, (bag.z - from.z) / TOSSED)
  }
  /** Down the blade, with some of its speed. */
  private slideFrom({ y }: Frame, before: Vec3 | null, at: Vec3, dt: number): Vec3 {
    const [vx, vy, vz] = before && dt > 0 ? [(at.x - before.x) / dt, (at.y - before.y) / dt, (at.z - before.z) / dt] : [0, 0, 0]
    const share = LEAVING.share * Math.min(1, LEAVING.fastest / Math.max(1e-6, Math.hypot(vx, vy, vz)))
    return vec3(vx * share + y.y * y.x * LEAVING.slides, vy * share + (y.y * y.y - 1) * LEAVING.slides, vz * share + y.y * y.z * LEAVING.slides)
  }

  /** Returns whether something of it is still there. */
  private fly(clod: Flying, { dt, floorAt }: Around): boolean {
    if (clod.left < Infinity) return (clod.left -= dt) > 0
    if ((clod.tossed -= dt) <= 0) return false
    const step = Math.min(dt, LONGEST)
    clod.x += clod.vx * step
    clod.y += clod.vy * step - (GRAVITY * step * step) / 2
    clod.z += clod.vz * step
    clod.vy -= GRAVITY * step
    tumble(clod, step)
    const floor = floorAt(clod.x, clod.z) - clod.radii.y * LANDED.sunk
    // Whatever flies into the bag passes over the ground, and over wood.
    if (clod.tossed < Infinity || clod.y > floor) return true
    clod.y = floor
    clod.left = LANDED.seconds
    return true
  }

  private radiiOf({ radii }: Piece): Vec3 { return vec3(radii.x * this.size, radii.y * this.size, radii.z * this.size) }
  /** Dark earth and yellow one are mixed clod by clod. */
  private ochreOf(n: number): number { return someOf(n) < this.ochre ? 1 : 0 }

  /** All clods as they are in this picture, for the tests. The picture itself is made by `write`. */
  get clods(): readonly Clod[] {
    const { frame } = this
    const on = frame === null || this.full === 0 ? [] : PIECES.flatMap((piece, n): readonly Clod[] => (this.isOn[n]
      ? [{ id: -1 - n, isLoose: false, at: placeIn(frame, piece.at, this.size), turn: quatMultiply(frame.turn, piece.turn), radii: this.radiiOf(piece), ochre: this.ochreOf(n), piece: n }] : []))
    return [...on, ...this.flying.map(({ id, x, y, z, turn, radii, ochre, piece, left }): Clod => {
      const share = clamp01(left / LANDED.seconds)
      return { id, isLoose: true, at: vec3(x, y, z), turn: { ...turn }, radii: vec3(radii.x * share, radii.y * share, radii.z * share), ochre, piece }
    })]
  }

  /** The same as numbers for the graphics card, from the clod `from` on. Returns how many there are. */
  write(into: Float32Array, from: number): number {
    const { frame } = this
    let row = from * NUMBERS
    if (frame && this.full > 0) for (let n = 0; n < PIECES.length; n++) {
      if (!this.isOn[n]) continue
      const piece = PIECES[n]!
      writePlace(into, row, frame, piece.at, this.size)
      writeTurn(into, row, frame.turn, piece.turn)
      writeSize(into, row, n, piece.radii, this.size, this.ochreOf(n))
      row += NUMBERS
    }
    for (const clod of this.flying) {
      into[row] = clod.x
      into[row + 1] = clod.y
      into[row + 2] = clod.z
      writeTurn(into, row, NOT_TURNED, clod.turn)
      writeSize(into, row, clod.piece, clod.radii, clamp01(clod.left / LANDED.seconds), clod.ochre)
      row += NUMBERS
    }
    return row / NUMBERS - from
  }

  /** Nothing of it is left in the picture. */
  get isGone(): boolean { return this.full === 0 && this.flying.length === 0 }
}
