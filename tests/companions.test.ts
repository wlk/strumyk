import { describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { BEHIND, Companion } from '../src/game/companions'
import type { WalkerPose } from '../src/game/walkerPose'
import { STEP } from '../src/physics/physicsWorld'
import { WALKED } from '../src/player/dirt'

const ROCK = 7
/** Somebody who has got this far, metres, with the rock in the hand or without it. */
const at = (x: number, hasRock = false): WalkerPose => ({
  feet: vec3(x, 0, 0), yaw: 0, pitch: 0, eyes: vec3(0, 1.64, 0), motion: vec3(0, 0, 0), grounded: true, stride: { count: 0, progress: 0, length: 0.7 }, pace: 'walk',
  body: { crouch: 0, twist: 0, drawn: 0, stoop: 0, load: 0, onBlade: 0 }, lunge: null, climb: null, kick: null, hands: { left: null, right: null },
  held: hasRock ? [{ id: ROCK, position: vec3(x, 1, 0), rotation: { x: 0, y: 0, z: 0, w: 1 } }] : [], soil: 0, dirt: WALKED, seat: null,
})
/** What is seen of them when this step is shown. */
const seenIn = (companion: Companion, step: number): WalkerPose => {
  companion.step((step + BEHIND) * STEP)
  return companion.now
}

describe('the last poses of another player', () => {
  it('are shown in the order in which they happened, also if the network passed several on at once', () => {
    const companion = new Companion(2, at(0, true), 0)
    // A pose that was late, then the one just before the hand opened, and the one after that.
    companion.receive(at(0.1, true), 10 * STEP)
    companion.receive(at(0.3, true), 9 * STEP)
    companion.receive(at(0.4), 10 * STEP)
    const [before, after] = [seenIn(companion, 9), seenIn(companion, 10)]
    expect([before.feet.x, before.held.length]).toEqual([0.3, 1])
    expect([after.feet.x, after.held.length]).toEqual([0.4, 0])
  })

  it('tell where a thing comes out of the backpack, and not where it was in the hand before it went in', () => {
    const companion = new Companion(2, at(0, true), 0)
    companion.receive(at(1), 10 * STEP)
    companion.receive(at(2, true), 30 * STEP)
    seenIn(companion, 0)
    expect(companion.firstWith(ROCK)!.position.x).toBe(0)
    seenIn(companion, 29)
    expect(companion.firstWith(ROCK)!.position.x).toBe(2)
    companion.receive(at(3), 50 * STEP)
    seenIn(companion, 50)
    expect(companion.firstWith(ROCK)).toBeNull()
  })

  it('are no more than one for every moment, also in a hidden tab where no time passes', () => {
    const companion = new Companion(2, at(0), 0)
    for (let n = 1; n <= 500; n++) companion.receive(at(n / 1000), 0)
    expect(companion.last.feet.x).toBe(0.5)
    expect(seenIn(companion, 0).feet.x).toBe(0.5)
  })
})
