import type { AmbienceState } from '../../audio/ambience'
import type { Listener } from '../../audio/fromAfar'
import { landAt } from '../../audio/surroundings/land'
import { choirIn, insectsIn } from '../../config/fauna'
import type { Settings } from '../../config/settings'
import { daylightAt } from '../../world/daylight'
import { halfWidth, streamDistance } from '../../world/stream'
import type { Simulation } from '../simulation'
import { Sitting } from '../systems/sitting'
import { Watching } from '../systems/watching'
import { Woods } from '../systems/woods'

/** Where one listens to the stream, metres up (-) and down (+) from the ears. */
const LISTENED = [-1, 0, 1, 2] as const

/** With so many bumblebees around, the air is as full of insects as it gets. */
const BUSY = 4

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
  const onFoot = sim.get(Watching).onlooker === null
  return {
    env: sim.environment, streamDistance: Math.abs(streamDistance(x, z)) - halfWidth(x), streamSpeed: speedNear(sim, x), choir: choirIn(settings), listener, land: landAt(x, z),
    wetTrees: sim.get(Woods).forest.usual.wet, insects: Math.min(1, insectsIn(settings).bumblebee / BUSY), sky: onFoot ? daylightAt(sim.player.feet) : 1, onFoot,
    stillness: sim.get(Sitting).stillness,
  }
}
