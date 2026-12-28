import type { PadKind } from '../player/pad'
import type { Hints } from './hints'

/** The button that does the same as a key. All texts are written for the keyboard; these names take the place of the keys. */
const BUTTON_FOR: Readonly<Record<string, string>> = {
  E: 'X', F: 'RT', G: 'LT', Q: 'D-pad ↓', R: 'Y', V: 'D-pad ↑', X: 'RB', Z: 'Right stick', Space: 'A', Tab: 'Menu',
}
/** What is called differently on one kind of controller. */
const ON: Readonly<Record<PadKind, Readonly<Record<string, string>>>> = { standard: {}, steam: { Z: 'Right pad' } }

/** "[E] Pick up" becomes "[X] Pick up". */
export const withButtons = (text: string, kind: PadKind = 'standard'): string => text.replace(/\[([^\]]+)\]/g, (whole, key: string) => {
  const name = ON[kind][key] ?? BUTTON_FOR[key]
  return name ? `[${name}]` : whole
})

export const padHints = ({ around, hand }: Hints, kind?: PadKind): Hints => ({ around: withButtons(around, kind), hand: withButtons(hand, kind) })
