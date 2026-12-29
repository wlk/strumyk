import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp, cross, length, normalize, scale, sub, turnBetween, vec3, type Vec3 } from '../../core/math'
import { FILTER, type PhysicsWorld, type Segment } from '../../physics/physicsWorld'

/** How far the picture reaches to its sides, and up and down: tangents of half its angles. */
export interface Lens { readonly across: number; readonly up: number }
/** Whoever is looked at from above. */
export interface Subject {
  /** Where the camera comes from: their eyes. */
  readonly eye: Vec3
  readonly feet: Vec3
  /** The way they look, radians. */
  readonly yaw: number
  /** Places that they changed: these should be in the picture as well. */
  readonly works: readonly Vec3[]
}
/** What can be in the way of the camera, and of what it is to see. */
export interface Obstacles { readonly physics: PhysicsWorld; readonly groundAt: (x: number, z: number) => number }

/** Where the camera hangs over a place, and how far it may swing around that. */
export interface Perch {
  /** What is in the middle of the picture, and how far that reaches around it, metres. */
  readonly middle: Vec3
  readonly reach: number
  readonly distance: number
  /** How far down it looks, radians. */
  readonly tilt: number
  /** The way it looks, radians. */
  readonly yaw: number
  /** It may turn by so much to the left and to the right, radians. */
  readonly room: { readonly left: number; readonly right: number }
}
type Place = Omit<Perch, 'room'>

/** Camera angles that are tried, the best first: radians below the level, shares of the distance that shows everything, and the ways around. */
const TILTS = [0.98, 1.14, 0.82] as const
const DISTANCES = [1, 0.84] as const
const TURNS = 24
/** Metres around the middle that the picture shows at least and at most, and from how far away. The middle gives way to what was changed by no more than `aside`. */
const FRAME = { least: 5.8, most: 14, margin: 1.2, aside: 7, near: 8.4, far: 20 } as const
/** Of all that was changed around there the picture leaves out this share that lies furthest away. */
const LEFT_OUT = 0.1
/** Free room around the camera, and above the ground, metres. */
const ROOM = { around: 0.8, above: 4 } as const
/** Wood that is thinner than this hides nobody, and the camera brushes past it, metres from its middle. */
const THIN = 0.035
/** Around the way of the camera nothing stands so close, metres. It is looked at in so many pieces, from this share of it on: before that it is still at the head. */
const WAY = { aside: 0.22, pieces: 9, from: 0.03 } as const
/** The way leads up first, to this share of the height, before it turns back. */
const LEAD = 0.24
/** What of the body has to be in sight: places above the feet and beside its middle, metres. The rays end so far before them: the seat hides nobody. */
const BODY = { places: [[1.25, 0], [0.95, -0.36], [0.95, 0.36], [0.45, -0.2], [0.45, 0.2]], middle: 0.85, before: 0.45 } as const
/** The picture is looked through in so many rows and columns. What hides the ground close to the camera counts more, and less what stands on it. */
const COVER = { across: [-0.75, -0.37, 0, 0.37, 0.75], up: [-0.7, -0.25, 0.2, 0.65], near: 3, close: 1.6, low: 0.6, foot: 0.15 } as const
/** How much each of these counts against a place. The whole turn to the other side of the player, a picture full of trunks, a body that cannot be seen, and works that cannot. */
const COSTS = { turn: 0.75, cover: 2.2, hidden: 3, works: 0.8, tilt: 0.12, distance: 0.1 } as const
/** So many of the changed places are looked for from every camera. */
const LOOKED_FOR = 8
/** The camera swings no further than this, looked at in steps, radians. A little more may be in the way there than at the best place. */
const SWING = { most: 0.8, step: 0.1, cover: 0.16 } as const

const NO_TURN = { x: 0, y: 0, z: 0, w: 1 } as const
const DOWN = vec3(0, -1, 0)
const isThin = ({ radius }: Segment): boolean => radius < THIN
const between = (a: Vec3, b: Vec3, share: number): Vec3 => add(scale(a, 1 - share), scale(b, share))
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z)

/** Where the camera is after it has turned around the middle. */
export const cameraOn = ({ middle, distance, tilt, yaw }: Place, turned = 0): Vec3 => {
  const [way, out] = [yaw + turned, distance * Math.cos(tilt)]
  return vec3(middle.x + Math.sin(way) * out, middle.y + distance * Math.sin(tilt), middle.z + Math.cos(way) * out)
}

/** From the eyes up to the camera, `share` 0..1 of the way: first up, or the back of the head would fill the picture, and then on a wide bend. */
export const wayTo = (eye: Vec3, camera: Vec3, share: number): Vec3 => {
  const above = vec3(eye.x, eye.y + (camera.y - eye.y) * LEAD, eye.z)
  return between(between(eye, above, share), between(above, camera, share), share)
}

/** What the picture has in its middle, and how far away the camera has to be to show all of it. */
const frameOf = ({ feet, works }: Subject, lens: Lens): Pick<Place, 'middle' | 'reach' | 'distance'> => {
  const near = works.toSorted((a, b) => flat(a, feet) - flat(b, feet)).slice(0, Math.ceil(works.length * (1 - LEFT_OUT)))
  const [xs, zs] = [[feet.x, ...near.map(({ x }) => x)], [feet.z, ...near.map(({ z }) => z)]]
  const toMiddle = vec3((Math.min(...xs) + Math.max(...xs)) / 2 - feet.x, 0, (Math.min(...zs) + Math.max(...zs)) / 2 - feet.z)
  const middle = add(vec3(feet.x, feet.y + BODY.middle, feet.z), scale(toMiddle, Math.min(1, FRAME.aside / Math.max(1e-6, length(toMiddle)))))
  const reach = clamp(Math.max(...[feet, ...near].map((place) => flat(place, middle))) + FRAME.margin, FRAME.least, FRAME.most)
  return { middle, reach, distance: clamp(reach / Math.min(lens.across, lens.up / Math.sin(TILTS[0])), FRAME.near, FRAME.far) }
}

/** `hidden`: the share of the body that nobody sees from there, `cover`: that of the ground. */
interface Judged { readonly place: Place; readonly cost: number; readonly cover: number; readonly hidden: number }

/**
 * Looks for the best place around somebody from where a camera sees them and the ground around them. There are thousands of rays to
 * follow, so it does only a little in every step, and there are seconds of time for it.
 */
export class SpotSearch {
  private readonly work: Generator<void, Perch | null>
  private result: Perch | null | undefined
  private readonly ball = new RAPIER.Ball(ROOM.around)

  constructor(private readonly around: Obstacles, private readonly subject: Subject, private readonly lens: Lens) { this.work = this.look() }

  get isDone(): boolean { return this.result !== undefined }
  /** Null if there is no such place: under a roof, or in a thicket of trunks. */
  get found(): Perch | null { return this.result ?? null }

  step(): void {
    if (this.isDone) return
    const { done, value } = this.work.next()
    if (done) this.result = value
  }

  private *look(): Generator<void, Perch | null> {
    const frame = frameOf(this.subject, this.lens)
    const judged: Judged[] = []
    for (const [t, tilt] of TILTS.entries()) for (const [d, share] of DISTANCES.entries()) for (let n = 0; n < TURNS; n++) {
      const place = { middle: frame.middle, reach: frame.reach, distance: frame.distance * share, tilt, yaw: this.subject.yaw + (n / TURNS) * 2 * Math.PI }
      const seen = this.judge(place)
      if (seen) judged.push({ ...seen, cost: seen.cost + t * COSTS.tilt + d * COSTS.distance })
      yield
    }
    for (const best of judged.toSorted((a, b) => a.cost - b.cost)) {
      const isReached = this.isWayFree(cameraOn(best.place))
      yield
      if (isReached) return { ...best.place, room: { left: yield* this.roomToward(best, -1), right: yield* this.roomToward(best, 1) } }
    }
    return null
  }

  /** How far the camera can swing to one side, radians. */
  private *roomToward({ place, cover, hidden }: Judged, side: 1 | -1): Generator<void, number> {
    for (let turned = SWING.step; turned <= SWING.most + 1e-9; turned += SWING.step) {
      const [there, before] = [cameraOn(place, side * turned), cameraOn(place, side * (turned - SWING.step))]
      const seen = this.judge({ ...place, yaw: place.yaw + side * turned })
      yield
      if (!seen || seen.hidden > hidden || seen.cover > cover + SWING.cover || !this.isFree(before, there) || !this.isWayFree(there)) return turned - SWING.step
    }
    return SWING.most
  }

  /** Null for a place where no camera can be, or from where nobody sees the player. */
  private judge(place: Place): Judged | null {
    const { physics, groundAt } = this.around
    const { eye, feet, yaw, works } = this.subject
    const camera = cameraOn(place)
    if (camera.y < groundAt(camera.x, camera.z) + ROOM.above) return null
    if (physics.rapier.intersectionWithShape(camera, NO_TURN, this.ball, undefined, FILTER.world)) return null
    const isSeen = (target: Vec3): boolean => {
      const way = sub(target, camera)
      return physics.castRay(camera, normalize(way), length(way) - BODY.before, FILTER.world, isThin) === null
    }
    if (!isSeen(eye)) return null
    const beside = vec3(Math.cos(place.yaw), 0, -Math.sin(place.yaw))
    const hidden = BODY.places.filter(([above, aside]) => !isSeen(add(vec3(feet.x, feet.y + above, feet.z), scale(beside, aside)))).length / BODY.places.length
    const every = Math.max(1, Math.floor(works.length / LOOKED_FOR))
    const lookedFor = works.filter((_, n) => n % every === 0)
    const missed = lookedFor.length === 0 ? 0 : lookedFor.filter((work) => !isSeen(work)).length / lookedFor.length
    const cover = this.coverFrom(camera, place)
    const turn = Math.abs(turnBetween(yaw, place.yaw)) / Math.PI
    return { place, cover, hidden, cost: turn * COSTS.turn + cover * COSTS.cover + hidden * COSTS.hidden + missed * COSTS.works }
  }

  /** How much of the ground in the picture is hidden, about 0..1. */
  private coverFrom(camera: Vec3, { middle }: Place): number {
    const ahead = normalize(sub(middle, camera))
    const right = normalize(cross(ahead, vec3(0, 1, 0)))
    const up = cross(right, ahead)
    let sum = 0
    for (const y of COVER.up) for (const x of COVER.across) {
      const way = normalize(add(ahead, add(scale(right, x * this.lens.across), scale(up, y * this.lens.up))))
      if (way.y > -0.05) continue
      const far = (camera.y - middle.y) / -way.y
      const hit = this.around.physics.castRay(camera, way, far, FILTER.world, isThin)
      if (!hit || hit.owner.type === 'ground') continue
      sum += hit.distance < COVER.near ? COVER.close : hit.distance < far * COVER.low ? 1 : COVER.foot
    }
    return sum / (COVER.up.length * COVER.across.length)
  }

  private isWayFree(camera: Vec3): boolean {
    const at = (n: number): Vec3 => wayTo(this.subject.eye, camera, WAY.from + (n / WAY.pieces) * (1 - WAY.from))
    for (let n = 0; n < WAY.pieces; n++) if (!this.isFree(at(n), at(n + 1))) return false
    return true
  }

  /** Whether a camera gets from one place to the other. */
  private isFree(from: Vec3, to: Vec3): boolean {
    const way = sub(to, from)
    const far = length(way)
    if (far < 1e-4) return true
    const ahead = scale(way, 1 / far)
    const aside = normalize(Math.abs(ahead.y) > 0.95 ? cross(ahead, vec3(1, 0, 0)) : cross(ahead, DOWN))
    const across = cross(ahead, aside)
    return [vec3(0, 0, 0), aside, scale(aside, -1), across, scale(across, -1)].every((by) =>
      this.around.physics.castRay(add(from, scale(by, WAY.aside)), ahead, far, FILTER.world, isThin) === null)
  }
}
