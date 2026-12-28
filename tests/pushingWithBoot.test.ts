import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { Pushing } from '../src/game/systems/pushing'
import { STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { growForest, otherThan, stoneOf, YAW } from './kickScene'
import { holding, hugeRock, layAhead, pushed, wayOf, type Pushed } from './pushScene'
import { ofType } from './session'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

/** How often a boot was set on the rock. */
const strokesOf = (moments: readonly Pushed[]): number => moments.filter(({ sole }, n) => sole?.isOn && !moments[n - 1]?.sole?.isOn).length
const leaning = (moments: readonly Pushed[]): readonly Pushed[] => moments.filter(({ sole }) => sole?.isOn)
const noticesOf = (moments: readonly Pushed[]): readonly string[] => ofType(moments.flatMap(({ events }) => events), 'notice').map(({ notice }) => notice)
const heightOf = ({ pose, feet }: Pushed): number => pose.get('head')!.position.y - feet.y

describe('a small rock, not worth bending down for', () => {
  it.each([2, 4])('one of about %d kg is pushed with a boot, one stretch of the leg after the other', (mass) => {
    const moments = pushed(sim, { stone: stoneOf(mass), holds: 5 })
    expect(strokesOf(moments)).toBeGreaterThan(1)
    expect(wayOf(moments)).toBeGreaterThan(0.7)
    expect(sim.hands.shoving).toBeNull()
    expect(Math.min(...moments.map(heightOf))).toBeGreaterThan(1.2)
  })

  it('is no kick: nothing swings or is hit, and the rock lies still until the sole is on it', () => {
    const stone = stoneOf(4)
    const moments = pushed(sim, { stone, holds: 2 })
    expect(moments.flatMap(({ events }) => [...ofType(events, 'swing'), ...ofType(events, 'strike')])).toEqual([])
    const on = moments.find(({ sole }) => sole?.isOn)!
    expect(length(sub(on.stone, moments[0]!.stone))).toBeLessThan(0.02)
  })

  it('goes no faster than somebody walks, and stays where it is when the key is let go', () => {
    const moments = pushed(sim, { stone: stoneOf(3), holds: 2.6, after: 1.6 })
    const speeds = moments.slice(1).map(({ stone }, n) => length(sub(stone, moments[n]!.stone)) / STEP)
    expect(Math.max(...speeds)).toBeLessThan(1.4)
    const [end, last] = [moments.find(({ time }) => time > 3)!, moments.at(-1)!]
    expect(length(sub(last.stone, end.stone))).toBeLessThan(0.04)
    expect([last.pressing, last.kicking]).toEqual([false, false])
    expect(length(sim.hands.bendAt())).toBeLessThan(0.05)
  })

  it('a tap still kicks it', () => {
    const moments = pushed(sim, { stone: stoneOf(4), holds: 0.1, after: 1 })
    expect(moments.some(({ pressing }) => pressing)).toBe(false)
    expect(moments.find(({ events }) => ofType(events, 'strike').length > 0)!.time).toBeLessThan(0.34)
  })
})

describe('hands that hold something', () => {
  it.each([['a stick', 1, 'stick'], ['a stone', 3, 'rock'], ['a rock that takes both of them', 24, 'rock']] as const)('keep %s, and a boot does the pushing', (_what, mass, kind) => {
    const [held, stone] = [stoneOf(mass, kind), stoneOf(14)]
    holding(sim, held, () => {
      const moments = pushed(sim, { stone, holds: 5 })
      expect(sim.hands.item).toBe(held)
      expect(strokesOf(moments)).toBeGreaterThan(1)
      expect(wayOf(moments)).toBeGreaterThan(0.5)
      expect(noticesOf(moments)).toEqual([])
    })
  })

  it('do not make anybody stronger: a leg moves as much as two hands, and no more', () => {
    holding(sim, stoneOf(3), () => {
      expect(wayOf(pushed(sim, { stone: stoneOf(28), holds: 5 }))).toBeGreaterThan(0.2)
      const vain = pushed(sim, { stone: hugeRock(sim), holds: 5 })
      expect(length(sub(vain.at(-1)!.stone, vain[0]!.stone))).toBeLessThan(0.01)
      expect(noticesOf(vain)).toEqual(['wontMove'])
      expect(vain.at(-1)!.sole?.isOn).toBe(true)
    })
  })
})

describe('the leg that pushes', () => {
  it('has its boot on the rock all the time, neither in front of it nor inside', () => {
    for (const mass of [4, 14]) holding(sim, stoneOf(1, 'stick'), () => {
      const stone = stoneOf(mass)
      const moments = pushed(sim, { stone, holds: 3 })
      expect(leaning(moments).length).toBeGreaterThan(20)
      for (const { pose, sole, stone: at } of leaning(moments)) {
        const toes = pose.get(`${sole!.side}:toes`)!.position
        const half = stone.shape.kind === 'rock' ? Math.max(stone.shape.radii.x, stone.shape.radii.z) * stone.scale : 0
        expect(length(sub({ ...toes, y: 0 }, { ...at, y: 0 })), `${mass} kg`).toBeLessThan(half + 0.14)
        expect(length(sub({ ...toes, y: 0 }, { ...at, y: 0 })), `${mass} kg`).toBeGreaterThan(half * 0.4)
      }
    })
  })

  it('leaves the other one standing where it is', () => {
    const moments = pushed(sim, { stone: stoneOf(4), holds: 4 })
    for (const [n, now] of moments.entries()) {
      const before = moments[n - 1]
      if (!now.sole?.isOn || !before?.sole?.isOn) continue
      const ankles = [before, now].map(({ pose }) => pose.get(`${otherThan(now.sole!.side)}:foot`)!.position)
      expect(length(sub(ankles[1]!, ankles[0]!)) / STEP).toBeLessThan(0.45)
    }
  })

  it('comes down again when the walker jumps, and pushes no more until the key is pressed again', () => {
    const moments = pushed(sim, { stone: stoneOf(4), holds: 3, during: (time) => (time > 1.3 && time < 1.5 ? { jump: true } : {}) })
    expect(moments.find(({ time }) => time > 1.25)!.pressing).toBe(true)
    expect(moments.filter(({ time }) => time > 1.6).some(({ pressing, sole }) => pressing || sole)).toBe(false)
    expect(moments.at(-1)!.kicking).toBe(false)
  })

  it('comes down when the walker steps back with full hands, and pushes no more either', () => {
    holding(sim, stoneOf(3), () => {
      const moments = pushed(sim, { stone: stoneOf(9), holds: 3, during: (time) => (time > 1.3 && time < 1.5 ? { forward: -1 } : {}) })
      expect(moments.find(({ time }) => time > 1.25)!.pressing).toBe(true)
      expect(moments.filter(({ time }) => time > 1.6).some(({ pressing, sole }) => pressing || sole)).toBe(false)
      expect(moments.at(-1)!.kicking).toBe(false)
    })
  })

  it('goes with the walker who turns, and so does the rock', () => {
    const moments = pushed(sim, { stone: stoneOf(4), holds: 6, during: (time) => ({ yaw: YAW + 0.25 * Math.min(3, Math.max(0, time - 1)) }) })
    expect(moments.at(-1)!.stone.z - moments[0]!.stone.z).toBeGreaterThan(0.3)
    expect(moments.at(-1)!.pressing).toBe(true)
  })
})

describe('a push with the boot is over', () => {
  /** Somebody pushes this rock with a boot for a while, and then does something with the key still down. */
  const after = (act: () => void, seconds = 2): void => {
    const stone = stoneOf(4)
    layAhead(sim, stone)
    sim.get(Pushing).press('kick')
    const go = (time: number): void => { for (let t = 0; t < time; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -0.9) }
    go(1)
    expect(sim.get(Pushing).effort?.item).toBe(stone)
    sim.takeEvents()
    act()
    go(seconds)
    try {
      expect(sim.get(Pushing).isPushing).toBe(false)
      expect(sim.footwork.swingAt()).toBeNull()
      expect(ofType(sim.takeEvents(), 'notice')).toEqual([])
    } finally { sim.get(Pushing).release('kick') }
  }

  it('when the rock is picked up', () => {
    after(() => {
      const { x, y, z } = stoneOf(4).body.worldCom()
      const eye = sim.player.eye()
      sim.step({ ...IDLE, yaw: Math.atan2(eye.x - x, eye.z - z) }, Math.atan2(y - eye.y, Math.hypot(x - eye.x, z - eye.z)))
      sim.gear.use()
    }, 2.5)
    expect(sim.hands.item).toBe(stoneOf(4))
    sim.gear.putDown()
    for (let t = 0; t < 1.5; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -1)
  })

  it('when the rock is gone, because somebody else packed it', () => {
    const { body } = stoneOf(4)
    try { after(() => { body.setEnabled(false) }) } finally { body.setEnabled(true) }
  })

  it('when the walker crouches', () => {
    const moments = pushed(sim, { stone: stoneOf(4), holds: 3, during: (time) => ({ crouch: time > 1.3 }) })
    expect(moments.find(({ time }) => time > 1.25)!.pressing).toBe(true)
    expect(moments.filter(({ time }) => time > 1.4).some(({ pressing }) => pressing)).toBe(false)
    for (let t = 0; t < 1; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -1)
  })

  it('before it began, when the walker jumps with the key down', () => {
    const moments = pushed(sim, { stone: stoneOf(4), holds: 1.5, during: (time) => ({ jump: time > 0.08 && time < 0.14 }) })
    expect(moments.some(({ pressing }) => pressing)).toBe(false)
    expect(moments.at(-1)!.kicking).toBe(false)
  })
})

describe('the key held in front of something that no boot can push', () => {
  it('kicks a rock that lies too high', () => {
    const stone = stoneOf(4)
    const spot = layAhead(sim, stone)
    const { x, y, z } = stone.body.translation()
    // As if it lay on others.
    stone.body.setTranslation({ x, y: y + 0.42, z }, true)
    stone.body.setBodyType(RAPIER.RigidBodyType.Fixed, true)
    stone.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
    stone.body.setGravityScale(0, true)
    try {
      expect(spot).toBeDefined()
      sim.get(Pushing).press('kick')
      const events = []
      for (let t = 0; t < 1.5; t += STEP) { sim.step({ ...IDLE, yaw: YAW }, -0.75); events.push(...sim.takeEvents()) }
      expect(ofType(events, 'swing').length).toBe(1)
      expect(sim.get(Pushing).isPushing).toBe(false)
    } finally {
      sim.get(Pushing).release('kick')
      stone.body.setGravityScale(1, true)
    }
  })
})

describe('somebody who pulls a branch meanwhile', () => {
  it('stands on both feet with empty hands when all keys are let go', () => {
    const branch = [...sim.physics.items.values()].filter(({ kind }) => kind === 'branch').sort((a, b) => a.mass - b.mass)[0]!
    layAhead(sim, stoneOf(4))
    const { x, y, z } = stoneOf(4).body.translation()
    branch.body.setTranslation({ x, y: y + 0.3, z }, true)
    const wait = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -1) }
    wait(1.5)
    sim.gear.use()
    wait(1)
    sim.get(Pushing).press('kick')
    wait(2)
    sim.get(Pushing).release('kick')
    sim.gear.useEnd()
    wait(1.5)
    expect(sim.footwork.swingAt()).toBeNull()
    expect(sim.get(Pushing).isPushing).toBe(false)
    expect(length(sim.hands.bendAt())).toBeLessThan(0.06)
  })
})
