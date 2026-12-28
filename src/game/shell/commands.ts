import { SEASONS, weathersOf, type Settings } from '../../config/settings'
import type { Action } from '../../player/input'
import type { Simulation } from '../simulation'

/** What keys and buttons can ask for. */
export interface Commanded {
  readonly settings: Settings
  /** Null until the forest has grown. */
  readonly simulation: Simulation | null
  change(patch: Partial<Settings>): void
  /** Open it, or close it again. */
  switchBackpack(): void
  switchMenu(): void
  /** Forget what fingers are holding, on the screen and on a controller. */
  releaseDevices(): void
}
type Command = (game: Commanded) => void

const following = <T>(all: readonly T[], now: T): T => all[(all.indexOf(now) + 1) % all.length]!
/** Something that the player does in the forest. */
const doing = (act: (sim: Simulation) => void): Command => ({ simulation }) => { if (simulation) act(simulation) }

/** What becomes of every action, whether a key, a finger or a controller asks for it. One entry each, by the alphabet. */
export const COMMANDS: Readonly<Record<Action, Command>> = {
  backpack: (game) => game.switchBackpack(),
  cancel: (game) => {
    game.releaseDevices()
    game.simulation?.gear.cancel()
  },
  drop: doing(({ gear }) => gear.putDown()),
  kick: doing(({ footwork }) => footwork.kick()),
  menu: (game) => game.switchMenu(),
  nextSeason: (game) => game.change({ season: following(SEASONS, game.settings.season) }),
  nextWeather: (game) => game.change({ weather: following(weathersOf(game.settings.season), game.settings.weather) }),
  primaryEnd: doing(({ gear, player }) => gear.primaryEnd(player.motion)),
  // Empty hands have nothing to hit with, but there are still the boots.
  primaryStart: doing(({ gear, footwork }) => { if (gear.isEmptyHanded) footwork.kick(); else gear.primaryStart() }),
  prop: doing(({ gear }) => gear.standUp()),
  secondary: doing(({ gear }) => gear.secondary()),
  stow: doing(({ gear }) => gear.stowHeld()),
  use: doing(({ gear }) => gear.use()),
  useEnd: doing(({ gear }) => gear.useEnd()),
}
