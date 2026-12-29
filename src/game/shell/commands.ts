import { SEASONS, weathersOf, type Settings } from '../../config/settings'
import type { Action } from '../../player/input'
import type { Simulation } from '../simulation'
import { Pushing, type PushKey } from '../systems/pushing'
import { Sitting } from '../systems/sitting'

/** What keys and buttons can ask for. */
export interface Commanded {
  readonly settings: Settings
  /** Null until the forest has grown. */
  readonly simulation: Simulation | null
  change(patch: Partial<Settings>): void
  /** Open it, or close it again. */
  switchBackpack(): void
  switchMenu(): void
  /** The line for cheats. */
  switchTerminal(): void
  /** Forget what fingers are holding, on the screen and on a controller. */
  releaseDevices(): void
}
type Command = (game: Commanded) => void

const following = <T>(all: readonly T[], now: T): T => all[(all.indexOf(now) + 1) % all.length]!
/** Something that the player does in the forest. */
const doing = (act: (sim: Simulation) => void): Command => ({ simulation }) => { if (simulation) act(simulation) }
const sits = (sim: Simulation): boolean => sim.get(Sitting).isSitting
/** The same for what takes somebody who stands: on a seat hands and tools have too little room. */
const standing = (act: (sim: Simulation) => void): Command => doing((sim) => { if (!sits(sim)) act(sim) })
/** Whoever sits only gets up. */
const press = (sim: Simulation, key: PushKey): void => { if (!sim.get(Sitting).rise()) sim.get(Pushing).press(key) }

/** What becomes of every action, whether a key, a finger or a controller asks for it. One entry each, by the alphabet. */
export const COMMANDS: Readonly<Record<Action, Command>> = {
  backpack: (game) => game.switchBackpack(),
  cancel: (game) => {
    game.releaseDevices()
    game.simulation?.gear.cancel()
    game.simulation?.get(Pushing).cancel()
  },
  drop: standing(({ gear }) => gear.putDown()),
  // A tap kicks. Whoever holds it in front of a rock pushes.
  kick: doing((sim) => press(sim, 'kick')),
  kickEnd: doing((sim) => sim.get(Pushing).release('kick')),
  menu: (game) => game.switchMenu(),
  nextSeason: (game) => game.change({ season: following(SEASONS, game.settings.season) }),
  nextWeather: (game) => game.change({ weather: following(weathersOf(game.settings.season), game.settings.weather) }),
  primaryEnd: doing((sim) => {
    sim.gear.primaryEnd(sim.player.motion)
    sim.get(Pushing).release('primary')
  }),
  // Empty hands have nothing to hit with, but there are still the boots.
  primaryStart: doing((sim) => { if (sim.gear.isEmptyHanded) press(sim, 'primary'); else if (!sits(sim)) sim.gear.primaryStart() }),
  prop: standing(({ gear }) => gear.standUp()),
  secondary: standing(({ gear }) => gear.secondary()),
  sit: doing((sim) => sim.get(Sitting).switch()),
  stow: doing(({ gear }) => gear.stowHeld()),
  terminal: (game) => game.switchTerminal(),
  use: standing(({ gear }) => gear.use()),
  useEnd: doing(({ gear }) => gear.useEnd()),
}
