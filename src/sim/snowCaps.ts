import type { EnvironmentState } from '../config/environment'
import { add, clamp, rotate, scale, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'

/**
 * The snow on one thing: how much, and on which side of it. The side is a direction in the thing's own space,
 * the mean of all the snow on it: shorter than 1 where it fell on different sides.
 */
export interface SnowCap { readonly amount: number; readonly up: Vec3 }

/** How a thing is just now. */
export interface CapState {
  readonly rotation: Quat
  /** Nobody holds or moves it. */
  readonly resting: boolean
  /** Share under water. */
  readonly submerged: number
  /** Under a roof, where no snow falls. */
  readonly sheltered: boolean
}

/** `rise` is how much the cover of the ground grew since the last time. */
export interface SnowWeather { readonly cover: number; readonly rise: number; readonly snowRate: number }

/** Per second of thick snowfall, the same as on trees. */
const REFILL = 0.03
/** Per second under water. */
const WASHING = 2.5
/** Things that dip in further than this are washed. */
const UNDER = 0.5
const UPDATE_SECONDS = 0.1
const SKY = vec3(0, 1, 0)

const upIn = ({ x, y, z, w }: Quat): Vec3 => rotate({ x: -x, y: -y, z: -z, w }, SKY)

/** Snow stays where it is on a thing, however it is turned. Water and warmth take it away, snowfall brings it back. */
export const nextCap = ({ amount, up }: SnowCap, { rotation, resting, submerged, sheltered }: CapState, { cover, rise, snowRate }: SnowWeather, dt: number): SnowCap => {
  const under = submerged > UNDER
  const left = under ? amount * Math.exp(-WASHING * dt) : amount
  const fresh = resting && !under && !sheltered ? Math.max(0, rise) + snowRate * REFILL * dt : 0
  const next = clamp(left + fresh, 0, cover)
  if (fresh === 0) return { amount: next, up }
  // Fresh snow lies on the side that looks at the sky now.
  const share = next > 0 ? Math.min(1, fresh / next) : 1
  return { amount: next, up: add(scale(up, 1 - share), scale(upIn(rotation), share)) }
}

/** The snow on everything that can be carried. */
export class SnowCaps {
  /** The snow on each thing, and the cover of the ground when it was last looked at. */
  private caps: ReadonlyMap<number, { readonly cap: SnowCap; readonly cover: number }> = new Map()
  private pending = 0

  /** Nothing for things that have not come to rest yet: they look like the ground around them. */
  of(id: number): SnowCap | null { return this.caps.get(id)?.cap ?? null }

  update(items: Iterable<Item>, submerged: ReadonlyMap<number, number>, env: Pick<EnvironmentState, 'snowCover' | 'snowRate'>, dt: number, isSheltered: (place: Vec3) => boolean = () => false): void {
    this.pending += dt
    if (this.pending < UPDATE_SECONDS) return
    const { snowCover: cover, snowRate } = env
    const next = new Map(this.caps)
    for (const { id, body } of items) {
      const stored = !body.isEnabled()
      const state = { rotation: body.rotation(), resting: !stored && (body.isFixed() || (body.isDynamic() && body.isSleeping())), submerged: stored ? 0 : submerged.get(id) ?? 0, sheltered: isSheltered(body.translation()) }
      const known = this.caps.get(id)
      // Things far away are looked at again when the player comes back: then all the snow since that time counts.
      if (known) next.set(id, { cap: nextCap(known.cap, state, { cover, rise: cover - known.cover, snowRate }, this.pending), cover })
      // What floats never comes to rest, and has no snow.
      else if (state.resting || state.submerged > UNDER) next.set(id, { cap: { amount: state.submerged > UNDER || state.sheltered ? 0 : cover, up: upIn(state.rotation) }, cover })
    }
    this.caps = next
    this.pending = 0
  }
}
