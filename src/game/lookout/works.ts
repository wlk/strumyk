import { vec3, type Vec3 } from '../../core/math'
import type { Item } from '../../physics/physicsWorld'
import type { Layout } from '../../world/layout'
import { isSpareStone } from '../../world/thingNumbers'
import type { Simulation } from '../simulation'
import { Building } from '../systems/building'

/** Changes further away than this are another place, metres. */
export const WORKS_REACH = 22
/** The ground is asked in steps of so many metres, and has been changed where it is so much higher or lower. */
const GROUND = { step: 0.5, least: 0.05 } as const
/**
 * Rocks that lie further than this from where they grew, metres, and so close to so many others of their kind, were put there. One or two have
 * rolled down the stream, and lighter things drift on it.
 */
const PILE = { carried: 1.5, around: 1.1, others: 3 } as const

const wasCarried = (layout: Layout, { id, kind, body }: Item): boolean => {
  const [grown, now] = [layout.items[id], body.translation()]
  return kind === 'rock' && grown !== undefined && Math.hypot(now.x - grown.x, now.z - grown.z) > PILE.carried
}

/** Everything that this player and the others in the room have changed around a place: ground, mud, wood that stands, and rocks. */
export const worksAround = (sim: Simulation, { x, z }: Vec3): readonly Vec3[] => {
  const { ground, physics, layout } = sim
  const isNear = (place: Vec3): boolean => Math.hypot(place.x - x, place.z - z) < WORKS_REACH
  const works: Vec3[] = []
  for (let dx = -WORKS_REACH; dx <= WORKS_REACH; dx += GROUND.step) for (let dz = -WORKS_REACH; dz <= WORKS_REACH; dz += GROUND.step) {
    if (Math.abs(ground.changeAt(x + dx, z + dz)) > GROUND.least && Math.hypot(dx, dz) < WORKS_REACH) works.push(vec3(x + dx, ground.heightAt(x + dx, z + dz), z + dz))
  }
  const lying = [...physics.items.values()].filter((item) => !physics.isTaken(item.id) && item.body.isEnabled() && isNear(item.body.translation()))
  for (const item of lying) if (physics.isFast(item) || isSpareStone(layout, item.id)) works.push(item.body.translation())
  const carried = lying.filter((item) => wasCarried(layout, item)).map(({ body }) => body.translation())
  const isInPile = (rock: Vec3): boolean => carried.filter((other) => Math.hypot(other.x - rock.x, other.z - rock.z) < PILE.around).length > PILE.others
  works.push(...carried.filter(isInPile))
  for (const { at } of sim.get(Building).daub.all) works.push(at)
  return works.filter(isNear)
}
