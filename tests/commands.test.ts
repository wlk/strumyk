import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, SEASONS, updateSettings, weathersOf, type Settings } from '../src/config/settings'
import { COMMANDS, type Commanded } from '../src/game/shell/commands'
import type { Simulation } from '../src/game/simulation'

/** Writes down what is called, on everything that a player can use. */
const recorder = (isEmptyHanded = false) => {
  const calls: string[] = []
  const noting = (name: string, known: Readonly<Record<string, unknown>> = {}) => new Proxy({}, {
    get: (_target, key) => (key in known ? known[key as string] : (...told: unknown[]) => { calls.push([`${name}.${String(key)}`, ...told.filter((each) => typeof each === 'string')].join(' ')) }),
  })
  const simulation = { gear: noting('gear', { isEmptyHanded }), footwork: noting('footwork'), player: { motion: { x: 0, y: 0, z: 0 } }, get: () => noting('pushing') } as unknown as Simulation
  let settings: Settings = DEFAULT_SETTINGS
  const game: Commanded = {
    get settings() { return settings }, simulation,
    change: (patch) => { settings = updateSettings(settings, patch) },
    switchBackpack: () => { calls.push('backpack') }, switchMenu: () => { calls.push('menu') }, releaseDevices: () => { calls.push('release') },
  }
  return { game, calls }
}

describe('commands', () => {
  it('kick with empty hands, and hit with something in them', () => {
    const [empty, full] = [recorder(true), recorder(false)]
    COMMANDS.primaryStart(empty.game)
    COMMANDS.primaryStart(full.game)
    expect(empty.calls).toEqual(['pushing.press primary'])
    expect(full.calls).toEqual(['gear.primaryStart'])
  })

  it('let go of everything: what fingers hold on the screen, and what was about to be done', () => {
    const { game, calls } = recorder()
    COMMANDS.cancel(game)
    expect(calls).toEqual(['release', 'gear.cancel', 'pushing.cancel'])
  })

  it('push as long as the key is held that began it, with both of them', () => {
    const { game, calls } = recorder(true)
    COMMANDS.kick(game)
    COMMANDS.kickEnd(game)
    COMMANDS.primaryStart(game)
    COMMANDS.primaryEnd(game)
    expect(calls).toEqual(['pushing.press kick', 'pushing.release kick', 'pushing.press primary', 'gear.primaryEnd', 'pushing.release primary'])
  })

  it('go through all seasons and through all weathers that a season has', () => {
    const { game } = recorder()
    const seasons = SEASONS.map(() => { COMMANDS.nextSeason(game); return game.settings.season })
    expect([...seasons].sort()).toEqual([...SEASONS].sort())
    const possible = weathersOf(game.settings.season)
    const weathers = possible.map(() => { COMMANDS.nextWeather(game); return game.settings.weather })
    expect([...weathers].sort()).toEqual([...possible].sort())
  })

  it('do no harm before there is a forest', () => {
    const { game, calls } = recorder()
    for (const command of Object.values(COMMANDS)) command({ ...game, settings: game.settings, simulation: null })
    expect(calls).toEqual(['backpack', 'release', 'menu'])
  })
})
