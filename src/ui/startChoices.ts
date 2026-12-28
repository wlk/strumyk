import { MOST_PLAYERS } from '../net/wire'

/** A way to begin. A new one needs its texts here, its place in `ORDER`, and what it does in `Game.beginnings`. */
export type StartId = 'alone' | 'together' | 'demo'

export interface StartChoice {
  readonly id: StartId
  /** On the button. */
  readonly label: string
  /** Under it: what the player gets, in a sentence. Empty where the label says it all. */
  readonly hint: string
}

const TEXTS: Readonly<Record<StartId, Omit<StartChoice, 'id'>>> = {
  alone: { label: 'Walk alone', hint: 'Others can still come later: open a room in the settings.' },
  together: { label: 'Walk together', hint: `Opens a room for up to ${MOST_PLAYERS}, and shows the address that brings the others.` },
  demo: { label: 'Watch the flyover', hint: 'Three minutes over the stream, from the lake up to the spring.' },
}
/** Where nobody can walk together, nobody is called alone either. */
const ONLY_WALK: Omit<StartChoice, 'id'> = { label: 'Begin the walk', hint: '' }
/** From left to right on the screen. The first one is what Enter chooses. */
const ORDER: readonly StartId[] = ['alone', 'together', 'demo']
/** What needs a relay for rooms. */
const NEEDS_ROOMS: readonly StartId[] = ['together']

/** The parameter of the address that answers in place of the player: `?walk=alone`. */
const ASKED_FOR = 'walk'

/** The ways to begin that this game has. `rooms`: a relay is known, so there are rooms to walk in together. */
export const startChoices = ({ rooms }: { readonly rooms: boolean }): readonly StartChoice[] =>
  ORDER.filter((id) => rooms || !NEEDS_ROOMS.includes(id)).map((id) => ({ id, ...(id === 'alone' && !rooms ? ONLY_WALK : TEXTS[id]) }))

/**
 * What happens once the forest has grown. Nothing is asked where the answer is known: an invitation in the address
 * leads into its room, `?walk=` has chosen already, and one way alone is no question.
 * `walkChosen`: the page was loaded again for a walk that the player chose in the settings. It goes on alone: another
 * walk is another forest, so the room of the last one was left.
 */
export const firstStep = (choices: readonly StartChoice[], search: string, invited: boolean, walkChosen = false): StartId | 'ask' | 'invited' => {
  if (invited) return 'invited'
  const wanted = new URLSearchParams(search).get(ASKED_FOR)
  const named = choices.find(({ id }) => id === wanted)
  if (named) return named.id
  if (walkChosen) return 'alone'
  const [only, ...others] = choices
  return only && others.length === 0 ? only.id : 'ask'
}
