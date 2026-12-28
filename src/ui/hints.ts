import { isHard } from '../world/kinds'
import type { ItemKind } from '../world/layout'

export interface Situation {
  readonly held: ItemKind | null
  readonly dragging: boolean
  /** What the player looks at, within reach. */
  readonly target: ItemKind | 'tree' | null
  readonly climbable: boolean
  readonly canDig: boolean
  /** Soil from the shovel would stick to wood, stones or mud here. */
  readonly canDaub: boolean
  /** The stick or the branch in the hands can be stood up. */
  readonly canStandUp: boolean
  readonly hasSoil: boolean
  /** Ice that a boot can reach. */
  readonly icy: boolean
  /** Ice, a tree, a loose thing or fallen leaves that a boot can reach. */
  readonly kickable: boolean
  /** A loose rock that hands can push ahead or pull along. */
  readonly pushable: boolean
  /** One that belongs to the ground, or a wall: hands can lean against it. */
  readonly atBoulder: boolean
  readonly pushing: boolean
  /** What is pushed would also come along with somebody who walks back. */
  readonly canPull: boolean
  /** The thing in the hand takes both hands: none of them can pack something else. */
  readonly bothHands: boolean
  /** Something to sit on is within reach. */
  readonly seat: boolean
  /** The player sits, or is on the way down or up. */
  readonly sitting: boolean
}

export interface Hints {
  /** What can be done with the thing ahead. */
  readonly around: string
  /** What can be done with the thing in the hand. */
  readonly hand: string
}

export const NO_HINTS: Hints = { around: '', hand: '' }
/** Between two of them in one line. */
const GAP = '   '

const PICK_UP: Readonly<Record<ItemKind, string>> = {
  rock: '[E] Pick up the rock', stick: '[E] Pick up the stick', branch: '[E] Hold to drag the branch', log: '[E] Hold to drag the log', shovel: '[E] Take the shovel',
  bark: '[E] Pick up the bark', fungus: '[E] Pick up the fungus', moss: '[E] Pick up the moss',
}

const around = ({ held, target, climbable, icy, pushable, bothHands }: Situation): string => {
  if (climbable) return '[Space] Climb onto the trunk'
  // Nobody has to look exactly at a tree. So one is often within reach of somebody who means the ice.
  if (target === null || target === 'tree') return [target && '[E] Shake the tree', icy && `[${held === null ? 'F' : 'X'}] Break the ice`].filter(Boolean).join(GAP)
  if (held === null) return target === 'rock' && pushable ? [PICK_UP.rock, '[X] Hold to push or pull it'].join(GAP) : PICK_UP[target]
  if (target === 'branch' || target === 'log') return `To drag the ${target}, put the ${held} down first`
  return bothHands ? `To pack the ${target}, put the ${held} down first` : `[E] Put the ${target} into the backpack`
}

const inHand = ({ held, canDig, canDaub, canStandUp, hasSoil }: Situation): string => {
  if (held === null) return ''
  const keys = held === 'shovel'
    ? [canDig && '[F] dig', hasSoil && (canDaub ? '[G] plaster it with soil' : canDig && '[G] heap up soil'), '[Q] put down', '[R] backpack']
    : [isHard(held) ? '[F] hit, hold to throw' : '[F] hold to throw', canStandUp && '[V] stand it up', '[G] put down', '[R] backpack']
  return keys.filter(Boolean).join(GAP)
}

/** Whatever else can be done here, a seat comes last. Beside the reason why something does not work it would only be in the way. */
const orSit = (help: string, { seat }: Situation): string => (seat && (help === '' || help.includes('[')) ? [help, '[Z] Sit down'].filter(Boolean).join(GAP) : help)

/** The two lines of help above the bar. Keys are in square brackets. */
export const hints = (now: Situation): Hints => {
  // Nobody is told how to get up: any step does it.
  if (now.sitting) return NO_HINTS
  if (now.dragging) return { ...NO_HINTS, hand: [now.canStandUp && '[V] lean it on something', `Let go of [E] to leave the ${now.held ?? 'branch'} here`].filter(Boolean).join(GAP) }
  // Two keys can push, so it names none.
  if (now.pushing) return { ...NO_HINTS, hand: ['Look where the rock should go', now.canPull && 'walk back to pull it', 'let go to stop'].filter(Boolean).join(', ') }
  return { around: orSit(around(now), now), hand: inHand(now) }
}
