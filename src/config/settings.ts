import { clamp } from '../core/math'
import { cleanName } from './playerName'

export const SEASONS = ['spring', 'summer', 'autumn', 'lateAutumn', 'winter'] as const
export const WEATHERS = ['clear', 'overcast', 'fog', 'rain', 'snow'] as const
export const QUALITIES = ['low', 'medium', 'high'] as const
export type Season = (typeof SEASONS)[number]
export type Weather = (typeof WEATHERS)[number]
export type Quality = (typeof QUALITIES)[number]

const DRY: readonly Weather[] = ['clear', 'overcast', 'fog']
/** Snow falls when it is cold and rain when it is not; late autumn can have both. */
const WEATHERS_OF: Readonly<Record<Season, readonly Weather[]>> = {
  spring: [...DRY, 'rain'], summer: [...DRY, 'rain'], autumn: [...DRY, 'rain'], lateAutumn: [...DRY, 'rain', 'snow'], winter: [...DRY, 'snow'],
}
export const weathersOf = (season: Season): readonly Weather[] => WEATHERS_OF[season]

/** Weather that does not fit the season becomes what would fall from the sky instead. */
const fitting = (season: Season, weather: Weather): Weather =>
  weathersOf(season).includes(weather) ? weather : weather === 'snow' ? 'rain' : 'snow'

export interface Settings {
  readonly season: Season
  readonly weather: Weather
  /** Strength of the chosen weather: fog thickness, rain or snow rate. */
  readonly intensity: number
  readonly wind: number
  /** Multiplier on the water entering the stream. */
  readonly flow: number
  /** Another weather comes by itself after some minutes, and goes again. */
  readonly weatherChanges: boolean
  readonly quality: Quality
  /** Volume of everything but the music: stream, weather, birds, steps, impacts. */
  readonly volume: number
  readonly effectsOn: boolean
  /** Volume of the music. */
  readonly music: number
  readonly musicOn: boolean
  readonly sensitivity: number
  /** The round map in the corner, with the compass. */
  readonly mapOn: boolean
  /** What the player is called. Others read it above their head, and it decides what they wear. Empty before the first start. */
  readonly name: string
}

/** Late autumn in fog is what the photos show. */
export const DEFAULT_SETTINGS: Settings = Object.freeze({
  season: 'lateAutumn',
  weather: 'fog',
  intensity: 0.5,
  wind: 0.25,
  flow: 1,
  weatherChanges: true,
  quality: 'high',
  volume: 0.7,
  effectsOn: true,
  music: 0.5,
  musicOn: true,
  sensitivity: 1,
  mapOn: true,
  name: '',
})

/** Most phones and tablets could not draw more smoothly. */
const ON_HANDHELD: Partial<Settings> = { quality: 'low' }
/** Development versions run in the background and in tests, often several at once: they are heard only after a box is ticked. */
const IN_DEVELOPMENT: Partial<Settings> = { musicOn: false, effectsOn: false }

export const defaultsFor = ({ handheld, development }: { readonly handheld: boolean; readonly development: boolean }): Settings =>
  Object.freeze({ ...DEFAULT_SETTINGS, ...(handheld ? ON_HANDHELD : {}), ...(development ? IN_DEVELOPMENT : {}) })

export const RANGES = {
  intensity: [0, 1],
  wind: [0, 1],
  flow: [0.2, 6],
  volume: [0, 1],
  music: [0, 1],
  sensitivity: [0.2, 3],
} as const satisfies Partial<Record<keyof Settings, readonly [number, number]>>

export const SWITCHES = ['weatherChanges', 'effectsOn', 'musicOn', 'mapOn'] as const satisfies readonly (keyof Settings)[]
export type Switch = (typeof SWITCHES)[number]

/** The settings that belong to a room and not to a player: they change the forest itself. */
export const CLIMATE = ['season', 'weather', 'intensity', 'wind', 'flow', 'weatherChanges'] as const satisfies readonly (keyof Settings)[]
export type Climate = Pick<Settings, (typeof CLIMATE)[number]>
export const climateOf = ({ season, weather, intensity, wind, flow, weatherChanges }: Settings): Climate => ({ season, weather, intensity, wind, flow, weatherChanges })
export const isSameClimate = (a: Climate, b: Climate): boolean => CLIMATE.every((key) => a[key] === b[key])
/** Whether the sky is the same, however the wind blows and the stream runs below it. */
export const isSameSky = (a: Climate, b: Climate): boolean => a.season === b.season && a.weather === b.weather && a.intensity === b.intensity
/** Whether the forest looks the same with both. */
export const isSameWeather = (a: Climate, b: Climate): boolean => isSameSky(a, b) && a.wind === b.wind && a.flow === b.flow

/** Development has its own: what it stored while sound was still on by default would switch the sound on again. */
export const STORAGE_KEY = import.meta.env.DEV ? 'strumyk.settings.development.v1' : 'strumyk.settings.v1'

type Raw = Record<string, unknown>
export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback

const numberIn = (value: unknown, [lo, hi]: readonly [number, number], fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, lo, hi) : fallback

const booleanOf = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)

const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

export const parseSettings = (input: unknown, fallback: Settings = DEFAULT_SETTINGS): Settings => {
  const raw: Raw = isRecord(input) ? input : {}
  const season = oneOf(raw.season, SEASONS, fallback.season)
  return {
    season,
    weather: fitting(season, oneOf(raw.weather, WEATHERS, fallback.weather)),
    quality: oneOf(raw.quality, QUALITIES, fallback.quality),
    intensity: numberIn(raw.intensity, RANGES.intensity, fallback.intensity),
    wind: numberIn(raw.wind, RANGES.wind, fallback.wind),
    flow: numberIn(raw.flow, RANGES.flow, fallback.flow),
    weatherChanges: booleanOf(raw.weatherChanges, fallback.weatherChanges),
    volume: numberIn(raw.volume, RANGES.volume, fallback.volume),
    effectsOn: booleanOf(raw.effectsOn, fallback.effectsOn),
    music: numberIn(raw.music, RANGES.music, fallback.music),
    musicOn: booleanOf(raw.musicOn, fallback.musicOn),
    sensitivity: numberIn(raw.sensitivity, RANGES.sensitivity, fallback.sensitivity),
    mapOn: booleanOf(raw.mapOn, fallback.mapOn),
    name: cleanName(raw.name) ?? fallback.name,
  }
}

export const updateSettings = (current: Settings, patch: Partial<Settings>): Settings =>
  parseSettings({ ...current, ...patch }, current)

/** What is heard: a switched off sound keeps its volume for later. */
export const loudness = ({ music, musicOn, volume, effectsOn }: Settings): { readonly music: number; readonly effects: number } =>
  ({ music: musicOn ? music : 0, effects: effectsOn ? volume : 0 })

const fromText = (key: string, text: string): unknown => {
  if (key in RANGES && text.trim() !== '') return Number(text)
  if ((SWITCHES as readonly string[]).includes(key) && (text === 'true' || text === 'false')) return text === 'true'
  return text
}

const fromQuery = (search: string): Raw =>
  Object.fromEntries([...new URLSearchParams(search)].map(([key, value]) => [key, fromText(key, value)]))

const stored = (storage: SettingsStorage | null): unknown => {
  try {
    return JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null')
  } catch (error) {
    console.warn('Saved settings could not be read, using defaults.', error)
    return null
  }
}

/** Stored settings first, then URL parameters on top. Bad data never throws. */
export const loadSettings = (storage: SettingsStorage | null, search: string, defaults: Settings = DEFAULT_SETTINGS): Settings =>
  parseSettings(fromQuery(search), parseSettings(stored(storage), defaults))

/** Keeps a part of the settings and leaves the rest as it is stored: what the player never chose goes on following the defaults. */
export const keepSettings = (storage: SettingsStorage | null, part: Partial<Settings>): boolean => {
  try {
    const before = stored(storage)
    storage?.setItem(STORAGE_KEY, JSON.stringify({ ...(isRecord(before) ? before : {}), ...part }))
    return storage !== null
  } catch (error) {
    console.warn('Settings could not be saved.', error)
    return false
  }
}

export const saveSettings = (storage: SettingsStorage | null, settings: Settings): boolean => {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings))
    return storage !== null
  } catch (error) {
    console.warn('Settings could not be saved.', error)
    return false
  }
}
