import { DEFAULT_SETTINGS, updateSettings, type Settings } from '../src/config/settings'
import { targetEnvironment, type EnvironmentState } from '../src/config/environment'

/** What the forest is like with these settings, once it has got used to them. */
export const environmentWith = (patch: Partial<Settings> = {}): EnvironmentState => targetEnvironment(updateSettings(DEFAULT_SETTINGS, patch))
