import { refilled } from '../../core/allowance'
import { stretchesOf } from '../../world/ground'
import type { Message } from './messages'

/**
 * How much one player may ask of another's computer. A unit is about one sound or one moved thing. `perSecond` is far
 * more than a walker causes; `seconds` is for how long it can be saved up, for a computer that stood still for a while.
 */
export const HEARING = { perSecond: 1000, seconds: 15 } as const
/**
 * What a frame costs that makes no sense, one stretch of ground that has to be built again, a splash with all its drops and marks, a lump of
 * mud, whose surroundings are drawn anew, and a stone that was not in this forest before: 800 of them on one spot held everything up for
 * most of a minute. A player can ask for 200.
 */
export const WORK = { nonsense: 100, stretch: 6, splash: 30, lump: 12, stone: 50 } as const

/**
 * What a message costs, all of it but new stones, see `SharedThings.newStones`. It has to be known when the message is heard: most of what
 * others do happens a moment later, and many of them at once would be let in before the first one is paid for.
 */
const WORK_OF: { readonly [T in Message['type']]: (message: Extract<Message, { readonly type: T }>) => number } = {
  pose: () => 1,
  told: ({ event }) => (event.type === 'splash' ? WORK.splash : 1),
  deed: () => 2,
  op: () => 1,
  ask: () => 1,
  // The whole forest changes its look.
  climate: () => 8,
  things: ({ things }) => 1 + things.length / 8,
  ground: ({ edits }) => 4 + edits.cells.length / 40 + stretchesOf(edits) * WORK.stretch,
  mud: ({ lumps }) => 2 + lumps.length * WORK.lump,
  state: () => 1,
  // Everybody may have to change their jacket.
  name: () => 4,
}

export const workOf = (message: Message): number => (WORK_OF[message.type] as (message: Message) => number)(message)

/** What a player has left to ask for, and when that was counted, milliseconds. */
export interface Credit { readonly left: number; readonly at: number }

export const fullCredit = (now: number): Credit => ({ left: HEARING.perSecond * HEARING.seconds, at: now })

/** Takes work off what a player may ask for. Below zero they have asked for too much. */
export const charge = (credit: Credit, work: number, now: number): Credit => {
  const rule = { perSecond: HEARING.perSecond, most: HEARING.perSecond * HEARING.seconds }
  return { left: refilled(credit.left, (now - credit.at) / 1000, rule) - work, at: now }
}

/**
 * Splashes of one player that throw up their drops here: so many a second, and `most` saved up. One takes about a
 * millisecond, and the 500 at once that the price allows held everything up for two seconds. Those beyond only move
 * the water and are heard.
 */
export const SPRAY = { perSecond: 4, most: 8 } as const

export const fullSpray = (now: number): Credit => ({ left: SPRAY.most, at: now })

/** The splashes with drops that a player has left at this moment, milliseconds. */
export const sprayLeft = (credit: Credit, now: number): Credit => ({ left: refilled(credit.left, (now - credit.at) / 1000, SPRAY), at: now })
