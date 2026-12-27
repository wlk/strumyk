import { beforeAll, describe, expect, it } from 'vitest'
import type { Simulation } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { Figure } from '../src/player/figure'
import { footingAround } from '../src/player/footing'
import { NO_GRIPS } from '../src/player/grips'
import type { MoveIntent } from '../src/player/player'
import { solesOf, type Sole } from '../src/player/soles'
import { LeafLitter, type LooseLeaf } from '../src/sim/litter/leafLitter'
import { DEEP, litterDepth } from '../src/world/litter'
import { TOWER } from '../src/world/site'
import { zAt } from '../src/world/stream'
import { ofType, startSession, type Session } from './session'

let sim: Simulation
let run: Session['run']

/** Leaves lie more than 8 cm deep here for a metre in every direction. */
const DEEP_AT = { x: 90.5, z: zAt(90.5, 4) }
const ALONG = -Math.PI / 2
const RIGHT = 1

/** The leaves that the picture shows around the player, and the boots that go through them. */
const withLeaves = () => {
  const litter = new LeafLitter({ ground: sim.ground, water: sim.water.sim, depthAt: litterDepth }, { perMetre: 300, reach: 5, size: 1 })
  const figure = new Figure()
  let soles: readonly Sole[] = []
  /** Everything that happens in a time, and the most leaves that were in the air at once. */
  const play = (seconds: number, intent: Partial<MoveIntent> = {}, each: (soles: readonly Sole[]) => void = () => {}) => {
    let most = 0
    for (let t = 0; t < seconds; t += STEP) {
      run(STEP, intent)
      const { player, footwork } = sim
      soles = solesOf(figure.update({
        feet: player.feet, level: player.eye(1), yaw: intent.yaw ?? 0, pitch: 0, motion: player.motion, grounded: player.isGrounded, stride: sim.stride,
        footing: footingAround(sim.physics, player.feet), grips: NO_GRIPS, thrown: false, free: 2, kick: footwork.swing,
      }, STEP))
      litter.follow(player.feet.x, player.feet.z)
      litter.update(STEP, soles, sim.environment)
      most = Math.max(most, litter.flying)
      each(soles)
    }
    return most
  }
  const leaves = () => litter.leavesNear(DEEP_AT.x, DEEP_AT.z, 3)
  return { litter, play, leaves }
}
const standInLeaves = () => {
  sim.teleport(DEEP_AT.x, DEEP_AT.z)
  const scene = withLeaves()
  scene.play(1, { yaw: ALONG })
  return scene
}
const key = ({ x, z }: LooseLeaf) => `${x.toFixed(4)} ${z.toFixed(4)}`
/** Leaves that no longer lie where they were. */
const gone = (before: readonly LooseLeaf[], after: readonly LooseLeaf[]) => {
  const still = new Set(after.map(key))
  return before.filter((leaf) => !still.has(key(leaf)))
}

describe('in the fallen leaves of late autumn', () => {
  beforeAll(async () => { ({ sim, run } = await startSession({ season: 'lateAutumn', weather: 'overcast' })) }, 60_000)

  it('every step moves the leaves around the boot, and leaves the others alone', () => {
    const { litter, play, leaves } = standInLeaves()
    const before = leaves()
    const start = { ...sim.player.feet }
    expect(play(1.2, { yaw: ALONG, forward: 1 })).toBeGreaterThan(40)
    expect(play(2.5, { yaw: ALONG })).toBeGreaterThan(10)
    expect(litter.flying).toBe(0)
    const { feet } = sim.player
    expect(feet.x - start.x).toBeGreaterThan(1.5)
    const moved = gone(before, leaves())
    expect(moved.length).toBeGreaterThan(80)
    for (const { x, z } of moved) {
      const t = Math.min(1, Math.max(0, (x - start.x) / (feet.x - start.x)))
      expect(Math.hypot(x - start.x - t * (feet.x - start.x), z - start.z - t * (feet.z - start.z))).toBeLessThan(0.65)
    }
  })

  it('nothing moves around somebody who stands and looks around', () => {
    const { play, leaves } = standInLeaves()
    const before = leaves()
    expect(play(1, { yaw: ALONG })).toBe(0)
    expect(gone(before, leaves())).toHaveLength(0)
  })

  it('a kick sweeps along the ground and throws leaves far ahead', () => {
    const { play, leaves } = standInLeaves()
    const before = leaves()
    const { feet } = sim.player
    expect(sim.footwork.kickTarget()).toBeNull()
    expect(sim.footwork.leavesAhead()).toBeGreaterThan(DEEP)
    sim.footwork.kick()
    let furthest = 0
    const most = play(0.4, { yaw: ALONG }, (soles) => {
      const boot = soles[RIGHT]!
      const [ahead, height] = [boot.x - feet.x, boot.y - sim.ground.heightAt(boot.x, boot.z)]
      furthest = Math.max(furthest, ahead)
      if (ahead < 0.4) expect(height).toBeLessThan(0.07)
    })
    expect(furthest).toBeGreaterThan(0.6)
    expect(most).toBeGreaterThan(50)
    play(3, { yaw: ALONG })
    const after = leaves()
    expect(gone(before, after).length).toBeGreaterThan(50)
    // They lie ahead now, more than a metre away from where the player stands.
    const [had, has] = [before, after].map((all) => all.filter(({ x, z }) => x - feet.x > 1 && x - feet.x < 2.4 && Math.abs(z - feet.z) < 0.8).length)
    expect(has!).toBeGreaterThan(had! + 25)
  })

  it('a kick up a bank follows the ground, and throws leaves as well', () => {
    // The foot of a bank in the ravine: it rises by 40 cm within a kick, toward +z.
    const bank = { x: 6.6, z: zAt(6.6, 5) }
    const uphill = { yaw: Math.PI }
    sim.teleport(bank.x, bank.z)
    const { litter, play } = withLeaves()
    play(1, uphill)
    const { feet } = sim.player
    expect(sim.ground.heightAt(feet.x, feet.z + 0.86) - feet.y).toBeGreaterThan(0.25)
    expect(sim.footwork.leavesAhead()).toBeGreaterThan(DEEP)
    const before = litter.leavesNear(feet.x, feet.z, 3)
    sim.footwork.kick()
    let [deepest, highest, furthest] = [Infinity, -Infinity, 0]
    const most = play(0.4, uphill, (soles) => {
      const boot = soles[RIGHT]!
      const [ahead, height] = [boot.z - feet.z, boot.y - sim.ground.heightAt(boot.x, boot.z)]
      furthest = Math.max(furthest, ahead)
      deepest = Math.min(deepest, height)
      if (ahead < 0.4) highest = Math.max(highest, height)
    })
    expect(furthest).toBeGreaterThan(0.55)
    expect(deepest).toBeGreaterThan(-0.04)
    expect(highest).toBeLessThan(0.09)
    expect(most).toBeGreaterThan(40)
    play(3, uphill)
    expect(gone(before, litter.leavesNear(feet.x, feet.z, 3)).length).toBeGreaterThan(40)
  })

  it('a kick up a bank hits nothing but leaves', () => {
    sim.teleport(6.6, zAt(6.6, 5))
    run(0.5, { yaw: Math.PI })
    sim.footwork.kick()
    const events = run(0.8, { yaw: Math.PI })
    expect(ofType(events, 'leaves')).toHaveLength(1)
    expect(ofType(events, 'impact')).toHaveLength(0)
  })

  it('a kick in the leaves can be heard, and breaks nothing', () => {
    sim.teleport(DEEP_AT.x, DEEP_AT.z)
    run(0.5, { yaw: ALONG })
    sim.footwork.kick()
    const events = run(0.8, { yaw: ALONG })
    const heard = ofType(events, 'leaves')
    expect(heard).toHaveLength(1)
    expect(heard[0]!.depth).toBeGreaterThan(DEEP)
    expect(heard[0]!.position.x).toBeGreaterThan(sim.player.feet.x + 0.2)
    expect(ofType(events, 'swing')).toHaveLength(1)
    expect(ofType(events, 'strike')).toHaveLength(0)
  })

  it('steps tell how deep the leaves are', () => {
    const firstStepAt = (x: number, z: number) => {
      sim.teleport(x, z)
      run(0.2, { yaw: ALONG })
      return ofType(run(0.7, { yaw: ALONG, forward: 1 }), 'step')[0]!
    }
    const { surface, leaves, position } = firstStepAt(DEEP_AT.x, DEEP_AT.z)
    expect(surface).toBe('leaves')
    expect(leaves).toBeGreaterThan(DEEP)
    expect(leaves).toBeCloseTo(litterDepth(position.x, position.z), 3)
    expect(firstStepAt(220, zAt(220, 6)).leaves).toBeLessThan(DEEP / 3)
  })

  it('steps of another player rustle as deep as the leaves lie there', () => {
    const position = { ...DEEP_AT, y: sim.ground.heightAt(DEEP_AT.x, DEEP_AT.z) }
    sim.teleport(DEEP_AT.x, DEEP_AT.z)
    run(0.2, { yaw: ALONG })
    sim.hear({ type: 'step', surface: 'leaves', pace: 'walk', position })
    sim.hear({ type: 'step', surface: 'wood', pace: 'walk', position })
    const [inLeaves, onWood] = ofType(sim.takeEvents(), 'step')
    expect(inLeaves!.leaves).toBeCloseTo(litterDepth(position.x, position.z), 3)
    expect(onWood!.leaves).toBe(0)
  })

  it('there is nothing to kick in the tower, in the stream or in the meadow', () => {
    for (const [x, z] of [[TOWER.x, TOWER.z], [220, zAt(220, 6)], [66, zAt(66, 0)]] as const) {
      sim.teleport(x, z)
      run(0.3, { yaw: ALONG })
      expect(sim.footwork.leavesAhead(), `at ${x}`).toBe(0)
    }
  })
})

describe('under snow', () => {
  beforeAll(async () => { ({ sim, run } = await startSession({ season: 'winter', weather: 'snow' })) }, 60_000)

  it('leaves lie still', () => {
    const { play, leaves } = standInLeaves()
    const before = leaves()
    expect(sim.footwork.leavesAhead()).toBe(0)
    sim.footwork.kick()
    expect(play(1.5, { yaw: ALONG, forward: 1 })).toBe(0)
    expect(gone(before, leaves())).toHaveLength(0)
  })
})
