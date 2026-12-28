import { lerp } from '../../core/math'
import { boldness } from '../fauna/trust'

/** Somebody who walks through the forest, as far as frogs care. */
export interface Walker {
  readonly x: number
  readonly z: number
  /** Metres per second. */
  readonly speed: number
  readonly isCrouching: boolean
  /** How long they have been sitting still, 0..1. */
  readonly stillness?: number
}

/** How near somebody gets before a frog leaves, metres, by how fast they come, m/s: standing, slowly, walking, running. */
const FEAR = [[0, 0.9], [1.05, 1.5], [2.1, 3], [4.3, 5.5]] as const
/** Who crouches is no tall shape against the sky. */
const CROUCHING = 0.7
/** Slower than this somebody stands, m/s. */
const STANDS = 0.3
/** A voice falls silent this many times further away than the singer leaves. */
const HUSH = 3.5

export const fearOf = (walker: Walker): number => {
  const { speed, isCrouching } = walker
  let metres: number = FEAR.at(-1)![1]
  for (let n = 1; n < FEAR.length; n++) {
    const [[slow, near], [fast, far]] = [FEAR[n - 1]!, FEAR[n]!]
    if (speed >= fast) continue
    metres = lerp(near, far, (speed - slow) / (fast - slow))
    break
  }
  return metres * (isCrouching ? CROUCHING : 1) * boldness(walker)
}

/** Somebody who stands still is forgotten after a while: they silence nobody. */
export const hushOf = (walker: Walker): number => (walker.speed < STANDS ? 0 : fearOf(walker) * HUSH)

/** `shyness` is 1 for most frogs, less for a bold one. */
export const isScared = (walkers: readonly Walker[], x: number, z: number, shyness: number): boolean => {
  for (const walker of walkers) if (Math.hypot(walker.x - x, walker.z - z) < fearOf(walker) * shyness) return true
  return false
}
export const isHushed = (walkers: readonly Walker[], x: number, z: number): boolean => {
  for (const walker of walkers) if (Math.hypot(walker.x - x, walker.z - z) < hushOf(walker)) return true
  return false
}
