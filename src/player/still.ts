import { quatFromYaw, vec3 } from '../core/math'
import type { BonePose } from './skeleton'

/** Trunks and boulders stay where they are: what hands do there is told by its place in the world. */
export const FIXED: BonePose = { position: vec3(0, 0, 0), rotation: quatFromYaw(0) }
