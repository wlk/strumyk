/** A way to begin. A new one needs its texts here, its place in `ORDER`, and what it does in `Game.beginnings`. */
export type StartId = 'alone'

export interface StartChoice {
  readonly id: StartId
  /** On the button. */
  readonly label: string
  /** Under it: what the player gets, in a sentence. Empty where the label says it all. */
  readonly hint: string
}

const TEXTS: Readonly<Record<StartId, Omit<StartChoice, 'id'>>> = {
  alone: { label: 'Begin the walk', hint: '' },
}
/** From left to right on the screen. The first one is what Enter chooses. */
const ORDER: readonly StartId[] = ['alone']

/** The parameter of the address that answers in place of the player: `?walk=alone`. */
const ASKED_FOR = 'walk'

/** The ways to begin that this game has. */
export const startChoices = (): readonly StartChoice[] => ORDER.map((id) => ({ id, ...TEXTS[id] }))

/**
 * What happens once the forest has grown. Nothing is asked where the answer is known: an invitation in the address
 * leads into its room, `?walk=` has chosen already, and one way alone is no question.
 */
export const firstStep = (choices: readonly StartChoice[], search: string, invited: boolean): StartId | 'ask' | 'invited' => {
  if (invited) return 'invited'
  const wanted = new URLSearchParams(search).get(ASKED_FOR)
  const named = choices.find(({ id }) => id === wanted)
  if (named) return named.id
  const [only, ...others] = choices
  return only && others.length === 0 ? only.id : 'ask'
}
