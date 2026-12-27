import { beforeAll, describe, expect, it } from 'vitest'
import type { Simulation } from '../src/game/simulation'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { LeafLitter, type LitterWeather } from '../src/sim/litter/leafLitter'
import { ThingsInLeaves } from '../src/sim/litter/thingsInLeaves'
import type { ItemKind } from '../src/world/kinds'
import { litterDepth } from '../src/world/litter'
import { zAt } from '../src/world/stream'
import { startSession, type Session } from './session'
import { LEVEL } from './streamScene'

let sim: Simulation
let run: Session['run']

/** Leaves lie more than 8 cm deep here for a metre in every direction. */
const DEEP_AT = { x: 90.5, z: zAt(90.5, 4) }
const FLAT = 0.03

const heightAt = (x: number, z: number) => sim.ground.heightAt(x, z)
/** The leaves around the deep place, and the things that lie in them or fall into them. */
const withThings = (weather: LitterWeather = sim.environment) => {
  const litter = new LeafLitter({ ground: sim.ground, water: sim.water.sim, depthAt: litterDepth }, { perMetre: 300, reach: 5, size: 1 })
  const things = new ThingsInLeaves(litter)
  /** Lets time pass, and returns the most leaves that were in the air at once. */
  const play = (seconds: number, env = weather) => {
    let most = 0
    for (let t = 0; t < seconds; t += STEP) {
      run(STEP)
      litter.follow(DEEP_AT.x, DEEP_AT.z)
      things.update(STEP, sim.physics.nearby, DEEP_AT, env)
      litter.update(STEP, [], env)
      most = Math.max(most, litter.flying)
    }
    return most
  }
  /** Leaves that lie on the middle of a thing. */
  const hiding = ({ body }: Item) => {
    const { x, y, z } = body.translation()
    return litter.leavesNear(x, z, 0.05).filter((leaf) => leaf.y > y).length
  }
  return { litter, things, play, hiding }
}
/** Something of this kind, that far above the leaves and with this speed. Everything else is somewhere else. */
const drop = (kind: ItemKind, height: number, speed = { x: 0, y: 0, z: 0 }, { x, z } = DEEP_AT): Item => {
  const item = [...sim.physics.nearby].find((one) => one.kind === kind && one.body.isEnabled())!
  item.body.setTranslation({ x, y: heightAt(x, z) + height, z }, true)
  // Not as it happened to lie in the forest: how it comes to rest depends on that.
  item.body.setRotation(LEVEL, true)
  item.body.setLinvel(speed, true)
  item.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  return item
}
const takeAway = ({ body }: Item) => body.setTranslation({ x: DEEP_AT.x + 30, y: 5, z: DEEP_AT.z }, true)

describe('things in deep leaves', () => {
  beforeAll(async () => {
    ({ sim, run } = await startSession({ season: 'lateAutumn', weather: 'overcast' }))
    sim.teleport(DEEP_AT.x - 4, DEEP_AT.z)
    run(1)
  }, 60_000)

  it('can be seen: leaves are flat around a stick that lay there before anybody came', () => {
    const stick = drop('stick', 0.1)
    run(4)
    expect(stick.body.isSleeping()).toBe(true)
    const { litter, play, hiding } = withThings()
    litter.follow(DEEP_AT.x, DEEP_AT.z)
    expect(hiding(stick)).toBeGreaterThan(3)
    expect(play(0.1)).toBe(0)
    expect(hiding(stick)).toBe(0)
    // The same when somebody comes back later, and the leaves are new.
    litter.follow(DEEP_AT.x + 40, DEEP_AT.z)
    litter.follow(DEEP_AT.x, DEEP_AT.z)
    expect(hiding(stick)).toBeGreaterThan(3)
    play(0.1)
    expect(hiding(stick)).toBe(0)
    takeAway(stick)
  })

  it('are found at the far side of a square that comes into reach with its near side', () => {
    // Squares are 2 m wide: this is in a corner of one, and somebody comes from the opposite one.
    const stick = drop('stick', 0.1, undefined, { x: 90.2, z: 4.2 })
    run(4)
    const { litter, things, hiding } = withThings()
    const { x, z } = stick.body.translation()
    litter.follow(x, z)
    expect(hiding(stick)).toBeGreaterThan(0)
    litter.follow(x + 40, z)
    for (let away = 9; away > 6.8; away -= 0.05) {
      const eye = { x: x + away * Math.SQRT1_2, z: z + away * Math.SQRT1_2 }
      litter.follow(eye.x, eye.z)
      things.update(STEP, sim.physics.nearby, eye, sim.environment)
    }
    expect(hiding(stick)).toBe(0)
    takeAway(stick)
  })

  it('throw leaves up when they fall into them, and lie in a hollow afterwards', () => {
    const { play, hiding } = withThings()
    play(0.1)
    const rock = drop('rock', 1.4)
    expect(play(1)).toBeGreaterThan(15)
    play(4)
    expect(hiding(rock)).toBeLessThan(3)
    takeAway(rock)
  })

  it('leave a trail when they roll or slide through', () => {
    const { litter, play } = withThings()
    play(0.1)
    const deepAt = (x: number, z: number) => litter.leavesNear(x, z, 0.1).filter(({ lift }) => lift > FLAT).length
    const rock = drop('rock', 0.12, { x: 3, y: 0, z: 0 })
    const { x, z } = rock.body.translation()
    const before = deepAt(x, z)
    expect(before).toBeGreaterThan(5)
    expect(play(4)).toBeGreaterThan(20)
    expect(rock.body.translation().x).toBeGreaterThan(x + 0.3)
    expect(deepAt(x, z)).toBeLessThan(before * 0.4)
    takeAway(rock)
  })

  it('move nothing while they lie still, and nothing below snow', () => {
    const stick = drop('stick', 0.1)
    run(4)
    const { litter, play, hiding } = withThings()
    const snow = { ...sim.environment, snowCover: 0.7 }
    play(0.2, snow)
    expect(hiding(stick)).toBeGreaterThan(0)
    // The snow has melted.
    play(0.2)
    expect(hiding(stick)).toBe(0)
    const before = litter.leavesNear(DEEP_AT.x, DEEP_AT.z, 3)
    expect(play(0.5)).toBe(0)
    expect(litter.leavesNear(DEEP_AT.x, DEEP_AT.z, 3)).toEqual(before)
    takeAway(stick)
  })
})
