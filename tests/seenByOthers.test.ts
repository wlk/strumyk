import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub, vec3, type Vec3 } from '../src/core/math'
import { postureOf } from '../src/game/companionPosture'
import { BEHIND } from '../src/game/companions'
import { gazeOf } from '../src/game/ownPosture'
import { Pushing } from '../src/game/systems/pushing'
import { Sitting } from '../src/game/systems/sitting'
import { loadRapier, STEP, type Item } from '../src/physics/physicsWorld'
import { poseOf } from '../src/physics/touching'
import { Figure } from '../src/player/figure'
import type { MoveIntent } from '../src/player/player'
import { SIDES, type FigurePose } from '../src/player/skeleton'
import type { ItemKind } from '../src/world/layout'
import { halfWidth, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { drawnPlayer } from './drawnPlayer'
import { TestRelay, walker } from './roomRelay'
import { seatsAround } from './seatSession'

beforeAll(loadRapier)

type Intent = Partial<MoveIntent>
const STILL = vec3(0, 0, 0)
/** Height of the chest above the feet, metres. */
const CHEST = 1.1

/** One player who does something, and another who looks at them: both draw the same body. */
const twoWalkers = () => {
  const relay = new TestRelay()
  const [here, there] = [walker({}, 3), walker({}, 5)]
  here.enter(relay, { build: 'test', key: null, create: true })
  relay.deliver()
  there.enter(relay)
  relay.deliver()
  const { sim } = here
  // Players carry their own free arms with the elbows bent, others see them hang: compared are two that carry their arms alike.
  const [draw, figure, hanging] = [drawnPlayer(sim), new Figure(), new Figure(1, 'hanging')]
  let view = { yaw: 0, pitch: -0.3 }
  let drawn: readonly FigurePose[] = []
  let off: number[] = []
  let offHold: number[] = []
  /** `both`: the one who watches lives on as well, and not by themselves. */
  const step = (intent: Intent = {}, both = true): void => {
    here.step({ yaw: view.yaw, ...intent }, view.pitch)
    if (both) there.step()
    relay.deliver()
    drawn = [...drawn.slice(-BEHIND), draw(view.yaw, view.pitch)]
    const companion = there.sim.companions.get(here.shared.player)
    if (!companion) return
    const posture = postureOf(companion, there.sim.physics, poseOf, 1)
    const [seen, worn] = [figure, hanging].map((body) => body.update(posture, STEP)) as [FigurePose, FigurePose]
    const then = drawn.at(-1 - BEHIND)
    if (!then) return
    off.push(...[...seen].map(([bone, { position }]) => length(sub(position, then.get(bone)!.position))))
    for (const side of SIDES) if (posture.grips[side] && !posture.reaching[side]) offHold.push(length(sub(worn.get(`${side}:hand`)!.position, then.get(`${side}:hand`)!.position)))
  }
  const go = (seconds: number, intent: Intent = {}): void => { for (let t = 0; t < seconds; t += STEP) step(intent) }
  const look = (yaw: number, pitch: number): void => { view = { yaw, pitch } }
  const lookAt = (point: Vec3): void => {
    for (let n = 0; n < 4; n++) {
      const way = sub(point, gazeOf(sim, view.yaw, view.pitch).eye)
      look(Math.atan2(-way.x, -way.z), Math.atan2(way.y, Math.hypot(way.x, way.z)))
    }
  }
  /** Where `goTo` puts the player: nobody stands inside another thing there. */
  const placeAt = ({ body }: Item): { readonly x: number; readonly z: number } => { const { x, z } = body.translation(); return { x, z: z + 0.75 } }
  const isFreeAt = (item: Item): boolean => {
    const place = placeAt(item)
    return ![...sim.physics.nearby].some((other) => { const { x, z } = other.body.translation(); return other !== item && other.body.isEnabled() && Math.hypot(x - place.x, z - place.z) < 0.5 })
  }
  /** One that lies still: what was thrown before may roll away, or under the feet. */
  const nearest = (kind: ItemKind, lightest: number, heaviest: number, suits: (item: Item) => boolean = () => true): Item => {
    const far = ({ body }: Item): number => length(sub(body.translation(), sim.player.feet))
    const isWanted = (item: Item): boolean => item.kind === kind && item.mass > lightest && item.mass < heaviest && item.body.isEnabled() && item.body.isSleeping()
    return [...sim.physics.nearby].filter((item) => isWanted(item) && isFreeAt(item) && suits(item)).sort((a, b) => far(a) - far(b))[0]!
  }
  /** Whether somebody whom `goTo` has put in front of a thing gets away from it backwards, and not only against a bank or a log. */
  const hasRoomBehind = ({ body }: Item): boolean => {
    const { x, z } = body.translation()
    const isLevel = [1, 2, 3].every((back) => Math.abs(terrainHeight(x, z + back) - terrainHeight(x, z + back - 1)) < 0.25)
    return isLevel && [0.2, 0.6].every((up) => !sim.physics.castRay(vec3(x, terrainHeight(x, z + 0.5) + up, z + 0.5), vec3(0, 0.08, 1), 2.6))
  }
  const goTo = (item: Item): void => {
    const { x, z } = placeAt(item)
    sim.player.teleport(x, z)
    go(1.2)
    lookAt(item.body.translation())
    go(0.2)
  }
  /**
   * Metres between the joints that both draw while something happens: on average, and the share of them that is further away than
   * 4 cm. `held`: the most between hands that have hold of something, where the arms hang otherwise.
   */
  const compare = (happens: () => void): { readonly mean: number; readonly far: number; readonly held: number | null } => {
    go(0.5)
    off = []
    offHold = []
    happens()
    go(0.3)
    return { mean: off.reduce((sum, value) => sum + value, 0) / off.length, far: off.filter((value) => value > 0.04).length / off.length, held: offHold.length > 0 ? Math.max(...offHold) : null }
  }
  return { here, there, sim, step, go, look, lookAt, nearest, hasRoomBehind, goTo, compare }
}

describe('what other players see of a player', () => {
  let scene: ReturnType<typeof twoWalkers>
  beforeAll(() => {
    scene = twoWalkers()
    scene.go(1)
  }, 120_000)

  const expectSame = (happens: () => void, most = 0.04): void => {
    const { mean, far } = scene.compare(happens)
    expect(mean).toBeLessThan(0.012)
    expect(far).toBeLessThan(most)
  }

  it('they walk, run, crouch and jump like the body that the player sees', () => {
    expectSame(() => scene.go(1.5, { forward: 1 }))
    expectSame(() => scene.go(1.2, { forward: 1, run: true }))
    expectSame(() => { scene.go(0.8, { crouch: true }); scene.go(0.8, { crouch: true, forward: 1 }) })
    expectSame(() => { scene.step({ jump: true }); scene.go(0.9) })
  })

  it('their hands take a rock where it lies, carry it, and follow through when they throw it', () => {
    const { sim } = scene
    const rock = scene.nearest('rock', 1, 5)
    scene.goTo(rock)
    expectSame(() => { sim.gear.use(); scene.go(1.3) })
    expect(sim.hands.item).toBe(rock)
    const { held } = scene.compare(() => scene.go(1, { forward: 1 }))
    expect(held).not.toBeNull()
    expect(held).toBeLessThan(0.03)
    expectSame(() => {
      scene.look(0, 0.1)
      scene.go(0.3)
      sim.gear.primaryStart()
      scene.go(0.8)
      sim.gear.primaryEnd(STILL)
      scene.go(0.8)
    })
    expect(sim.hands.item).toBeNull()
  })

  it('a rock that somebody lays down while they crouch lies in the same place for the others', () => {
    const { sim, there } = scene
    const rock = scene.nearest('rock', 0.5, 5)
    scene.goTo(rock)
    sim.gear.use()
    scene.go(1.3)
    expectSame(() => {
      scene.go(0.6, { crouch: true })
      sim.gear.putDown()
      expect(sim.hands.work.laying?.item).toBe(rock)
      scene.go(1.5, { crouch: true })
      // How deep they bend depends on the rock: for one after the other it was up to 4 % of the joints.
    }, 0.05)
    expect(rock.body.isDynamic()).toBe(true)
    scene.go(1)
    const theirs = there.sim.physics.items.get(rock.id)!
    expect(there.sim.physics.isTaken(rock.id)).toBe(false)
    expect(length(sub(theirs.body.translation(), rock.body.translation()))).toBeLessThan(0.05)
  })

  it('somebody who crouches goes closer to where they look, and the rock lies there for both', () => {
    const { sim, there } = scene
    const rock = scene.nearest('rock', 0.5, 5, scene.hasRoomBehind)
    scene.goTo(rock)
    sim.gear.use()
    scene.go(1.3)
    const from = sim.player.feet
    const goal = vec3(from.x, terrainHeight(from.x, from.z - 2.4), from.z - 2.4)
    expectSame(() => {
      scene.go(0.6, { crouch: true })
      scene.lookAt(goal)
      scene.go(0.2, { crouch: true })
      sim.gear.putDown()
      expect(sim.hands.layPace).not.toBeNull()
      scene.go(4, { crouch: true })
    }, 0.05)
    expect(length(sub(sim.player.feet, from))).toBeGreaterThan(0.8)
    scene.go(1)
    const [mine, theirs] = [rock, there.sim.physics.items.get(rock.id)!].map(({ body }) => body.translation())
    expect(Math.hypot(mine!.x - goal.x, mine!.z - goal.z)).toBeLessThan(0.3)
    expect(there.sim.physics.isTaken(rock.id)).toBe(false)
    expect(length(sub(theirs!, mine!))).toBeLessThan(0.05)
  })

  it('a rock stays in the hand until the hand opens, and flies from there', () => {
    const { sim, there, here } = scene
    const rock = scene.nearest('rock', 0.5, 3)
    scene.goTo(rock)
    sim.gear.use()
    scene.go(1.3)
    scene.look(0, 0.1)
    scene.go(0.3)
    sim.gear.primaryStart()
    scene.go(0.8)
    sim.gear.primaryEnd(STILL)
    const theirs = there.sim.physics.items.get(rock.id)!
    const companion = there.sim.companions.get(here.shared.player)!
    let flown = 0
    for (let n = 0; n < 40; n++) {
      scene.step()
      const held = companion.now.held.find(({ id }) => id === rock.id)
      // In the last step it goes a little ahead.
      if (held) expect(length(sub(theirs.body.translation(), held.position))).toBeLessThan(0.1)
      else flown = Math.max(flown, length(sub(theirs.body.translation(), companion.now.feet)))
    }
    expect(companion.now.held).toHaveLength(0)
    expect(flown).toBeGreaterThan(2)
  })

  it('a stick goes into the backpack and comes out of it behind their back, and never lies about in between', () => {
    const { sim, there } = scene
    const stick = scene.nearest('stick', 0, 3)
    scene.goTo(stick)
    expectSame(() => { sim.gear.use(); scene.go(1.2) })
    const theirs = there.sim.physics.items.get(stick.id)!
    const strays = (happens: () => void): number => {
      let furthest = 0
      happens()
      for (let n = 0; n < 70; n++) {
        scene.step()
        const { x, y, z } = sim.player.feet
        if (theirs.body.isEnabled()) furthest = Math.max(furthest, length(sub(theirs.body.translation(), vec3(x, y + CHEST, z))))
      }
      return furthest
    }
    expect(strays(() => { sim.gear.stowHeld() })).toBeLessThan(1)
    expect(theirs.body.isEnabled()).toBe(false)
    scene.go(1, { forward: 1 })
    expect(strays(() => sim.gear.selectSlot(0))).toBeLessThan(1)
    expect(there.sim.physics.isCarried(stick.id)).toBe(true)
    expectSame(() => { sim.gear.primaryStart(); scene.step(); sim.gear.primaryEnd(STILL); scene.go(0.7) })
    sim.gear.putDown()
    scene.go(0.5)
  })

  it('they lean against a rock and push it, and it moves in front of their hands', () => {
    const { sim, there } = scene
    const rock = scene.nearest('rock', 8, 20)
    scene.goTo(rock)
    const from = rock.body.translation()
    const pushing = sim.get(Pushing)
    const { mean, held } = scene.compare(() => { pushing.press('kick'); scene.go(3); pushing.release('kick'); scene.go(0.6) })
    // Where it was pushed up a bank it rolls back, and the others hear of that a moment later.
    scene.go(0.5)
    const way = length(sub(rock.body.translation(), from))
    expect(way).toBeGreaterThan(0.3)
    // On a slope it rolls on by itself, and they see it where it was a moment ago.
    for (let t = 0; t < 6 && length(rock.body.linvel()) > 0.02; t += 0.25) scene.go(0.25)
    expect(length(sub(there.sim.physics.items.get(rock.id)!.body.translation(), rock.body.translation()))).toBeLessThan(0.05)
    expect(mean).toBeLessThan(0.03)
    expect(held).not.toBeNull()
    expect(held).toBeLessThan(0.13)
  })

  it('they push a small rock with a boot, and it moves in front of the sole', () => {
    const { sim, there } = scene
    const rock = scene.nearest('rock', 2, 5.5)
    scene.goTo(rock)
    const from = rock.body.translation()
    const pushing = sim.get(Pushing)
    let isOn = false
    const { mean } = scene.compare(() => {
      pushing.press('kick')
      for (let n = 0; n < 12; n++) { scene.go(0.25); isOn ||= sim.footwork.isAgainst === true }
      pushing.release('kick')
      scene.go(0.8)
    })
    expect(isOn).toBe(true)
    expect(length(sub(rock.body.translation(), from))).toBeGreaterThan(0.2)
    expect(length(sub(there.sim.physics.items.get(rock.id)!.body.translation(), rock.body.translation()))).toBeLessThan(0.05)
    expect(mean).toBeLessThan(0.03)
  })

  it('they kick, and pull a branch that stays in their hands', () => {
    const { sim } = scene
    expectSame(() => { sim.footwork.kick(); scene.go(0.9) })
    const branch = scene.nearest('branch', 2, 40, scene.hasRoomBehind)
    scene.goTo(branch)
    const { feet } = sim.player
    const { mean } = scene.compare(() => { sim.gear.use(); scene.go(1); scene.go(1.5, { forward: -1 }) })
    expect(sim.hands.state.mode).toBe('dragging')
    expect(length(sub(sim.player.feet, feet))).toBeGreaterThan(0.5)
    // The branch itself is told 15 times a second, and moves on by itself in between.
    expect(mean).toBeLessThan(0.03)
    sim.gear.putDown()
  })

  it('they sit down on the bank and stand up again', () => {
    const { sim, there } = scene
    const sitting = sim.get(Sitting)
    const x = Array.from({ length: 20 }, (_, n) => 14 + n * 2).find((at) => {
      sim.player.teleport(at, zAt(at, halfWidth(at) + 0.8))
      scene.look(0, -0.6)
      scene.go(1)
      return sitting.canSit
    })
    expect(x).toBeDefined()
    expectSame(() => { sitting.switch(); scene.go(2.2) })
    expect(sitting.seat!.onGround).toBe(true)
    expect(there.sim.companions.all[0]!.now.seat!.share).toBeGreaterThan(0.99)
    expectSame(() => { sitting.switch(); scene.go(1.6) })
    expect(sitting.isSitting).toBe(false)
  })

  it('they walk back and pull a rock along, which follows their hands', () => {
    const { sim, there } = scene
    const rock = scene.nearest('rock', 8, 20, scene.hasRoomBehind)
    scene.goTo(rock)
    const from = rock.body.translation()
    const pushing = sim.get(Pushing)
    const { mean, held } = scene.compare(() => { pushing.press('kick'); scene.go(3.5, { forward: -1 }); pushing.release('kick'); scene.go(0.6) })
    expect(rock.body.translation().z - from.z).toBeGreaterThan(0.4)
    for (let t = 0; t < 6 && length(rock.body.linvel()) > 0.02; t += 0.25) scene.go(0.25)
    expect(length(sub(there.sim.physics.items.get(rock.id)!.body.translation(), rock.body.translation()))).toBeLessThan(0.05)
    expect(mean).toBeLessThan(0.03)
    expect(held).not.toBeNull()
    expect(held).toBeLessThan(0.13)
  })

  it('they sit down on a trunk, look around, and stand up again, and nobody else sits down on their lap', () => {
    const { sim, there, step } = scene
    const sitting = sim.get(Sitting)
    const { at, yaw } = seatsAround(sim, 14, { suits: ({ on, seat }) => on.type === 'wood' && !seat.hangs, most: 1 })[0]!
    sim.player.teleport(at.x, at.z)
    scene.look(yaw, -0.5)
    scene.go(1)
    expectSame(() => { sitting.switch(); scene.go(1.6) })
    const seat = sitting.seat!
    const theirs = there.sim.companions.all[0]!.now.seat!
    expect(theirs.hangs).toBe(seat.hangs)
    expect(theirs.share).toBeGreaterThan(0.99)
    // Both turn the chest and the head, and leave the hands on the thighs.
    expectSame(() => { for (let n = 0; n < 90; n++) { scene.look(yaw + n * 0.02, -0.5 + n * 0.004); step() } })

    // Whoever comes by and stands before the same trunk finds no seat there, until it is free again.
    const isOffered = (): boolean => {
      there.sim.player.teleport(at.x, at.z)
      for (let n = 0; n < 60; n++) { there.step({ yaw }, -0.5); step({}, false) }
      return there.sim.get(Sitting).canSit
    }
    const beside = isOffered()
    there.sim.player.teleport(at.x + 6, at.z)
    expectSame(() => { sitting.switch(); scene.go(1) })
    expect(sitting.isSitting).toBe(false)
    sim.player.teleport(at.x + 6, at.z)
    expect([beside, isOffered()]).toEqual([false, true])
  })

  it('they dig and heap, with the soil on the blade that is really there', () => {
    const { sim, there, here } = scene
    const shovel = [...sim.physics.items.values()].find(({ kind }) => kind === 'shovel')!
    scene.goTo(shovel)
    sim.gear.use()
    scene.go(1.8)
    expect(sim.gear.hasShovel).toBe(true)
    scene.look(0.4, -0.85)
    scene.go(0.5)
    const companion = there.sim.companions.get(here.shared.player)!
    const [mine, theirs]: [number[], number[]] = [[], []]
    const watched = (seconds: number): void => {
      for (let t = 0; t < seconds; t += STEP) {
        scene.step()
        mine.push(sim.hands.soilOnBlade)
        theirs.push(companion.now.body.onBlade)
      }
    }
    const { mean } = scene.compare(() => {
      sim.gear.primaryStart()
      sim.gear.primaryEnd(STILL)
      watched(2.2)
      scene.look(-0.4, -1)
      watched(0.2)
      sim.gear.secondary()
      watched(2.2)
    })
    // A shovel is quick, and it is told 15 times a second.
    expect(mean).toBeLessThan(0.02)
    expect(sim.gear.backpack.soil).toBeLessThan(0.02)
    for (const on of [mine, theirs]) {
      const loads = on.reduce((count, load, n) => count + (load > 0.5 && (on[n - 1] ?? 0) <= 0.5 ? 1 : 0), 0)
      expect(loads).toBe(2)
    }
    const off = theirs.slice(BEHIND + 1).map((load, n) => Math.abs(load - mine[n]!))
    expect(off.reduce((sum, value) => sum + value, 0) / off.length).toBeLessThan(0.05)
    sim.gear.putDown()
    scene.go(0.5)
  })
})
