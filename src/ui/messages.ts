import type { Notice } from '../game/gear'
import type { WalkTrouble } from '../game/walkKeeper'
import type { WalkStart } from '../game/walkShelf'

/** Shown while loading and in the settings. */
export const DEVICES = 'Plays on computers, phones and tablets, with keyboard and mouse or by touch.'

/** Shown when the walk begins. */
export const WELCOME = '[W] [A] [S] [D] walk   [E] use   [Tab] settings and all keys\nClick to look around with the mouse'
export const TOUCH_WELCOME = 'Left thumb: walk, pull further to run. Right thumb: look around. More buttons appear when there is something to do.'

/** How the walk begins, before the keys. Nothing for somebody who is here for the first time. */
const STARTS: Readonly<Record<WalkStart, string>> = {
  new: '',
  resumed: 'Your walk goes on where you left it.',
  changedForest: 'The forest has changed since your last walk, so a new one begins.',
  unreadable: 'Your last walk could not be read, so a new one begins.',
}
export const welcomeFor = (start: WalkStart, touch: boolean): string => {
  const keys = touch ? TOUCH_WELCOME : WELCOME
  return STARTS[start] ? `${STARTS[start]}\n${keys}` : keys
}

export const WALK_TROUBLES: Readonly<Record<WalkTrouble, string>> = {
  failed: 'Your walk could not be saved: the browser has no room left for it. Delete a saved walk in the settings.',
  elsewhere: 'This walk went on in another tab or was deleted there. It is not saved here any more. Reload the page to see the latest.',
  unreadable: 'That walk cannot be read any more.',
}

/** What the player reads when something is found or cannot be done. */
export const NOTICES: Readonly<Record<Notice, string>> = {
  tooLong: 'You need both hands for a branch. Put down what you hold first: [G], or [Q] with the shovel.',
  bothHands: 'You need both hands for this rock. Put it down first: [G], or into the backpack: [R].',
  tooHeavy: 'Too heavy. The backpack cannot take more weight.',
  full: 'No free slot left in the backpack.',
  roots: 'Only roots here. Dig further away from the tree.',
  masonry: 'Old masonry under the leaves. The shovel does not get through.',
  thicket: 'Nothing but brambles. Dig closer to the stream.',
  tooDeep: 'The ground is too hard to dig here.',
  tooHigh: 'The soil slides away. It will not go higher here.',
  noSoil: 'No soil to heap up. Dig some first.',
  soilFull: 'You cannot carry more soil. Heap some up first.',
  foundShovel: 'You have a shovel. Dig, and heap the soil up somewhere else: it can hold back the stream.',
  tower: 'The ruins of a tower. The door is open, and the stairs inside still hold.',
  view: 'From up here one sees the stream, all the way down to the pond.',
}

/** For players without keys. All other texts fit both. */
const TOUCH_NOTICES: Partial<Readonly<Record<Notice, string>>> = {
  tooLong: 'You need both hands for a branch. Put down what you hold first.',
  bothHands: 'You need both hands for this rock. Put it down or into the backpack first.',
}

export const noticeFor = (notice: Notice, touch: boolean): string => (touch ? TOUCH_NOTICES[notice] : undefined) ?? NOTICES[notice]
