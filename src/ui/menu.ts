import { QUALITIES, RANGES, SEASONS, WEATHERS, weathersOf, type Settings, type Switch, type Weather } from '../config/settings'
import { VERSION } from '../config/version'
import { ControllerPanel } from './controllerPanel'
import { el, show } from './dom'
import { DEVICES, type SteamNote } from './messages'
import { WalkList, type Shelf, type WalkCallbacks } from './walkList'
import { RoomPanel, type RoomCallbacks } from './roomPanel'
import type { RoomState } from '../game/rooms'

const NAMES: Readonly<Record<string, string>> = {
  spring: 'Spring', summer: 'Summer', autumn: 'Autumn', lateAutumn: 'Late autumn', winter: 'Winter',
  clear: 'Clear', overcast: 'Overcast', fog: 'Mist', rain: 'Rain', snow: 'Snow', low: 'Low', medium: 'Medium', high: 'High',
}

type ChoiceKey = 'season' | 'weather' | 'quality'
type RangeKey = keyof typeof RANGES

const RANGE_LABELS: Readonly<Record<RangeKey, string>> = {
  intensity: 'Weather strength', wind: 'Wind', flow: 'Stream flow', volume: 'Sound effects', music: 'Music', sensitivity: 'Look speed',
}

const CONTROLS: readonly (readonly [string, string])[] = [
  ['W A S D', 'walk'], ['W W', 'tap twice and hold: run'], ['Shift', 'hold: walk slowly'], ['Ctrl or C', 'hold: crouch'], ['Mouse or ← →', 'look around'], ['Space', 'jump, climb onto a trunk'], ['E', 'pick up, shake a tree, hold: drag a branch'],
  ['F or left button', 'tap to hit, hold to throw, with the shovel: dig, with empty hands: kick'], ['X', 'kick, to break ice or throw up leaves'], ['G or right button', 'put down, with the shovel: heap up soil'],
  ['Q', 'put down, also the shovel'], ['R', 'put into the backpack'], ['1 – 8', 'take from the backpack'], ['I', 'open the backpack'],
  ['N', 'next season'], ['B', 'next weather'], ['Tab', 'this panel'],
]

const TOUCH_CONTROLS: readonly (readonly [string, string])[] = [
  ['Left thumb', 'walk, only a little: slowly, far ahead: run'], ['Right thumb', 'look around'], ['Hit / throw', 'tap to hit, hold and let go to throw'],
  ['Hold to drag', 'a branch comes along until you let go, move the thumb to look around'],
  ['Dig', 'hold to keep digging, move the thumb to look around'], ['Kick', 'break ice, shake a tree, knock things away, throw up leaves'], ['Slots', 'tap to take from the backpack, tap again to put it back'],
]

const PAD_CONTROLS: readonly (readonly [string, string])[] = [
  ['Left stick', 'walk, only a little: slowly'], ['LB or a click', 'run'], ['Right stick', 'look around'], ['A', 'jump, climb onto a trunk'], ['B', 'crouch, again: stand up'], ['X', 'pick up, shake a tree, hold: drag a branch'],
  ['RT', 'tap to hit, hold to throw, with the shovel: dig, with empty hands: kick'], ['LT', 'put down, with the shovel: heap up soil'], ['RB', 'kick, to break ice or throw up leaves'],
  ['Y', 'put into the backpack'], ['D-pad ← →', 'take from the backpack'], ['D-pad ↓', 'put down, also the shovel'], ['View', 'open the backpack'], ['Menu', 'this panel'],
  ['Steam Controller', 'right pad: look around, left pad: D-pad, left grip: run, right grip: jump'],
]

const controls = (device: 'keys-only' | 'touch-only' | 'pad-only', list: readonly (readonly [string, string])[]): HTMLElement =>
  el('dl', { class: `controls ${device}` }, ...list.flatMap(([key, action]) => [el('dt', {}, key), el('dd', {}, action)]))

export interface MenuCallbacks {
  readonly onChange: (patch: Partial<Settings>) => void
  readonly onPlay: () => void
  readonly room: RoomCallbacks
  readonly walks: WalkCallbacks
  /** The player wants to use a Steam Controller. */
  readonly onSteam: () => void
}

/** Settings and the list of keys. It stays at the side, so changes can be seen while choosing. */
export class Menu {
  readonly root: HTMLElement
  private readonly play = el('button', { class: 'play', type: 'button', 'data-testid': 'play' }, 'Continue')
  private readonly status = el('p', { class: 'status', role: 'status', hidden: '' })
  private readonly walks: WalkList
  private readonly choices = new Map<string, HTMLButtonElement>()
  private readonly sliders = new Map<RangeKey, HTMLInputElement>()
  /** The check boxes, each with the volume it switches, if there is one. */
  private readonly switches = new Map<Switch, { readonly box: HTMLInputElement; readonly slider: HTMLInputElement | null }>()
  private readonly room: RoomPanel
  private readonly controller: ControllerPanel

  constructor(settings: Settings, private readonly callbacks: MenuCallbacks) {
    this.play.addEventListener('click', () => callbacks.onPlay())
    // The panel opens with the focus here. Enter that is still held from what opened it must not close it again.
    this.play.addEventListener('keydown', (event) => { if (event.repeat) event.preventDefault() })
    this.room = new RoomPanel(callbacks.room)
    this.walks = new WalkList(callbacks.walks)
    this.controller = new ControllerPanel(callbacks.onSteam)
    this.root = el('section', { class: 'menu', 'aria-label': 'Settings', hidden: '' },
      el('h1', {}, 'Strumyk'), el('p', { class: 'intro' }, 'A walk along a small forest stream.',
        el('small', { 'data-testid': 'menu-devices' }, DEVICES), el('small', { 'data-testid': 'version' }, VERSION)),
      this.play, this.status, this.walks.root, this.room.root,
      this.choice('Season', 'season', SEASONS), this.choice('Weather', 'weather', WEATHERS),
      ...(['intensity', 'wind', 'flow'] as const).map((key) => this.slider(key)),
      this.sound('music', 'musicOn'), this.sound('volume', 'effectsOn'), this.slider('sensitivity'), this.toggle('mapOn', 'Map'),
      this.choice('Picture quality', 'quality', QUALITIES),
      this.controller.root, controls('keys-only', CONTROLS), controls('touch-only', TOUCH_CONTROLS), controls('pad-only', PAD_CONTROLS),
    )
    this.sync(settings)
  }

  private choice(label: string, key: ChoiceKey, options: readonly string[]): HTMLElement {
    const buttons = options.map((option) => {
      const button = el('button', { type: 'button', 'data-testid': `${key}-${option}` }, NAMES[option] ?? option)
      button.addEventListener('click', () => this.callbacks.onChange({ [key]: option } as Partial<Settings>))
      this.choices.set(`${key}:${option}`, button)
      return button
    })
    return el('fieldset', {}, el('legend', {}, label), el('div', { class: 'options' }, ...buttons))
  }

  private slider(key: RangeKey): HTMLElement {
    return el('label', { class: 'slider' }, el('span', {}, RANGE_LABELS[key]), this.range(key))
  }

  /** A volume with a switch in front of its name. */
  private sound(key: RangeKey, flag: Switch): HTMLElement {
    const slider = this.range(key)
    slider.setAttribute('aria-label', `${RANGE_LABELS[key]}: volume`)
    return this.toggle(flag, RANGE_LABELS[key], slider)
  }

  private toggle(flag: Switch, label: string, slider: HTMLInputElement | null = null): HTMLElement {
    const box = el('input', { type: 'checkbox', 'data-testid': flag })
    box.addEventListener('change', () => this.callbacks.onChange({ [flag]: box.checked } as Partial<Settings>))
    this.switches.set(flag, { box, slider })
    return el('div', { class: 'slider' }, el('label', { class: 'switch' }, box, el('span', {}, label)), ...(slider ? [slider] : []))
  }

  private range(key: RangeKey): HTMLInputElement {
    const [min, max] = RANGES[key]
    const input = el('input', { type: 'range', min: String(min), max: String(max), step: '0.01', 'data-testid': key })
    input.addEventListener('input', () => this.callbacks.onChange({ [key]: Number(input.value) } as Partial<Settings>))
    this.sliders.set(key, input)
    return input
  }

  sync(settings: Settings): void {
    for (const [id, button] of this.choices) {
      const [key, option] = id.split(':') as [ChoiceKey, string]
      button.setAttribute('aria-pressed', String(settings[key] === option))
      if (key === 'weather') this.allow(button, weathersOf(settings.season).includes(option as Weather), settings.season)
    }
    for (const [key, input] of this.sliders) if (Number(input.value) !== settings[key]) input.value = String(settings[key])
    for (const [flag, { box, slider }] of this.switches) {
      box.checked = settings[flag]
      if (slider) slider.disabled = !settings[flag]
    }
    this.room.syncName(settings.name)
  }

  /** How the player walks: alone or in a room, and the address that brings others there. */
  syncRoom(state: RoomState, url: string | null): void { this.room.sync(state, url) }

  /** Bring the part about walking together into view, in the open panel. No further than needed: the way back into the forest stands above it. */
  showRoom(): void { this.room.root.scrollIntoView({ block: 'nearest' }) }

  /** Whether a Steam Controller is there, or whether the browser can use one at all. */
  syncSteam(state: SteamNote): void { this.controller.sync(state) }

  private allow(button: HTMLButtonElement, possible: boolean, season: string): void {
    button.disabled = !possible
    button.title = possible ? '' : `Not in ${NAMES[season]!.toLowerCase()}`
  }

  /** Show the saved walks as they are now. */
  showWalks(shelf: Shelf): void { this.walks.update(shelf) }

  progress(text: string): void {
    this.status.classList.remove('error')
    this.status.textContent = text
    show(this.status, text !== '')
  }

  fail(message: string): void {
    this.progress(message)
    this.status.classList.add('error')
  }

  get isOpen(): boolean { return !this.root.hidden }

  open(): void {
    show(this.root, true)
    this.play.focus()
  }

  close(): void {
    show(this.root, false)
    this.play.blur()
  }
}
