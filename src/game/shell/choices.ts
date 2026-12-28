import { CLIMATE, climateOf, isSameSky, updateSettings, type Climate, type Settings } from '../../config/settings'
import type { ClimateTurn } from '../shared/sharedWorld'
import type { WeatherEvent } from '../systems/skies'

/** A weather and how strong it is. */
type Sky = Pick<Climate, 'weather' | 'intensity'>
const skyOf = ({ weather, intensity }: Sky): Sky => ({ weather, intensity })

export interface Choices {
  /** What is in force. */
  readonly settings: Settings
  /** Season and weather of the player's own choice, while a room has others. They are what is saved. */
  readonly own: Climate | null
  /** The weather that somebody chose, while the sky goes on from there by itself. What came by itself is nobody's choice and never saved. */
  readonly before?: Sky | null
}

export const concernsClimate = (patch: Partial<Settings>): boolean => CLIMATE.some((key) => key in patch)
/** Whether these changes say which weather the player wants. */
export const choosesWeather = (patch: Partial<Settings>): boolean => 'weather' in patch || 'intensity' in patch

/** What is in force, but with the weather that was chosen. */
const asChosen = ({ settings, before }: Choices): Settings => (before ? updateSettings(settings, before) : settings)

/** What the player chose themselves is theirs, also in a room. Whoever wants no more changes wants the weather that they see. */
export const choose = (choices: Choices, patch: Partial<Settings>): Choices => {
  const settings = updateSettings(choices.settings, patch)
  if (!concernsClimate(patch)) return { ...choices, settings }
  return { settings, own: null, before: choosesWeather(patch) || patch.weatherChanges === false ? null : choices.before }
}

/** The room has another season or weather: it is shown and heard, but the player's own choice is what stays saved. */
export const followRoom = (choices: Choices, climate: Climate, turn: ClimateTurn): Choices => {
  const { settings, own, before } = choices
  // Somebody may have changed the wind only.
  const chosen = turn === 'byItself' ? before ?? skyOf(settings) : isSameSky(climate, settings) ? before : null
  return { settings: updateSettings(settings, climate), own: own ?? climateOf(asChosen(choices)), before: chosen }
}

/** The weather has changed by itself. The next walk begins with the one that the player chose. */
export const followSky = (choices: Choices, event: WeatherEvent): Choices =>
  ({ ...choices, settings: updateSettings(choices.settings, skyOf(event)), before: choices.before ?? skyOf(choices.settings) })

/** Alone again, the season and the weather of the room stay until the player chooses others: they are theirs now. */
export const walkAlone = (choices: Choices): Choices => ({ ...choices, own: null })

export const toSave = (choices: Choices): Settings => (choices.own ? { ...choices.settings, ...choices.own } : asChosen(choices))
