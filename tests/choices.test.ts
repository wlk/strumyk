import { describe, expect, it } from 'vitest'
import { climateOf, DEFAULT_SETTINGS } from '../src/config/settings'
import { choose, concernsClimate, followRoom, followSky, toSave, walkAlone, type Choices } from '../src/game/shell/choices'

const MINE: Choices = { settings: { ...DEFAULT_SETTINGS, season: 'spring', weather: 'rain', volume: 0.3 }, own: null }
const OF_ROOM = { season: 'winter', weather: 'snow', intensity: 0.9, wind: 0.1, flow: 2, weatherChanges: false } as const

describe('season and weather of a room', () => {
  it('are in force, while the own choice stays saved', () => {
    const together = followRoom(MINE, OF_ROOM)
    expect(climateOf(together.settings)).toEqual(OF_ROOM)
    expect(toSave(together)).toEqual(MINE.settings)
    // The room changes them again: what was saved is still the player's own.
    expect(toSave(followRoom(together, { ...OF_ROOM, wind: 1 }))).toEqual(MINE.settings)
  })

  it('leave everything else to the player', () => {
    const louder = choose(followRoom(MINE, OF_ROOM), { volume: 0.8 })
    expect(louder.settings).toMatchObject({ ...OF_ROOM, volume: 0.8 })
    expect(toSave(louder)).toEqual({ ...MINE.settings, volume: 0.8 })
  })

  it('are the own choice as soon as the player changes them, or walks on alone', () => {
    const together = followRoom(MINE, OF_ROOM)
    const changed = choose(together, { wind: 0.7 })
    expect(toSave(changed)).toEqual({ ...together.settings, wind: 0.7 })
    expect(toSave(walkAlone(together))).toEqual(together.settings)
  })

  it('are told to the others, and nothing else is', () => {
    expect(concernsClimate({ flow: 3 })).toBe(true)
    expect(concernsClimate({ weatherChanges: false })).toBe(true)
    expect(concernsClimate({ quality: 'low', music: 0.1 })).toBe(false)
  })
})

describe('weather that changed by itself', () => {
  const sunny = followSky(MINE, { type: 'weather', weather: 'clear', intensity: 0.4 })

  it('is in force, but the next walk begins with the weather that the player chose', () => {
    expect(sunny.settings).toEqual({ ...MINE.settings, weather: 'clear', intensity: 0.4 })
    expect(toSave(sunny)).toEqual(MINE.settings)
    expect(toSave(choose(sunny, { volume: 0.8 }))).toEqual({ ...MINE.settings, volume: 0.8 })
  })

  it('stays when the player wants no more changes', () => {
    expect(toSave(choose(sunny, { weatherChanges: false }))).toMatchObject({ weather: 'clear', intensity: 0.4, weatherChanges: false })
  })
})
