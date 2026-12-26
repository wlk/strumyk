import { describe, expect, it } from 'vitest'
import { jackdaw, SEATS, startle } from '../src/sim/jackdaws'
import { createRuins } from '../src/world/ruins'
import { localOf, TOWER } from '../src/world/site'
import { SITE_LEVEL } from '../src/world/terrain'

const sitting = SEATS.map((_, n) => jackdaw(n, null))

describe('jackdaws on the tower', () => {
  it('sit still on the walls until somebody comes', () => {
    for (const { position, flap, folded } of sitting) {
      const [a, b] = localOf(TOWER, position.x, position.z)
      expect(Math.max(Math.abs(a), Math.abs(b))).toBeLessThan(TOWER.inner + TOWER.wall)
      expect(position.y).toBeGreaterThan(SITE_LEVEL + 2)
      expect([flap, folded]).toEqual([0, 1])
    }
  })

  it('sit on stones, not in the air', () => {
    const { ruins: { stones } } = createRuins()
    for (const { position } of sitting) {
      const below = stones.filter(({ center }) => Math.hypot(center.x - position.x, center.z - position.z) < 0.3).map(({ center, half }) => position.y - center.y - half.y)
      expect(Math.min(...below.filter((gap) => gap > 0))).toBeLessThan(0.1)
    }
  })

  it('fly up, circle above the trees near the tower and never jump', () => {
    sitting.forEach((seat, n) => {
      let last = jackdaw(n, 0).position
      expect(last).toEqual(seat.position)
      for (let t = 0.05; t < 40; t += 0.05) {
        const { position } = jackdaw(n, t)
        expect(Math.hypot(position.x - last.x, position.y - last.y, position.z - last.z)).toBeLessThan(0.05 * 14)
        last = position
      }
      expect(last.y).toBeGreaterThan(SITE_LEVEL + 9)
      expect(Math.hypot(last.x - TOWER.x, last.z - TOWER.z)).toBeLessThan(35)
    })
  })

  it('look where they fly', () => {
    const [now, later] = [jackdaw(2, 12), jackdaw(2, 12.05)]
    const way = { x: later.position.x - now.position.x, z: later.position.z - now.position.z }
    expect(-Math.sin(now.yaw) * way.x - Math.cos(now.yaw) * way.z).toBeCloseTo(Math.hypot(way.x, way.z), 5)
  })
})

describe('startled jackdaws', () => {
  const beside = (metres: number) => ({ x: TOWER.x - metres, y: SITE_LEVEL, z: TOWER.z })

  it('only fly up when somebody comes close', () => {
    expect(startle(null, beside(20), 3)).toBeNull()
    expect(startle(null, beside(5), 3)).toBe(3)
  })

  it('stay in the air while somebody is there, and come back when nobody is near', () => {
    expect(startle(3, beside(3), 9)).toBe(3)
    expect(startle(3, beside(60), 9)).toBe(3)
    expect(startle(3, beside(82), 60)).toBeNull()
  })
})
