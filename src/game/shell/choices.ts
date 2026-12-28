import { updateSettings, type Settings } from '../../config/settings'
import type { Climate } from '../shared/messages'

/** The part of the settings that belongs to the room and not to the player. */
const CLIMATE: readonly (keyof Climate)[] = ['season', 'weather', 'intensity', 'wind', 'flow']
export const climateOf = ({ season, weather, intensity, wind, flow }: Settings): Climate => ({ season, weather, intensity, wind, flow })
export const concernsClimate = (patch: Partial<Settings>): boolean => CLIMATE.some((key) => key in patch)

export interface Choices {
  /** What is in force. */
  readonly settings: Settings
  /** Season and weather of the player's own choice, while a room has others. They are what is saved. */
  readonly own: Climate | null
}

/** What the player chose themselves is theirs, also in a room. */
export const choose = ({ settings, own }: Choices, patch: Partial<Settings>): Choices =>
  ({ settings: updateSettings(settings, patch), own: concernsClimate(patch) ? null : own })

/** The room has another season or weather: it is shown and heard, but the player's own choice is what stays saved. */
export const followRoom = ({ settings, own }: Choices, climate: Climate): Choices =>
  ({ settings: updateSettings(settings, climate), own: own ?? climateOf(settings) })

/** Alone again, the weather of the room stays until the player chooses another one: it is theirs now. */
export const walkAlone = ({ settings }: Choices): Choices => ({ settings, own: null })

export const toSave = ({ settings, own }: Choices): Settings => (own ? { ...settings, ...own } : settings)
