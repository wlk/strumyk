import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, SEASONS, updateSettings, weathersOf, type Settings } from '../src/config/settings'
import { COMMANDS, type Commanded } from '../src/game/shell/commands'
import type { Simulation } from '../src/game/simulation'
import { Sitting } from '../src/game/systems/sitting'

/** Writes down what is called, on everything that a player can use. */
const recorder = (isEmptyHanded = false, isSitting = false) => {
  const calls: string[] = []
  const noting = (name: string, known: Readonly<Record<string, unknown>> = {}) => new Proxy({}, {
    get: (_target, key) => (key in known ? known[key as string] : (...told: unknown[]) => { calls.push([`${name}.${String(key)}`, ...told.filter((each) => typeof each === 'string')].join(' ')) }),
  })
  const rise = (): boolean => {
    if (isSitting) calls.push('sitting.rise')
    return isSitting
  }
  const sitting = noting('sitting', { isSitting, rise })
  const simulation = {
    gear: noting('gear', { isEmptyHanded }), footwork: noting('footwork'), player: { motion: { x: 0, y: 0, z: 0 } },
    get: (type: unknown) => (type === Sitting ? sitting : noting('pushing')),
  } as unknown as Simulation
  let settings: Settings = DEFAULT_SETTINGS
  const game: Commanded = {
    get settings() { return settings }, simulation,
    change: (patch) => { settings = updateSettings(settings, patch) },
    switchBackpack: () => { calls.push('backpack') }, switchMenu: () => { calls.push('menu') }, switchTerminal: () => { calls.push('terminal') }, releaseDevices: () => { calls.push('release') },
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

  it('sit down and stand up with the same key', () => {
    const { game, calls } = recorder()
    COMMANDS.sit(game)
    expect(calls).toEqual(['sitting.switch'])
  })

  it('make somebody who sits stand up for a kick, and leave everything alone that takes a standing player', () => {
    for (const [kick, isEmptyHanded] of [['kick', true], ['kick', false], ['primaryStart', true]] as const) {
      const { game, calls } = recorder(isEmptyHanded, true)
      COMMANDS[kick](game)
      expect(calls, kick).toEqual(['sitting.rise'])
    }
    for (const [action, isEmptyHanded] of [['use', true], ['primaryStart', false], ['secondary', false], ['drop', false]] as const) {
      const { game, calls } = recorder(isEmptyHanded, true)
      COMMANDS[action](game)
      expect(calls, action).toEqual([])
    }
  })

  it('let somebody who sits put into the backpack what is in the hand', () => {
    const { game, calls } = recorder(false, true)
    COMMANDS.stow(game)
    expect(calls).toEqual(['gear.stowHeld'])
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
    expect(calls).toEqual(['backpack', 'release', 'menu', 'terminal'])
  })
})
