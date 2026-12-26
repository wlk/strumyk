import { lerp, lerp3, smoothstep, vec3, type Vec3 } from '../core/math'
import { between, createRandom } from '../core/random'
import { placeIn, TOWER, type Place } from '../world/site'
import { SITE_LEVEL } from '../world/terrain'

/** Where a bird is and where it looks (like the yaw of the player). */
export interface Bird {
  readonly position: Vec3; readonly yaw: number
  /** How strongly the wings beat, 0 = gliding or sitting. */
  readonly flap: number
  /** 1 = wings folded. */
  readonly folded: number
  readonly phase: number
}

/** Stones on the broken edge of the tower where the jackdaws sit: a, b and the height of their tops above its floor. */
const STONES: readonly (readonly [...Place, number])[] = [
  [-2.55, -2.62, 4.37], [-0.16, -2.9, 6.44], [0.27, -2.8, 6.15], [2.83, -2.97, 6.44], [2.97, 1.02, 6.76], [2.97, 0.69, 7.25], [2.87, 2.97, 6.33], [1.61, 2.97, 6.01],
]
/** From the feet to the middle of a bird. */
const PERCHED = 0.045
export const SEATS: readonly Vec3[] = STONES.map(([a, b, y]) => {
  const [x, z] = placeIn(TOWER, a, b)
  return vec3(x, SITE_LEVEL + y + PERCHED, z)
})

const CIRCLE = { radius: [9, 17], height: [12.5, 17], speed: [6.2, 7.8] } as const
const CLIMB_SECONDS = 5.5
const LOOK_AHEAD = 0.05

type Way = (t: number) => Pick<Bird, 'position' | 'flap' | 'folded'>
/** Up from the seat, and then around the tower above the trees. */
const circling = (seat: Vec3, n: number): Way => {
  const random = createRandom(700 + n)
  const [radius, height, speed, delay, wobble] = [between(random, ...CIRCLE.radius), between(random, ...CIRCLE.height), between(random, ...CIRCLE.speed), between(random, 0, 0.7), random() * 6.28]
  const from = Math.atan2(seat.z - TOWER.z, seat.x - TOWER.x) + 0.5
  const turn = speed / radius
  return (time) => {
    const t = Math.max(0, time - delay)
    const up = smoothstep(0, CLIMB_SECONDS, t)
    const r = radius + 1.8 * Math.sin(t * 0.31 + wobble)
    const angle = from + turn * t * lerp(0.6, 1, up)
    const ring = vec3(TOWER.x + Math.cos(angle) * r, SITE_LEVEL + height + 1.1 * Math.sin(t * 0.43 + wobble), TOWER.z + Math.sin(angle) * r)
    // Now and then they glide.
    const gliding = smoothstep(0.35, 0.7, Math.sin(t * 0.55 + wobble * 2)) * up
    return { position: lerp3(seat, ring, up), flap: t === 0 ? 0 : 1 - gliding, folded: t === 0 ? 1 : 0 }
  }
}
const WAYS = SEATS.map(circling)

/** The n-th jackdaw, `t` seconds after it was startled, or null while it still sits. */
export const jackdaw = (n: number, t: number | null): Bird => {
  const [way, phase, seatYaw] = [WAYS[n]!, n * 1.7, n * 2.3]
  const now = way(t ?? 0)
  if (t === null) return { ...now, yaw: seatYaw, phase }
  const next = way(t + LOOK_AHEAD)
  const [dx, dz] = [next.position.x - now.position.x, next.position.z - now.position.z]
  return { ...now, yaw: Math.hypot(dx, dz) < 1e-4 ? seatYaw : Math.atan2(-dx, -dz), phase }
}

/** Metres from the tower. Nobody sees them come back: from `away` the tower is hidden behind trunks and haze. */
const SCARE = { near: 7.5, away: 78 } as const
/** When the jackdaws flew up, for somebody with the feet at this place. They come back when nobody is near. */
export const startle = (since: number | null, feet: Vec3, clock: number): number | null => {
  const distance = Math.hypot(feet.x - TOWER.x, feet.z - TOWER.z)
  if (distance > SCARE.away) return null
  return since ?? (distance < SCARE.near ? clock : null)
}
