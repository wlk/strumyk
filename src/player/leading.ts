import { add, normalize, scale, type Vec3 } from '../core/math'
import { rightOf } from './head'

/** Where somebody with the hands on a rock wants to go, as they see it: -1..1. */
export interface Lead { readonly forward: number; readonly right: number }
export const NO_LEAD: Lead = Object.freeze({ forward: 0, right: 0 })

/**
 * Two ways to have the hands on a rock. Behind it they push it ahead. Around both sides of it they take it along wherever the walker
 * goes: back, or to the side.
 */
export type Manner = 'behind' | 'around'

/**
 * Less than `least` is no wish. What leads ahead, or no further to the side than this, as the cosine of the angle, is a push. Hands `behind`
 * the rock allow more than those `around` it: a thumb between the two would make them let go and take hold again all the time.
 */
const LEADS = { least: 0.3, behind: 0.42, around: 0.58 } as const

const sizeOf = ({ forward, right }: Lead): number => Math.hypot(forward, right)
export const isLead = (lead: Lead): boolean => sizeOf(lead) > LEADS.least

/** Hands stay where they are as long as nobody wants to go anywhere. */
export const mannerFor = (lead: Lead, before: Manner): Manner =>
  (isLead(lead) ? (lead.forward > LEADS[before] * sizeOf(lead) ? 'behind' : 'around') : before)

/** The level direction of a wish, for somebody who sees the rock in the direction `ahead`. Null for no wish. */
export const wayOfLead = (lead: Lead, ahead: Vec3): Vec3 | null =>
  (isLead(lead) ? normalize(add(scale(ahead, lead.forward), scale(rightOf(Math.atan2(-ahead.x, -ahead.z)), lead.right))) : null)
