import { CLIMATE, climateOf, updateSettings, type Climate, type Settings } from '../../config/settings'
import type { WeatherEvent } from '../systems/skies'

export const concernsClimate = (patch: Partial<Settings>): boolean => CLIMATE.some((key) => key in patch)

export interface Choices {
  /** What is in force. */
  readonly settings: Settings
  /** Season and weather of the player's own choice, while a room has others or the weather goes on by itself. They are what is saved. */
  readonly own: Climate | null
  /** Whether no room has changed them, but only the sky: then nothing is different but the weather and how strong it is. */
  readonly drifted?: boolean
}

/** Whether these changes say which weather the player wants. Whoever wants no more changes wants the one that they see. */
export const choosesWeather = (patch: Partial<Settings>): boolean => 'weather' in patch || 'intensity' in patch || patch.weatherChanges === false

/** What the player chose themselves is theirs, also in a room. The weather that came by itself is not, only because they changed the wind. */
export const choose = (choices: Choices, patch: Partial<Settings>): Choices => {
  const { own, drifted } = choices
  const settings = updateSettings(choices.settings, patch)
  if (!own || !concernsClimate(patch)) return { ...choices, settings }
  if (!drifted || choosesWeather(patch)) return { settings, own: null }
  return { settings, own: { ...climateOf(settings), weather: own.weather, intensity: own.intensity }, drifted }
}

/** The room has another season or weather: it is shown and heard, but the player's own choice is what stays saved. */
export const followRoom = ({ settings, own }: Choices, climate: Climate): Choices =>
  ({ settings: updateSettings(settings, climate), own: own ?? climateOf(settings) })

/** The weather has changed by itself. The next walk begins with the one that the player chose. */
export const followSky = (choices: Choices, { weather, intensity }: WeatherEvent): Choices =>
  ({ ...followRoom(choices, { ...climateOf(choices.settings), weather, intensity }), drifted: choices.own ? choices.drifted : true })

/** Alone again, the weather of the room stays until the player chooses another one: it is theirs now. */
export const walkAlone = ({ settings }: Choices): Choices => ({ settings, own: null })

export const toSave = ({ settings, own }: Choices): Settings => (own ? { ...settings, ...own } : settings)
