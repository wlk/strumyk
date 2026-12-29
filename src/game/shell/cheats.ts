import type { Cheat } from '../../ui/commandLine'
import { WISHES } from '../../ui/messages'
import type { Simulation } from '../simulation'
import { SpareStones } from '../systems/spareStones'

/** What a command said: `over` the picture, where the walk goes on, or `inside` the terminal, which stays open. */
export type Answer = { readonly over: string } | { readonly inside: string }

/** What becomes of every command. One entry each, by the alphabet. */
export const DOES: Readonly<Record<Cheat, (sim: Simulation) => Answer>> = {
  'give-me-stones': (sim) => ({ over: WISHES[sim.get(SpareStones).give()] }),
  help: () => ({ inside: 'Type a command, or click on it. Tab completes it, and the arrow up brings back the last one.' }),
}
