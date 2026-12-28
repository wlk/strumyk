import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub } from '../src/core/math'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { Pushing } from '../src/game/systems/pushing'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { IDLE, type MoveIntent } from '../src/player/player'
import { growForest, PITCH, stoneOf, YAW } from './kickScene'
import { layAhead } from './pushScene'
import { ofType } from './session'

let sim: Simulation
let pushing: Pushing
beforeAll(async () => {
  sim = await growForest()
  pushing = sim.get(Pushing)
}, 60_000)

const go = (seconds: number, intent: Partial<MoveIntent> = {}): readonly GameEvent[] => {
  const events: GameEvent[] = []
  for (let t = 0; t < seconds - STEP / 2; t += STEP) {
    sim.step({ ...IDLE, yaw: YAW, ...intent }, PITCH)
    events.push(...sim.takeEvents())
  }
  return events
}
const strikes = (events: readonly GameEvent[]): number => ofType(events, 'strike').length
const isFree = (): boolean => sim.footwork.swingAt() === null && sim.hands.shoving === null
const wayOf = (stone: Item, act: () => void): number => {
  const from = stone.body.translation()
  act()
  return length(sub(stone.body.translation(), from))
}

describe('a tap of the key by somebody who walks backwards', () => {
  it('kicks, and holds them up no more than any other kick', () => {
    /** How far they get while the key is down for a moment, metres. */
    const wayBack = (ahead: number): number => {
      const { x, z } = layAhead(sim, stoneOf(9), ahead)
      go(0.35, { forward: -1 })
      const from = sim.player.feet
      expect(Math.hypot(from.x - x, from.z - z)).toBeGreaterThan(0.2)
      pushing.press('kick')
      go(0.085, { forward: -1 })
      const way = length(sub(sim.player.feet, from))
      pushing.release('kick')
      go(1.5)
      return way
    }
    expect(wayBack(0.65)).toBeGreaterThan(wayBack(4) * 0.95)
  })
})

describe('two keys that can push', () => {
  it('the second one changes nothing: neither pressed nor let go', () => {
    const stone = stoneOf(9)
    layAhead(sim, stone)
    pushing.press('kick')
    go(1.2)
    expect(sim.hands.shoving?.item).toBe(stone)
    pushing.press('primary')
    expect(strikes(go(0.5))).toBe(0)
    pushing.release('primary')
    expect(wayOf(stone, () => { expect(strikes(go(1))).toBe(0) })).toBeGreaterThan(0.3)
    pushing.release('kick')
    go(0.5)
    expect(isFree()).toBe(true)
  })

  it('a leg that is drawn back always comes down again, whatever is pressed meanwhile', () => {
    layAhead(sim, stoneOf(9))
    pushing.press('kick')
    go(0.1)
    // Away from the rock, and the other key.
    go(0.05, { yaw: YAW + 2.5 })
    pushing.press('primary')
    go(0.05, { yaw: YAW + 2.5 })
    pushing.release('primary')
    go(1.2, { yaw: YAW + 2.5 })
    expect(sim.footwork.swingAt()).toBeNull()
    pushing.release('kick')
    // And the next kick is as good as ever.
    layAhead(sim, stoneOf(9))
    pushing.press('kick')
    pushing.release('kick')
    expect(strikes(go(0.6))).toBe(1)
  })

  it('a button that is let go without having begun anything, like that of the mouse, ends nothing', () => {
    const stone = stoneOf(9)
    layAhead(sim, stone)
    pushing.press('kick')
    go(0.1)
    pushing.release('primary')
    go(1.2)
    expect(sim.hands.shoving?.item).toBe(stone)
    pushing.release('primary')
    go(0.1)
    expect(sim.hands.shoving?.item).toBe(stone)
    pushing.release('kick')
  })
})

describe('a kick and then a push', () => {
  it('the kick lands before the hands go to the rock', () => {
    // Too heavy to be kicked out of reach.
    const stone = stoneOf(30)
    layAhead(sim, stone)
    pushing.press('kick')
    go(0.05)
    pushing.release('kick')
    go(0.05)
    pushing.press('kick')
    expect(strikes(go(1.8))).toBe(1)
    expect(sim.hands.shoving?.item).toBe(stone)
    pushing.release('kick')
    go(0.5)
    expect(isFree()).toBe(true)
  })
})
