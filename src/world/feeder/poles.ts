import { add, lerp, lerp3, quatMultiply, type Quat, type Vec3 } from '../../core/math'
import type { Random } from '../../core/random'
import type { FallenWood } from '../layout'
import { pointIn } from '../ruins/blocks'
import type { Frame, Place } from '../site'
import { wood, type WoodLook } from '../spots/timber'

/** A place in the axes of something that people built: `up` metres above the ground in its middle, however the ground falls. */
export type Built = (place: Place, up: number) => Vec3
export const builtOn = (frame: Frame, ground: number): Built => (place, up) => pointIn(frame, place, ground + up)

/** Turned about the axis that runs to the right: what points away goes down. */
export const pitched = (rotation: Quat, angle: number): Quat => quatMultiply(rotation, { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) })

/** Shares of its length at which a pole bends. */
const BENDS = [0, 0.3, 0.7, 1] as const

/**
 * A pole of round wood, which is never quite straight: it leaves the line between its ends by up to `crooked` metres. The ends stay where
 * they are, because something is nailed to them.
 */
export const crookedPole = (from: Vec3, to: Vec3, [r0, r1]: readonly [number, number], crooked: number, random: Random, look: WoodLook = {}): FallenWood =>
  wood(BENDS.map((t, n) => {
    const isEnd = n === 0 || n === BENDS.length - 1
    const off = (): number => (isEnd ? 0 : (random() * 2 - 1) * crooked)
    return { ...add(lerp3(from, to, t), { x: off(), y: off(), z: off() }), r: lerp(r0, r1, t) }
  }), look)
