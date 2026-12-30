import { el } from './dom'

type Control = readonly [how: string, what: string]

/** The list of keys in the settings. One line for each, as the list in README.md. */
const KEYS: readonly Control[] = [
  ['W A S D', 'walk'],
  ['W W', 'tap twice and hold: run'],
  ['Shift', 'hold: walk slowly'],
  ['Ctrl or C', 'hold: crouch'],
  ['Mouse or ← →', 'look around'],
  ['Space', 'jump, climb onto a trunk'],
  ['E', 'pick up, shake a tree, hold: drag a branch'],
  ['F or left button', 'tap to hit, hold to throw, with the shovel: dig, with empty hands: kick'],
  ['X', 'kick, to break ice or throw up leaves, hold: push a rock, or pull it while you walk back'],
  ['Z', 'sit down: on wood or stone, the edge of a footbridge, or a bank if you look at the ground, any step: stand up'],
  ['G or right button', 'put down, crouching: exactly where you look, with the shovel: heap up soil, also on wood and stones'],
  ['V', 'stand a stick up, lean a branch on something'],
  ['Q', 'put down, also the shovel'],
  ['R', 'put into the backpack'],
  ['1 – 8', 'take from the backpack'],
  ['I', 'open the backpack'],
  ['N', 'next season'],
  ['B', 'next weather'],
  ['/', 'cheats: type a command, such as /give-me-stones'],
  ['Tab', 'this panel'],
]

/** The same for players without keys. */
const TOUCHES: readonly Control[] = [
  ['Left thumb', 'walk, only a little: slowly, far ahead: run'],
  ['Right thumb', 'look around'],
  ['Hit / throw', 'tap to hit, hold and let go to throw'],
  ['Put down', 'lay down the thing in your hand, crouching: exactly where you look'],
  ['Hold to drag', 'a branch comes along until you let go, move the thumb to look around'],
  ['Prop up', 'stand a stick up, lean a branch on something: tap with the other hand while you drag'],
  ['Dig', 'hold to keep digging, move the thumb to look around'],
  ['Plaster', 'put soil on wood, stones or mud'],
  ['Kick', 'break ice, shake a tree, knock things away, throw up leaves'],
  ['Kick / push', 'hold to push a rock ahead, move the thumb to look where to, walk back to pull it'],
  ['Sit down', 'on wood or stone, the edge of a footbridge, or a bank if you look at the ground, any step: stand up'],
  ['Slots', 'tap to take from the backpack, tap again to put it back'],
]

/** And for those with a controller. */
const BUTTONS: readonly Control[] = [
  ['Left stick', 'walk, only a little: slowly'],
  ['LB or a click', 'run'],
  ['Right stick', 'look around, click: sit down on wood or stone, the edge of a footbridge, or a bank if you look at the ground, any step: stand up'],
  ['A', 'jump, climb onto a trunk'],
  ['B', 'crouch, again: stand up'],
  ['X', 'pick up, shake a tree, hold: drag a branch'],
  ['RT', 'tap to hit, hold to throw, with the shovel: dig, with empty hands: kick'],
  ['LT', 'put down, crouching: exactly where you look, with the shovel: heap up soil, also on wood and stones'],
  ['RB', 'kick, to break ice or throw up leaves, hold: push a rock, or pull it while you walk back'],
  ['Y', 'put into the backpack'],
  ['D-pad ← →', 'take from the backpack'],
  ['D-pad ↑', 'stand a stick up, lean a branch on something'],
  ['D-pad ↓', 'put down, also the shovel'],
  ['View', 'open the backpack'],
  ['Menu', 'this panel'],
  ['Steam Controller', 'right pad: look around, click: sit down, left pad: D-pad, left grip: run, right grip: jump'],
]

const listOf = (device: 'keys-only' | 'touch-only' | 'pad-only', controls: readonly Control[]): HTMLElement =>
  el('dl', { class: `controls ${device}` }, ...controls.flatMap(([how, what]) => [el('dt', {}, how), el('dd', {}, what)]))

export const listOfKeys = (): HTMLElement => listOf('keys-only', KEYS)
export const listOfTouches = (): HTMLElement => listOf('touch-only', TOUCHES)
export const listOfButtons = (): HTMLElement => listOf('pad-only', BUTTONS)
