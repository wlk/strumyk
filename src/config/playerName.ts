import { WORD_LISTS } from '../net/words'

/** Letters, digits and signs in a name, at most. Marks on letters count too. */
export const NAME_LENGTH = 20

/**
 * What a name may be made of: letters and digits of any script, single spaces, and the signs of names like O'Neil,
 * Jean-Luc or J. R. A letter carries two marks at most: more of them pile up over whatever stands above the name.
 * Everything else is left out on purpose, above all what a page could take for markup, what cannot be seen, and what
 * turns the direction of the text around. Names of other players are shown on this player's screen.
 */
const NAME = /^(?:[\p{L}\p{N}]\p{M}{0,2}|[ '’.-])+$/u
const SOMETHING = /[\p{L}\p{N}]/u
/** Some letters and marks draw nothing, like the Hangul fillers: with them a name is empty, or looks like that of another. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}/u
/**
 * Longer than this, counted as the browser counts, nothing is looked at: a name of 20 letters with their marks, not
 * yet put together, is far shorter, and what another player sends is not worked on for long.
 */
const LONGEST_TYPED = NAME_LENGTH * 8

/** The name as it is kept and shown, or null if this is no name: what a player typed, or what another player sent. */
export const cleanName = (typed: unknown): string | null => {
  if (typeof typed !== 'string' || typed.length > LONGEST_TYPED) return null
  const name = typed.normalize('NFC').trim().replace(/ +/g, ' ')
  return [...name].length <= NAME_LENGTH && NAME.test(name) && SOMETHING.test(name) && !UNSEEN.test(name) ? name : null
}

/** Whether this is a name exactly as it is kept: nothing else is believed from another player. */
export const isPlayerName = (text: unknown): text is string => typeof text === 'string' && cleanName(text) === text

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

/** A name for somebody who has not chosen one, like `Quiet Heron`: one byte of chance picks each word. */
export const nameFrom = (bytes: ArrayLike<number>): string => {
  const [looks, , creatures] = WORD_LISTS
  return `${capital(looks![(bytes[0] ?? 0) % looks!.length]!)} ${capital(creatures![(bytes[1] ?? 0) % creatures!.length]!)}`
}

/** A new name by chance. Like the place of the shovel, it is not part of the forest and need not be the same twice. */
export const madeUpName = (): string => nameFrom(crypto.getRandomValues(new Uint8Array(2)))
