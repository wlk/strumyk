import { describe, expect, it } from 'vitest'
import { climateOf, DEFAULT_SETTINGS } from '../src/config/settings'
import { choose, concernsClimate, followRoom, followSky, toSave, walkAlone, type Choices } from '../src/game/shell/choices'

const MINE: Choices = { settings: { ...DEFAULT_SETTINGS, season: 'spring', weather: 'rain', volume: 0.3 }, own: null }
const OF_ROOM = { season: 'winter', weather: 'snow', intensity: 0.9, wind: 0.1, flow: 2, weatherChanges: false } as const

describe('season and weather of a room', () => {
  it('are in force, while the own choice stays saved', () => {
    const together = followRoom(MINE, OF_ROOM, false)
    expect(climateOf(together.settings)).toEqual(OF_ROOM)
    expect(toSave(together)).toEqual(MINE.settings)
    // The room changes them again: what was saved is still the player's own.
    expect(toSave(followRoom(together, { ...OF_ROOM, wind: 1 }, false))).toEqual(MINE.settings)
  })

  it('leave everything else to the player', () => {
    const louder = choose(followRoom(MINE, OF_ROOM, false), { volume: 0.8 })
    expect(louder.settings).toMatchObject({ ...OF_ROOM, volume: 0.8 })
    expect(toSave(louder)).toEqual({ ...MINE.settings, volume: 0.8 })
  })

  it('are the own choice as soon as the player changes them, or walks on alone', () => {
    const together = followRoom(MINE, OF_ROOM, false)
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

  it('is not taken for the own choice when the player only changes the wind, the stream or the season', () => {
    const windy = choose(choose(sunny, { wind: 0.9 }), { flow: 3 })
    expect(windy.settings).toMatchObject({ weather: 'clear', intensity: 0.4, wind: 0.9, flow: 3 })
    expect(toSave(windy)).toEqual({ ...MINE.settings, wind: 0.9, flow: 3 })
    expect(toSave(choose(windy, { season: 'autumn' }))).toEqual({ ...MINE.settings, wind: 0.9, flow: 3, season: 'autumn' })
    // The weather goes on, and still nothing of it is saved.
    expect(toSave(followSky(windy, { type: 'weather', weather: 'fog', intensity: 0.6 }))).toEqual({ ...MINE.settings, wind: 0.9, flow: 3 })
  })

  it('is the own choice as soon as the player chooses it, or how strong it is', () => {
    expect(toSave(choose(sunny, { weather: 'clear' }))).toMatchObject({ weather: 'clear', intensity: 0.4 })
    expect(toSave(choose(sunny, { intensity: 0.9 }))).toMatchObject({ weather: 'clear', intensity: 0.9 })
  })

  it('does not become the own choice when a room is opened, was not found or is left', () => {
    expect(toSave(walkAlone(sunny))).toEqual(MINE.settings)
    expect(walkAlone(sunny).settings).toEqual(sunny.settings)
    expect(toSave(choose(walkAlone(sunny), { volume: 0.1 }))).toEqual({ ...MINE.settings, volume: 0.1 })
  })

  it('is no choice of the others in a room either', () => {
    const together = followRoom(MINE, OF_ROOM, false)
    const cleared = followRoom(together, { ...OF_ROOM, weather: 'clear', intensity: 0.4 }, true)
    expect(cleared.settings).toMatchObject({ season: 'winter', weather: 'clear', intensity: 0.4 })
    expect(toSave(cleared)).toEqual(MINE.settings)
    // Somebody there changes only the wind. It is still the weather of the sky.
    const windy = followRoom(cleared, { ...OF_ROOM, weather: 'clear', intensity: 0.4, wind: 0.8 }, false)
    expect(toSave(choose(windy, { flow: 3 }))).toEqual({ ...MINE.settings, ...OF_ROOM, wind: 0.8, flow: 3 })
    expect(toSave(walkAlone(cleared))).toEqual({ ...MINE.settings, ...OF_ROOM })
    // Until somebody chooses another one.
    const foggy = followRoom(cleared, { ...OF_ROOM, weather: 'fog', intensity: 0.6 }, false)
    expect(toSave(walkAlone(foggy))).toEqual({ ...MINE.settings, ...OF_ROOM, weather: 'fog', intensity: 0.6 })
  })

  it('is no choice of whoever comes into the room when it is there already', () => {
    const misty = { ...OF_ROOM, season: 'autumn', weather: 'fog' } as const
    const inMist = followRoom(MINE, misty, true)
    expect(inMist.settings).toMatchObject(misty)
    const kept = { ...MINE.settings, ...misty, weather: MINE.settings.weather, intensity: MINE.settings.intensity }
    expect(toSave(choose(walkAlone(inMist), { volume: 0.1 }))).toEqual({ ...kept, volume: 0.1 })
    expect(toSave(choose(inMist, { wind: 0.9 }))).toEqual({ ...kept, wind: 0.9 })
    // The next one that comes by itself does not make a choice of it either.
    const cleared = followRoom(inMist, { ...misty, weather: 'clear', intensity: 0.4 }, true)
    expect(toSave(walkAlone(cleared))).toEqual(kept)
  })

  it('is what others in a room have chosen as well: there everything becomes the own choice at once', () => {
    const together = followRoom(sunny, OF_ROOM, false)
    expect(toSave(together)).toEqual(MINE.settings)
    expect(toSave(choose(together, { wind: 0.7 }))).toEqual({ ...together.settings, wind: 0.7 })
  })
})
