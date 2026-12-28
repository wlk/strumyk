import type { ItemKind } from '../world/layout'
import { isHard } from '../world/kinds'
import { hints, type Situation } from './hints'

/** Every button has its fixed place, so that the thumb finds it without looking. */
export type TouchButton = 'use' | 'primary' | 'secondary' | 'kick' | 'prop' | 'drop' | 'stow' | 'sit' | 'jump' | 'crouch'
/** What is written on a button; null hides it. */
export type TouchLabels = Readonly<Record<TouchButton, string | null>>
/** The way up again is all that somebody needs who sits. */
const SITTING: TouchLabels = { use: null, primary: null, secondary: null, kick: null, prop: null, drop: null, stow: null, sit: 'Stand up', jump: null, crouch: null }

const PICK_UP = {
  rock: 'Pick up', stick: 'Pick up', branch: 'Hold to drag', log: 'Hold to drag', shovel: 'Take', bark: 'Pick up', fungus: 'Pick up', moss: 'Pick up',
} as const satisfies Readonly<Record<ItemKind, string>>

const use = ({ held, dragging, target, bothHands }: Situation): string | null => {
  // The thumb is on the button all the while: its text must not change below it.
  if (dragging) return PICK_UP.branch
  if (target === null) return null
  if (target === 'tree') return 'Shake'
  if (held === null) return PICK_UP[target]
  return target === 'branch' || target === 'log' || bothHands ? null : 'Collect'
}

/** The buttons for the right thumb: the same as the hints for the keyboard, in one or two words. */
export const touchButtons = (now: Situation): TouchLabels => {
  const { held, dragging, climbable, canDig, canDaub, canStandUp, hasSoil, kickable, pushable, atBoulder, pushing, seat, sitting } = now
  if (sitting) return SITTING
  const holding = held !== null && !dragging
  const shovel = held === 'shovel'
  return {
    use: pushing ? null : use(now),
    primary: !holding ? null : shovel ? (canDig ? 'Dig' : null) : isHard(held) ? 'Hit / throw' : 'Throw',
    secondary: !shovel || !hasSoil ? null : canDaub ? 'Plaster' : canDig ? 'Heap up' : null,
    kick: pushable || atBoulder || pushing ? 'Kick / push' : kickable ? 'Kick' : null,
    // It has the place of the secondary one, which only the shovel needs. For a branch the other thumb lets go of the stick.
    prop: canStandUp ? 'Prop up' : null,
    drop: holding ? 'Put down' : null,
    stow: holding ? 'Put away' : null,
    sit: seat ? 'Sit down' : null,
    jump: climbable ? 'Climb' : 'Jump',
    crouch: 'Crouch',
  }
}

/** Help that no button can give, such as why the branch cannot be dragged now. */
export const explanation = (now: Situation): string => {
  const { around } = hints(now)
  return around.includes('[') ? '' : around
}
