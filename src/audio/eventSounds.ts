import type { EnvironmentState } from '../config/environment'
import { handleWith, type GameEvent, type Handlers } from '../game/events'
import type { Ambience } from './ambience'
import type { Listener } from './fromAfar'

/** Who hears it, and what the forest is like around them. */
export interface Ear {
  readonly listener: Listener
  readonly env: EnvironmentState
}

const apart = ({ x, z }: { readonly x: number; readonly z: number }, { listener }: Ear): number => Math.hypot(x - listener.x, z - listener.z)
/** Makes no sound of its own: there is something to read instead, or what it hits is heard. */
const silent = (): void => {}

/** What every event sounds like. One entry each, by the alphabet: the compiler asks for the sound of a new one. */
const SOUNDS: Required<Handlers<readonly [ambience: Ambience, ear: Ear]>> = {
  brush: ({ leaves, twigs, sprinkles, position }, ambience, ear) => {
    ambience.brush(leaves, twigs, apart(position, ear))
    ambience.patter(sprinkles.reduce((sum, { drops }) => sum + drops, 0), apart(position, ear))
  },
  call: ({ voice, position }, ambience, { listener }) => ambience.cry(voice, position, listener),
  discovery: silent,
  flush: (_event, ambience) => ambience.flush(),
  grab: (_event, ambience) => ambience.rustle(),
  ice: ({ strength, opened, position }, ambience, ear) => ambience.ice(strength, opened, apart(position, ear)),
  impact: ({ surface, strength, position }, ambience, ear) => ambience.knock(surface, strength, apart(position, ear)),
  leaves: ({ depth, position }, ambience, ear) => ambience.leaves(depth, apart(position, ear)),
  notice: silent,
  plop: ({ strength, position }, ambience, ear) => ambience.plop(strength, apart(position, ear)),
  scrape: ({ strength, position }, ambience, ear) => ambience.scrape(strength, apart(position, ear)),
  shake: ({ drops, snow }, ambience, { env }) => ambience.shake(drops, snow, env.understorey),
  soil: ({ action, position }, ambience, ear) => ambience.soil(action, apart(position, ear)),
  splash: ({ strength, size, position, drops }, ambience, ear) => ambience.splash(strength, size, apart(position, ear), drops),
  step: ({ surface, pace, leaves, position }, ambience, ear) => ambience.step(surface, pace, leaves, apart(position, ear)),
  stir: ({ act, strength, leaves, isWet, position }, ambience, ear) => ambience.stir(act, strength, leaves, isWet, apart(position, ear)),
  strike: silent,
  swing: (_event, ambience) => ambience.swing(),
  // Rain and wind are heard as the forest gets them, little by little.
  weather: silent,
}

export const soundOf = (event: GameEvent, ambience: Ambience, ear: Ear): void => handleWith(SOUNDS, event, ambience, ear)
