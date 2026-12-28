import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import type { Sole } from '../src/player/soles'
import { CompanionsView } from '../src/render/companionsView'
import { LeafLitter } from '../src/sim/litter/leafLitter'
import { OthersInLeaves } from '../src/sim/litter/othersInLeaves'
import type { Skins } from '../src/render/head/skinGeometry'
import { DEEP, litterDepth } from '../src/world/litter'
import { zAt } from '../src/world/stream'
import { testSkins } from './heads'
import { TestRelay, walker, type Walker } from './roomRelay'
import { ofType } from './session'

/** Leaves lie more than 8 cm deep here for a metre in every direction. */
const DEEP_AT = { x: 90.5, z: zAt(90.5, 4) }
const ALONG = -Math.PI / 2
const PLAN = { perMetre: 300, reach: 5, size: 1 } as const
const LOOK = { season: 'lateAutumn', weather: 'overcast', wind: 0 } as const

let skins: Skins
beforeAll(async () => {
  await loadRapier()
  skins = await testSkins()
})

describe('two players in fallen leaves', () => {
  let relay: TestRelay
  let a: Walker
  let b: Walker
  let litter: LeafLitter
  let others: CompanionsView
  let boots: OthersInLeaves

  /** Only the first one does something. Returns the most leaves that the second one saw in the air at once. */
  const play = (seconds: number, intent: Partial<MoveIntent> = {}): number => {
    let most = 0
    for (let t = 0; t < seconds; t += STEP) {
      a.step({ yaw: ALONG, ...intent })
      b.step({ yaw: ALONG })
      relay.deliver()
      const { feet } = b.sim.player
      others.update(b.sim, () => { throw new Error('Nobody carries anything') }, 1, STEP, false)
      litter.follow(feet.x, feet.z)
      boots.update(STEP, others.boots, b.sim.environment)
      litter.update(STEP, [], b.sim.environment)
      most = Math.max(most, litter.flying)
    }
    return most
  }
  const standInLeaves = async (): Promise<void> => {
    a.sim.teleport(DEEP_AT.x, DEEP_AT.z)
    b.sim.teleport(DEEP_AT.x - 2, DEEP_AT.z)
    litter = new LeafLitter({ ground: b.sim.ground, water: b.sim.water.sim, depthAt: litterDepth }, PLAN)
    others = new CompanionsView(() => Promise.resolve(skins))
    boots = new OthersInLeaves(litter)
    // Whoever is not drawn yet pushes no leaves aside. The faces arrive when both stand here, or boots would come flying through them.
    play(0.5)
    await new Promise((resolve) => setTimeout(resolve))
    play(1.5)
    expect(others.isReady).toBe(true)
    a.heard.length = b.heard.length = 0
  }

  beforeAll(() => {
    relay = new TestRelay()
    a = walker(LOOK)
    b = walker(LOOK)
    a.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    b.enter(relay)
    relay.deliver()
  }, 120_000)

  it('the steps of the other push leaves aside, and nothing moves while they stand', async () => {
    await standInLeaves()
    // The stream is near, and may take one or two along.
    expect(play(1)).toBeLessThan(3)
    expect(play(1.2, { forward: 1 })).toBeGreaterThan(40)
    play(3)
    expect(litter.flying).toBeLessThan(3)
  })

  it('a kick of the other sweeps through the leaves, and both hear it once', async () => {
    await standInLeaves()
    const { feet } = a.sim.player
    const loft = (): number => litter.loftAt(feet.x + 0.5, feet.z)
    const before = loft()
    a.sim.footwork.kick()
    expect(play(0.8)).toBeGreaterThan(50)
    const [mine, theirs] = [ofType(a.heard, 'leaves'), ofType(b.heard, 'leaves')]
    expect(mine).toHaveLength(1)
    expect(theirs).toHaveLength(1)
    expect(theirs[0]!.depth).toBeGreaterThan(DEEP)
    expect(theirs[0]!.depth).toBeCloseTo(mine[0]!.depth, 2)
    expect(theirs[0]!.position.x).toBeCloseTo(mine[0]!.position.x, 2)
    play(3)
    expect(loft()).toBeLessThan(before * 0.7)
  })
})

describe('the boots of others', () => {
  const place = { ground: { minX: 0, minZ: -20, cell: 0.1 as const, nearHeight: () => 0, changeAt: () => 0, onChange: () => () => {} }, water: { surfaceAt: () => null, velocityAt: () => ({ x: 0, z: 0 }) }, depthAt: () => 0.1 }
  const env = { wetness: 0, wind: 0, snowCover: 0, fallenLeaves: 1 }
  const standing = (x: number, z: number): { readonly soles: readonly Sole[] } => ({ soles: [{ x: x - 0.1, y: 0, z, yaw: 0 }, { x: x + 0.1, y: 0, z, yaw: 0 }] })
  const scene = () => {
    const litter = new LeafLitter(place, PLAN)
    litter.follow(50, 0)
    const boots = new OthersInLeaves(litter)
    const picture = (walkers: ReadonlyMap<number, { readonly soles: readonly Sole[] }>): number => {
      boots.update(STEP, walkers, env)
      litter.update(STEP, [], env)
      return litter.flying
    }
    return { litter, picture }
  }

  it('belong to one walker each: when somebody leaves, the next one has not walked there', () => {
    const { picture } = scene()
    expect(picture(new Map([[1, standing(50, 0)], [2, standing(50.5, 0)]]))).toBe(0)
    expect(picture(new Map([[2, standing(50.5, 0)]]))).toBe(0)
    // Somebody else with the number of the one who left has not come from where that one stood.
    expect(picture(new Map([[1, standing(50.4, 0.3)], [2, standing(50.5, 0)]]))).toBe(0)
    expect(picture(new Map([[1, standing(50.4, 0.3)], [2, standing(50.55, 0)]]))).toBeGreaterThan(5)
  })

  it('press the leaves flat below somebody who stood there before these came into reach', () => {
    const { litter, picture } = scene()
    const walkers = new Map([[1, standing(57, 0)]])
    const [sole] = walkers.get(1)!.soles
    const highest = (): number => Math.max(...litter.leavesNear(sole!.x, sole!.z, 0.05).map(({ lift }) => lift))
    picture(walkers)
    expect(litter.leavesNear(57, 0, 0.5)).toHaveLength(0)
    litter.follow(55, 0)
    expect(highest()).toBeGreaterThan(0.05)
    expect(picture(walkers)).toBe(0)
    expect(highest()).toBeLessThan(0.02)
  })
})
