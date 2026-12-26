import { localOf, TOWER } from '../site'
import { SITE_LEVEL } from '../terrain'

/** Height of what catches falling leaves and drops above the ground: the first floor of the tower. */
export const shelterHeight = (x: number, z: number): number => {
  const [a, b] = localOf(TOWER, x, z)
  const inRoom = Math.abs(a) < TOWER.inner && b > -TOWER.inner && b < TOWER.inner - TOWER.stairs
  return inRoom ? SITE_LEVEL + TOWER.floors[1] : -Infinity
}
