import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS, defaultsFor, keepSettings, loadSettings, loudness, parseSettings, saveSettings, SEASONS, STORAGE_KEY, updateSettings, weathersOf,
} from '../src/config/settings'

const memoryStorage = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

describe('settings', () => {
  it('defaults to the season and weather seen in the photos', () => {
    expect(DEFAULT_SETTINGS.season).toBe('lateAutumn')
    expect(DEFAULT_SETTINGS.weather).toBe('fog')
  })

  it('knows which weather belongs to which season', () => {
    expect(SEASONS.filter((season) => weathersOf(season).includes('snow'))).toEqual(['lateAutumn', 'winter'])
    expect(weathersOf('winter')).not.toContain('rain')
    for (const season of SEASONS) expect(weathersOf(season), season).toEqual(expect.arrayContaining(['clear', 'overcast', 'fog']))
  })

  it('replaces weather that does not fit: snow and rain turn into each other', () => {
    expect(parseSettings({ season: 'summer', weather: 'snow' })).toMatchObject({ season: 'summer', weather: 'rain' })
    expect(parseSettings({ season: 'winter', weather: 'rain' })).toMatchObject({ season: 'winter', weather: 'snow' })
    const snowy = updateSettings(DEFAULT_SETTINGS, { season: 'winter', weather: 'snow' })
    expect(updateSettings(snowy, { season: 'spring' }).weather).toBe('rain')
    expect(updateSettings(snowy, { season: 'lateAutumn' }).weather).toBe('snow')
    expect(updateSettings(snowy, { weather: 'fog' })).toMatchObject({ season: 'winter', weather: 'fog' })
  })

  it('accepts every season with its weathers', () => {
    for (const season of SEASONS) for (const weather of weathersOf(season)) {
      expect(parseSettings({ season, weather })).toMatchObject({ season, weather })
    }
  })

  it('falls back per field on unknown, wrong-typed and non-finite values', () => {
    const parsed = parseSettings({ season: 'monsoon', weather: 7, flow: NaN, wind: 'x', volume: Infinity, quality: 'low' })
    expect(parsed).toEqual({ ...DEFAULT_SETTINGS, quality: 'low' })
  })

  it('clamps numbers into range', () => {
    expect(parseSettings({ flow: 99 }).flow).toBe(6)
    expect(parseSettings({ intensity: -4 }).intensity).toBe(0)
  })

  it('survives malformed storage content and a throwing storage', () => {
    expect(loadSettings(memoryStorage({ [STORAGE_KEY]: '{oops' }), '')).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings(memoryStorage({ [STORAGE_KEY]: '[1]' }), '')).toEqual(DEFAULT_SETTINGS)
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(loadSettings(broken, '')).toEqual(DEFAULT_SETTINGS)
    expect(saveSettings(broken, DEFAULT_SETTINGS)).toBe(false)
  })

  it('round-trips through storage, and the URL wins over storage', () => {
    const storage = memoryStorage()
    expect(saveSettings(storage, updateSettings(DEFAULT_SETTINGS, { season: 'winter', weather: 'snow' }))).toBe(true)
    expect(loadSettings(storage, '')).toMatchObject({ season: 'winter', weather: 'snow' })
    expect(loadSettings(storage, '?season=summer&flow=2')).toMatchObject({ season: 'summer', weather: 'rain', flow: 2 })
  })

  it('starts phones and tablets with a low picture quality, until something else is chosen', () => {
    const phone = defaultsFor({ handheld: true, development: false })
    expect(defaultsFor({ handheld: false, development: false })).toEqual(DEFAULT_SETTINGS)
    expect(phone).toEqual({ ...DEFAULT_SETTINGS, quality: 'low' })
    expect(loadSettings(memoryStorage(), '', phone).quality).toBe('low')
    expect(loadSettings(memoryStorage(), '?quality=high', phone).quality).toBe('high')
    const chosen = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ quality: 'medium' }) })
    expect(loadSettings(chosen, '', phone).quality).toBe('medium')
  })

  it('is silent in development until a box is ticked, and remembers that', () => {
    const silent = defaultsFor({ handheld: false, development: true })
    expect(silent).toEqual({ ...DEFAULT_SETTINGS, musicOn: false, effectsOn: false })
    expect(loudness(silent)).toEqual({ music: 0, effects: 0 })
    expect(defaultsFor({ handheld: true, development: true })).toEqual({ ...silent, quality: 'low' })

    const storage = memoryStorage()
    saveSettings(storage, updateSettings(loadSettings(storage, '', silent), { season: 'winter' }))
    expect(loudness(loadSettings(storage, '', silent))).toEqual({ music: 0, effects: 0 })
    saveSettings(storage, updateSettings(loadSettings(storage, '', silent), { musicOn: true }))
    expect(loudness(loadSettings(storage, '', silent))).toEqual({ music: DEFAULT_SETTINGS.music, effects: 0 })
    expect(loadSettings(memoryStorage(), '?effectsOn=true', silent)).toMatchObject({ musicOn: false, effectsOn: true })
  })

  it('switches music and sound effects separately and keeps their volume', () => {
    const { music, volume } = DEFAULT_SETTINGS
    expect(loudness(DEFAULT_SETTINGS)).toEqual({ music, effects: volume })
    const noMusic = updateSettings(DEFAULT_SETTINGS, { musicOn: false })
    expect(loudness(noMusic)).toEqual({ music: 0, effects: volume })
    expect(noMusic.music).toBe(music)
    expect(loudness(updateSettings(DEFAULT_SETTINGS, { effectsOn: false }))).toEqual({ music, effects: 0 })
    expect(loudness(updateSettings(noMusic, { musicOn: true }))).toEqual({ music, effects: volume })
  })

  it('has sound on for settings stored before the switches existed, and for nonsense', () => {
    const old = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ music: 0.2, volume: 0.4 }) })
    expect(loadSettings(old, '')).toMatchObject({ music: 0.2, musicOn: true, volume: 0.4, effectsOn: true })
    expect(parseSettings({ musicOn: 'maybe', effectsOn: 0 })).toEqual(DEFAULT_SETTINGS)
  })

  it('takes the switches from storage and from the URL', () => {
    const storage = memoryStorage()
    saveSettings(storage, updateSettings(DEFAULT_SETTINGS, { musicOn: false }))
    expect(loadSettings(storage, '')).toMatchObject({ musicOn: false, effectsOn: true })
    expect(loadSettings(storage, '?musicOn=true&effectsOn=false')).toMatchObject({ musicOn: true, effectsOn: false })
    expect(loadSettings(storage, '?musicOn=&effectsOn=loud')).toMatchObject({ musicOn: false, effectsOn: true })
  })

  it('shows the map until it is switched off, and remembers that', () => {
    expect(DEFAULT_SETTINGS.mapOn).toBe(true)
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ music: 0.2 }) })
    expect(loadSettings(storage, '').mapOn, 'stored before the switch existed').toBe(true)
    saveSettings(storage, updateSettings(loadSettings(storage, ''), { mapOn: false }))
    expect(loadSettings(storage, '').mapOn).toBe(false)
    expect(loadSettings(storage, '?mapOn=true').mapOn).toBe(true)
    expect(loadSettings(memoryStorage(), '?mapOn=false').mapOn).toBe(false)
    expect(parseSettings({ mapOn: 'maybe' }).mapOn).toBe(true)
  })

  it('keeps the name of the player, and takes nothing for a name that is none', () => {
    expect(DEFAULT_SETTINGS.name).toBe('')
    expect(parseSettings({ name: '  Anna   B. ' }).name).toBe('Anna B.')
    const named = updateSettings(DEFAULT_SETTINGS, { name: 'Anna' })
    expect(named.name).toBe('Anna')
    for (const bad of ['<b>Anna</b>', '', '   ', 'x'.repeat(40)]) expect(updateSettings(named, { name: bad }).name, bad).toBe('Anna')
    expect(parseSettings({ name: 7 }).name).toBe('')
    const storage = memoryStorage()
    saveSettings(storage, named)
    expect(loadSettings(storage, '').name).toBe('Anna')
    expect(loadSettings(storage, '?name=Quiet%20Heron').name).toBe('Quiet Heron')
    expect(loadSettings(storage, '?name=%3Cscript%3E').name).toBe('Anna')
  })

  it('keeps a name that was made up at the first start, and nothing else: what was never chosen follows the defaults', () => {
    const storage = memoryStorage()
    expect(keepSettings(storage, { name: 'Quiet Heron' })).toBe(true)
    const onPhone = defaultsFor({ handheld: true, development: false })
    expect(loadSettings(storage, '', onPhone)).toEqual({ ...onPhone, name: 'Quiet Heron' })
    expect(loadSettings(storage, '', DEFAULT_SETTINGS)).toEqual({ ...DEFAULT_SETTINGS, name: 'Quiet Heron' })
    // What is stored already stays.
    saveSettings(storage, { ...DEFAULT_SETTINGS, season: 'winter', weather: 'snow' })
    keepSettings(storage, { name: 'Slow Otter' })
    expect(loadSettings(storage, '')).toMatchObject({ season: 'winter', weather: 'snow', name: 'Slow Otter' })
    // Nonsense in the storage is no reason to forget the name again.
    const broken = memoryStorage({ [STORAGE_KEY]: '{oops' })
    expect(keepSettings(broken, { name: 'Shy Wren' })).toBe(true)
    expect(loadSettings(broken, '').name).toBe('Shy Wren')
    expect(keepSettings(null, { name: 'Shy Wren' })).toBe(false)
    expect(keepSettings({ getItem: () => null, setItem: () => { throw new Error('full') } }, { name: 'Shy Wren' })).toBe(false)
  })

  it('never mutates the previous settings', () => {
    const before = Object.freeze({ ...DEFAULT_SETTINGS })
    const after = updateSettings(before, { season: 'winter' })
    expect(before.season).toBe('lateAutumn')
    expect(after).not.toBe(before)
  })
})
