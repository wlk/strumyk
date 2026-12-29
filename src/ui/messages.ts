import { ROOMS_HOST } from '../config/rooms'
import type { Notice } from '../game/gear'
import type { RoomEvent, RoomProblem } from '../game/rooms'
import type { WalkTrouble } from '../game/walkKeeper'
import type { Wish } from '../game/systems/spareStones'
import type { WalkStart } from '../game/walkShelf'
import type { Device } from './device'
import { withButtons } from './padTexts'
import type { SteamState } from './steamLink'

/** Shown while loading and in the settings. */
export const DEVICES = 'Plays on computers, phones and tablets, with keyboard and mouse, by touch or with a controller.'

/** Shown when the walk begins. */
export const WELCOME = '[W] [A] [S] [D] walk   [E] use   [Tab] settings and all keys\nClick to look around with the mouse'
export const TOUCH_WELCOME = 'Left thumb: walk, pull further to run. Right thumb: look around. More buttons appear when there is something to do.'
/** The buttons of a controller are explained by its picture: `PadChart`. */
const WELCOMES: Readonly<Record<Device, string>> = { keys: WELCOME, touch: TOUCH_WELCOME, pad: '' }

/** Shown when a controller is used for the first time. Browsers do not count every controller as somebody who is there. */
export const NO_SOUND_YET = 'Click or press a key once: the browser allows sound only after that.'

const MOST_CONTROLLERS = 'Xbox and similar controllers work at once: press any button.'
/** `unsupported`: the browser cannot talk to a Steam Controller. `refused`: it wants a click first. */
export type SteamNote = SteamState | 'unsupported' | 'refused'
/** What the settings say about controllers. */
export const STEAM_TEXTS: Readonly<Record<SteamNote, string>> = {
  unsupported: `This browser cannot use a Steam Controller. Open the game in Chrome or Edge on a computer for that. ${MOST_CONTROLLERS}`,
  none: `${MOST_CONTROLLERS} A Steam Controller has to be connected here once.`,
  refused: 'The browser did not ask which controller to use. Press the button with the mouse or with Enter.',
  asleep: 'The receiver of the Steam Controller is ready. Switch the controller on with its Steam button.',
  ready: 'The Steam Controller is connected.',
  failed: 'The Steam Controller could not be opened. Close Steam and other programs that use it, and try again.',
}
export const UNKNOWN_CONTROLLER = 'This browser does not know the buttons of this controller. Another browser may.'

/** Under the name of the place, while the camera flies over the forest. Every device ends the flight in its own way. */
export const FLIGHT_ENDS: Readonly<Record<Device, string>> = {
  keys: 'Press any key or click to end the flight',
  touch: 'Tap to end the flight',
  pad: 'Press any button to end the flight',
}
/** While the camera hangs over somebody who sits and does nothing. */
export const BACK_TO_GAME: Readonly<Record<Device, string>> = {
  keys: 'Press any key or click to go back to the game',
  touch: 'Tap to go back to the game',
  pad: 'Press any button to go back to the game',
}
/** For somebody who asks for the flight while others walk in the same forest. */
export const FLIGHT_ALONE = 'The flight over the forest is only for those who walk alone.'
export const FLIGHT_FAILED = 'The flight over the forest could not begin.'

/** How the walk begins, before the keys. Nothing for somebody who is here for the first time. */
const STARTS: Readonly<Record<WalkStart, string>> = {
  new: '',
  resumed: 'Your walk goes on where you left it.',
  changedForest: 'The forest has changed since your last walk, so a new one begins.',
  unreadable: 'Your last walk could not be read, so a new one begins.',
}
export const welcomeFor = (start: WalkStart, device: Device): string => [STARTS[start], WELCOMES[device]].filter(Boolean).join('\n')

export const WALK_TROUBLES: Readonly<Record<WalkTrouble, string>> = {
  failed: 'Your walk could not be saved: the browser has no room left for it. Delete a saved walk in the settings.',
  elsewhere: 'This walk went on in another tab or was deleted there. It is not saved here any more. Reload the page to see the latest.',
  away: 'This walk is not saved: nobody in the room told what its forest is like. Reload the page to try again.',
  unreadable: 'That walk cannot be read any more.',
}

/** What becomes of somebody's wish for stones. */
export const WISHES: Readonly<Record<Wish, string>> = {
  given: 'Here are some stones.',
  noneLeft: 'That is all the stones there are. Use those that lie around.',
  noRoom: 'There is no room for a heap of stones. Look at level, open ground close to you.',
}

/** What the player reads when something is found or cannot be done. */
export const NOTICES: Readonly<Record<Notice, string>> = {
  tooLong: 'You need both hands for a branch. Put down what you hold first: [G], or [Q] with the shovel.',
  bothHands: 'You need both hands for this rock. Put it down first: [G], or into the backpack: [R].',
  jammed: 'It does not move. Something holds it here.',
  wontMove: 'It does not move. That is too heavy.',
  tooHeavy: 'Too heavy. The backpack cannot take more weight.',
  full: 'No free slot left in the backpack.',
  roots: 'Only roots here. Dig further away from the tree.',
  masonry: 'Old masonry under the leaves. The shovel does not get through.',
  stony: 'Nothing but roots and stones up here. Dig closer to the stream.',
  tooDeep: 'The ground is too hard to dig here.',
  tooHigh: 'The soil slides away. It will not go higher here.',
  noSoil: 'No soil to heap up. Dig some first.',
  soilFull: 'You cannot carry more soil. Heap some up first.',
  noHold: 'It would fall over. Look at a tree, a rock or other wood that it can lean on.',
  noRoom: 'There is no room to stand it up here.',
  foundShovel: 'You have a shovel. Dig, and heap the soil up somewhere else: it can hold back the stream, or fill the gaps in a wall of sticks.',
  tower: 'The ruins of a tower. The door is open, and the stairs inside still hold.',
  view: 'From up here one sees the stream, all the way down to the pond.',
}

/** For players without keys. All other texts fit both. For a controller the keys get the names of its buttons. */
const TOUCH_NOTICES: Partial<Readonly<Record<Notice, string>>> = {
  tooLong: 'You need both hands for a branch. Put down what you hold first.',
  bothHands: 'You need both hands for this rock. Put it down or into the backpack first.',
}

export const noticeFor = (notice: Notice, device: Device): string =>
  (device === 'touch' ? TOUCH_NOTICES[notice] : device === 'pad' ? withButtons(NOTICES[notice]) : undefined) ?? NOTICES[notice]

/** What the player reads about the room they walk in. None of these names a key: they fit every device. */
export const ROOM_EVENTS: Readonly<Record<RoomEvent, string>> = {
  started: 'The room is open. Its address is in the settings: send it to those who should come.',
  entered: 'You walk with others now. The forest is as they left it.',
  joined: 'Somebody has come into the room.',
  left: 'Somebody has left the room.',
  lost: 'The connection to the room was lost. You walk on alone.',
  host: 'You are in this room longest now. Its password is yours to set.',
}

/** Why the player is not in the room they wanted. */
export const ROOM_PROBLEMS: Readonly<Record<RoomProblem, string>> = {
  full: 'This room is full: four walkers are in it already.',
  password: 'This room needs a password. Ask for the whole address: the password is part of it.',
  tries: 'Too many wrong passwords. The room takes no more for ten minutes.',
  build: 'The others walk in another version of the game. Reload the page, and ask them to do the same.',
  protocol: 'This version of the game does not fit the rooms any more. Reload the page.',
  taken: 'No free name for a room was found. Please try again.',
  unreachable: 'The rooms cannot be reached at the moment. You walk alone.',
  blocked: `Something keeps this browser from ${ROOMS_HOST}, where walkers meet. Allow that address in your blocker of scripts or ads, or use another network, and try again. Until then you walk alone.`,
  lost: 'The connection to the room was lost. You walk on alone, and the forest stays as it is.',
  silent: 'Nobody in the room answered. You walk alone.',
}
