import type { AmbienceState } from '../../audio/ambience'
import type { Listener } from '../../audio/birds'
import { choirIn } from '../../config/fauna'
import type { Settings } from '../../config/settings'
import { halfWidth, streamDistance } from '../../world/stream'
import type { Simulation } from '../simulation'
import { Sitting } from '../systems/sitting'

/** Where one listens to the stream, metres up (-) and down (+) from the ears. */
const LISTENED = [-1, 0, 1, 2] as const

const streamMiddle = (x: number): number => -streamDistance(x, 0)

/** How fast the stream runs near this place, m/s: rapids are heard over still water next to them. */
const speedNear = ({ water: { sim } }: Simulation, x: number): number => Math.max(...LISTENED.map((offset) => {
  const { x: vx, z: vz } = sim.velocityAt(x + offset, streamMiddle(x + offset))
  return Math.hypot(vx, vz)
}))

/** The ears of the player. */
export const listenerOf = ({ player: { feet: { x, z } } }: Simulation, yaw: number): Listener => ({ x, z, yaw })

/** What is heard all the time where the ears are. */
export const soundscapeOf = (sim: Simulation, settings: Settings, listener: Listener): AmbienceState => {
  const { x, z } = listener
  return {
    env: sim.environment, streamDistance: Math.abs(streamDistance(x, z)) - halfWidth(x), streamSpeed: speedNear(sim, x), choir: choirIn(settings), listener,
    stillness: sim.get(Sitting).stillness,
  }
}
