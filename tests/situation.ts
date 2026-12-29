import type { Situation } from '../src/ui/hints'

/** Somebody who stands there with empty hands and nothing in front of them, apart from this. */
export const situation = (patch: Partial<Situation>): Situation => ({ held: null, dragging: false, target: null, climbable: false, canDig: false, canDaub: false, canStandUp: false, hasSoil: false, icy: false, kickable: false, pushable: false, atBoulder: false, pushing: false, canPull: false, bothHands: false, seat: false, sitting: false, ...patch })
