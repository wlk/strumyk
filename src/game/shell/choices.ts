import { CLIMATE, climateOf, updateSettings, type Climate, type Settings } from '../../config/settings'
import type { RoomClimate } from '../shared/messages'
import type { WeatherEvent } from '../systems/skies'

/** A weather and how strong it is. */
type Sky = Pick<Climate, 'weather' | 'intensity'>
const skyOf = ({ weather, intensity }: Sky): Sky => ({ weather, intensity })

export interface Choices {
  /** What is in force. */
  readonly settings: Settings
  /** Season and weather of the player's own choice, while a room has others. They are what is saved. */
  readonly own: Climate | null
  /**
   * The weather that somebody chose last, if the one in force came by itself. That one is nobody's choice and never saved.
   * Null: the weather in force was chosen. Nobody may guess this from what has changed: players tell each other (`RoomClimate`).
   */
  readonly before: Sky | null
}

/** The settings of a player, before anything came by itself or from others. */
export const chosen = (settings: Settings): Choices => ({ settings, own: null, before: null })

export const concernsClimate = (patch: Partial<Settings>): boolean => CLIMATE.some((key) => key in patch)
/** Whether these changes say which weather the player wants. */
export const choosesWeather = (patch: Partial<Settings>): boolean => 'weather' in patch || 'intensity' in patch

/** What is in force, but with the weather that was chosen. */
const asChosen = ({ settings, before }: Choices): Settings => (before ? updateSettings(settings, before) : settings)

/** Another weather is as strong as the player likes it, not as strong as the shower that they end with it: every walk after this one would have heavy weather. */
const withStrength = ({ settings, before }: Choices, patch: Partial<Settings>): Partial<Settings> =>
  before && 'weather' in patch && patch.weather !== settings.weather ? { intensity: before.intensity, ...patch } : patch

/** What the player chose themselves is theirs, also in a room. Whoever wants no more changes wants the weather that they see. */
export const choose = (choices: Choices, patch: Partial<Settings>): Choices => {
  const settings = updateSettings(choices.settings, withStrength(choices, patch))
  if (!concernsClimate(patch)) return { ...choices, settings }
  return { settings, own: null, before: choosesWeather(patch) || patch.weatherChanges === false ? null : choices.before }
}

/** The room has another season or weather: it is shown and heard, but the player's own choice is what stays saved. */
export const followRoom = (choices: Choices, { climate, byItself }: RoomClimate): Choices => {
  const { settings, own, before } = choices
  return { settings: updateSettings(settings, climate), own: own ?? climateOf(asChosen(choices)), before: byItself ? before ?? skyOf(settings) : null }
}

/** What the others in a room are told. */
export const climateNow = ({ settings, before }: Choices): RoomClimate => ({ climate: climateOf(settings), byItself: before !== null })

/** The weather has changed by itself. The next walk begins with the one that the player chose. */
export const followSky = (choices: Choices, event: WeatherEvent): Choices =>
  ({ ...choices, settings: updateSettings(choices.settings, skyOf(event)), before: choices.before ?? skyOf(choices.settings) })

/** Alone again, the season and the weather of the room stay until the player chooses others: they are theirs now. */
export const walkAlone = (choices: Choices): Choices => ({ ...choices, own: null })

export const toSave = (choices: Choices): Settings => (choices.own ? { ...choices.settings, ...choices.own } : asChosen(choices))
