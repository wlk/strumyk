import type { Hints } from './hints'

/** The button that does the same as a key. All texts are written for the keyboard; these names take the place of the keys. */
const BUTTON_FOR: Readonly<Record<string, string>> = {
  E: 'X', F: 'RT', G: 'LT', Q: 'D-pad ↓', R: 'Y', V: 'D-pad ↑', X: 'RB', Space: 'A', Tab: 'Menu',
}

/** "[E] Pick up" becomes "[X] Pick up". */
export const withButtons = (text: string): string => text.replace(/\[([^\]]+)\]/g, (whole, key: string) => (BUTTON_FOR[key] ? `[${BUTTON_FOR[key]}]` : whole))

export const padHints = ({ around, hand }: Hints): Hints => ({ around: withButtons(around), hand: withButtons(hand) })
