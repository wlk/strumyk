import { describe, expect, it } from 'vitest'
import { viewDirection } from '../src/game/simulation'
import { facing, onDial, placeMark, placeMarks } from '../src/ui/dial'

const EAST = -Math.PI / 2
const close = (point: { readonly x: number; readonly y: number }, x: number, y: number) => {
  expect(point.x).toBeCloseTo(x, 6)
  expect(point.y).toBeCloseTo(y, 6)
}

describe('the round map', () => {
  it('has north at the top when the player looks north', () => {
    close(onDial(0, -10, 0), 0, -10)
    close(onDial(10, 0, 0), 10, 0)
  })

  it('always shows what lies ahead at the top', () => {
    for (const yaw of [0, 0.7, EAST, 2.9, -11]) {
      const ahead = viewDirection(yaw, 0)
      close(onDial(ahead.x * 5, ahead.z * 5, yaw), 0, -5)
    }
  })

  it('names the direction', () => {
    expect([0, EAST, Math.PI, Math.PI / 2].map(facing)).toEqual(['north', 'east', 'south', 'west'])
    expect(facing(-Math.PI / 4)).toBe('north-east')
    expect(facing(EAST + Math.PI * 8)).toBe('east')
    expect(facing(0.1)).toBe('north')
  })
})

describe('signs on the round map', () => {
  const RANGE = { radius: 30, far: 90 }

  it('stand where the place is while it is on the map', () => {
    const mark = placeMark(20, 0, 0, RANGE)!
    close(mark, 20, 0)
    expect(mark).toMatchObject({ onRim: false, strength: 1 })
  })

  it('move to the rim and fade with distance beyond it', () => {
    const [near, distant] = [placeMark(0, 40, 0, RANGE)!, placeMark(0, 80, 0, RANGE)!]
    close(near, 0, 30)
    close(distant, 0, 30)
    expect(near.onRim && distant.onRim).toBe(true)
    expect(near.strength).toBeGreaterThan(distant.strength)
    expect(distant.strength).toBeGreaterThan(0)
  })

  it('are left out when the place is far away', () => {
    expect(placeMark(-91, 0, 0, RANGE)).toBeNull()
  })

  it('do not pile up on the rim: the nearest place in a direction wins', () => {
    const at = (id: string, x: number, z: number) => ({ id, x, z })
    const places = [at('far', 80, 1), at('near', 40, 0), at('behind', -50, 0), at('gone', 200, 0), at('here', 28, 0), at('beside', 28, 1)]
    const shown = placeMarks(places, { x: 0, z: 0, yaw: 0 }, RANGE, 4).map(({ place }) => place.id)
    // The nearest comes last, so that it is drawn on top.
    expect(shown).toEqual(['behind', 'near', 'beside', 'here'])
  })
})
