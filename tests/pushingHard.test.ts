import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { Pushing } from '../src/game/systems/pushing'
import { STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { SIDES } from '../src/player/skeleton'
import { beyondHuman } from './handScene'
import { growForest, stoneOf, YAW } from './kickScene'
import { holding, hugeRock, layAhead, pushed, wayOf, type Pushed } from './pushScene'
import { ofType } from './session'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

const noticesOf = (moments: readonly Pushed[]): readonly string[] => ofType(moments.flatMap(({ events }) => events), 'notice').map(({ notice }) => notice)
const between = (moments: readonly Pushed[], from: number, to = Infinity): readonly Pushed[] => moments.filter(({ time }) => time > from && time < to)
/** Walks up to boulders until there is one that is high enough for the hands. Returns where the player looks then. */
const inFrontOfBoulder = (): number => {
  for (const [n, { x, z, scale }] of sim.layout.boulders.filter(({ scale }) => scale > 0.35 && scale < 3).entries()) {
    const yaw = ((n % 4) * Math.PI) / 2
    sim.teleport(x + Math.sin(yaw) * (scale + 1.6), z + Math.cos(yaw) * (scale + 1.6))
    for (let t = 0; t < 2; t += STEP) sim.step({ ...IDLE, yaw, forward: t < 1.6 ? 1 : 0 }, -0.5)
    if (!sim.footwork.kickTarget() && sim.hands.meetsBoulder(sim.player.feet.y)) return yaw
  }
  throw new Error('No boulder that is high enough')
}

describe('the strength of somebody who pushes', () => {
  it('is enough for the heaviest rock that lies in the forest by itself', () => {
    const stone = stoneOf(99)
    expect(stone.mass).toBeGreaterThan(38)
    const moments = pushed(sim, { stone, holds: 5 })
    expect(wayOf(moments)).toBeGreaterThan(0.6)
    expect(noticesOf(moments)).toEqual([])
  })

  it('takes a rock of 30 kg along by a good step in three seconds', () => {
    expect(wayOf(pushed(sim, { stone: stoneOf(30), holds: 3 }))).toBeGreaterThan(0.65)
  })
})

describe('a rock that is too heavy', () => {
  it('stays where it is, however long somebody strains against it, and the player is told so once', () => {
    const stone = hugeRock(sim)
    expect(stone.mass).toBeGreaterThan(50)
    const moments = pushed(sim, { stone, holds: 5 })
    expect(length(sub(moments.at(-1)!.stone, moments[0]!.stone))).toBeLessThan(0.01)
    expect(moments.at(-1)!.pressing).toBe(true)
    expect(noticesOf(moments)).toEqual(['wontMove'])
    // The body does not stand still: it heaves.
    const heads = between(moments, 2).map(({ pose }) => pose.get('head')!.position.x)
    expect(Math.max(...heads) - Math.min(...heads)).toBeGreaterThan(0.03)
  })

  it('sleeps on when the hands let go of it', () => {
    const stone = hugeRock(sim)
    layAhead(sim, stone)
    for (let t = 0; t < 3; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -0.7)
    expect(stone.body.isSleeping()).toBe(true)
    sim.get(Pushing).press('kick')
    for (let t = 0; t < 2; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -0.7)
    expect(sim.hands.shoving?.item).toBe(stone)
    sim.get(Pushing).release('kick')
    expect(stone.body.isSleeping()).toBe(true)
  })

  it('nothing is said about one that moves', () => {
    expect(noticesOf(pushed(sim, { stone: stoneOf(20), holds: 3 }))).toEqual([])
  })
})

describe('somebody who pushes', () => {
  it('is low behind the rock with both hands on it, and all of the body can do that', () => {
    for (const mass of [12, 20]) {
      const stone = stoneOf(mass)
      for (const { pose, stone: at, feet } of between(pushed(sim, { stone, holds: 3 }), 1.2)) {
        for (const side of SIDES) {
          // From the middle of the rock to its edge, and then half a hand up to the wrist.
          expect(length(sub(pose.get(`${side}:hand`)!.position, at)), side).toBeLessThan(0.35)
          // A rock that leans on a bump takes the wrists along for a moment.
          expect(beyondHuman(pose, side).beyond, side).toBeLessThan(15)
        }
        expect(pose.get('chest')!.position.y - feet.y).toBeLessThan(0.95)
      }
    }
  })

  it('faces a rock that hardly moves: small steps to the side do not swing the hips and the bent body around', () => {
    const faces: boolean[] = []
    pushed(sim, { stone: stoneOf(28), holds: 3, during: () => { if (sim.hands.shoving?.leaning) faces.push(sim.hands.lunge !== null); return {} } })
    expect(faces.length).toBeGreaterThan(60)
    expect(faces.every(Boolean)).toBe(true)
  })

  it('first lays down what the hands are still busy with, and pushes then', () => {
    const [held, stone] = [stoneOf(3), stoneOf(14)]
    const go = (seconds: number, crouch = false): void => { for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw: YAW, crouch }, -0.9) }
    holding(sim, held, () => {
      layAhead(sim, stone)
      go(1, true)
      sim.gear.putDown()
      expect(sim.hands.work.laying?.item).toBe(held)
      go(0.3)
      sim.get(Pushing).press('kick')
      go(3)
      expect(sim.hands.work.laying).toBeNull()
      expect(held.body.isDynamic()).toBe(true)
      expect(sim.hands.shoving?.item).toBe(stone)
      sim.get(Pushing).release('kick')
      go(0.8)
    })
  })

  it('neither kicks nor pushes when the keys are lost', () => {
    const stone = stoneOf(9)
    const pushing = sim.get(Pushing)
    for (const after of [0.1, 1]) {
      const from = layAhead(sim, stone)
      pushing.press('kick')
      for (let t = 0; t < after; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -0.7)
      pushing.cancel()
      const at = stone.body.translation()
      for (let t = 0; t < 1; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -0.7)
      expect(sim.hands.shoving).toBeNull()
      // It still rolls a little, on some ground up to 4 cm. A stone that is pushed on goes 70 cm in this time.
      expect(length(sub(stone.body.translation(), at)), `after ${after} s, from ${from.x}`).toBeLessThan(0.08)
      expect(ofType(sim.takeEvents(), 'strike')).toEqual([])
    }
  })
})

describe('a rock that belongs to the ground', () => {
  it('is pushed in vain, with flat hands on it', () => {
    const yaw = inFrontOfBoulder()
    const go = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw }, -0.5) }
    sim.get(Pushing).press('kick')
    go(3.5)
    expect(sim.hands.shoving?.item).toBeNull()
    expect(ofType(sim.takeEvents(), 'notice').map(({ notice }) => notice)).toEqual(['wontMove'])
    const { feet } = sim.player
    go(1)
    expect(length(sub(sim.player.feet, feet))).toBeLessThan(0.03)
    sim.get(Pushing).release('kick')
    go(1)
    expect(length(sim.hands.bendAt())).toBeLessThan(0.05)
  })

  it('with something in the hand they set a boot against it, also in vain', () => {
    holding(sim, stoneOf(3), () => {
      const yaw = inFrontOfBoulder()
      const go = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw }, -0.5) }
      sim.takeEvents()
      sim.get(Pushing).press('kick')
      go(3.5)
      expect(sim.footwork.isAgainst).toBe(true)
      expect(ofType(sim.takeEvents(), 'notice').map(({ notice }) => notice)).toEqual(['wontMove'])
      sim.get(Pushing).release('kick')
      go(1)
      expect(sim.footwork.swingAt()).toBeNull()
    })
  })
})
