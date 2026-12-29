import { beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, quatFromYaw, rotate, sub, vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { SIDES } from '../src/player/skeleton'
import { SHOVEL } from '../src/world/itemShapes'
import { gearScene, handWatch, headWatch, palmTo, type GearScene } from './gearScene'

beforeAll(loadRapier)

const STILL = vec3(0, 0, 0)
/** Taps F: a blow, or one stroke of the shovel. */
const tap = ({ gear }: GearScene): void => { gear.primaryStart(); gear.primaryEnd(STILL) }
const holdsShovel = (scene: GearScene): void => {
  scene.put(1, 'shovel', 0.9)
  scene.go(1)
  scene.lookAtItem(1)
  scene.go(0.1)
  scene.gear.use()
  scene.go(2)
  expect(scene.gear.hands.isReady).toBe(true)
}
/** Something lies in front of the player, who looks at it. */
const lies = (kind: 'rock' | 'stick' | 'branch', size?: number) => (scene: GearScene): void => {
  scene.put(1, kind, 0.95, 0.1, size)
  scene.go(1.2)
  scene.lookAtItem(1)
  scene.go(0.1)
}
const standsAtTree = (scene: GearScene): void => {
  scene.addTree(7, 1.05)
  scene.player.pitch = -0.15
  scene.go(0.2)
  expect(scene.gear.aim()?.type).toBe('tree')
}

/** What the player does, and how many seconds after the start. */
type Script = readonly (readonly [after: number, act: (scene: GearScene) => void])[]
const use = ({ gear }: GearScene): void => gear.use()
const stow = ({ gear }: GearScene): void => { gear.stowHeld() }
const drop = ({ gear }: GearScene): void => gear.putDown()
const firstSlot = ({ gear }: GearScene): void => gear.selectSlot(0)
const act = (scene: GearScene, script: Script, seconds: number, seen: Parameters<GearScene['go']>[1]): void => {
  const waiting = [...script]
  for (let t = 0; t < seconds; t += STEP) {
    while (waiting[0] && waiting[0][0] <= t) waiting.shift()![1](scene)
    scene.go(STEP, seen)
  }
}

describe('whatever is broken off, the head does not jump', () => {
  const cases: readonly (readonly [string, (scene: GearScene) => void, Script])[] = [
    ['a stone is let go half way down', lies('rock'), [[0, use], [0.35, drop]]],
    ['a stone is let go half way up', lies('rock'), [[0, use], [0.8, drop]]],
    ['a stone is put away while the hands reach for it, and taken out again', lies('rock'), [[0, use], [0.4, stow], [0.5, firstSlot]]],
    ['a heavy stone is given back at once', lies('rock', 1.3), [[0, use], [0.6, drop], [0.65, use]]],
    ['a branch is let go before it is up', lies('branch'), [[0, use], [0.55, drop]]],
    ['the shovel is put away while it is in the ground', holdsShovel, [[0, tap], [0.6, stow]]],
    ['the shovel is dropped while it is in the ground', holdsShovel, [[0, tap], [0.6, drop]]],
    ['a tree is shaken again and again', standsAtTree, [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4].map((t) => [t, use] as const)],
  ]
  it.each(cases)('%s', (_, prepare, script) => {
    const scene = gearScene()
    prepare(scene)
    const { most, seen } = headWatch()
    act(scene, script, 2.5, seen)
    expect(most.jerk).toBeLessThan(1)
    expect(most.speed).toBeLessThan(5)
  })
})

describe('a tree that is shaken', () => {
  it('feels it as soon as the hands are there, once in a while however often the key is pressed', () => {
    const scene = gearScene()
    standsAtTree(scene)
    act(scene, Array.from({ length: 20 }, (_, n) => [n * 0.2, use] as const), 4, undefined)
    const shaken = scene.events.filter(({ type }) => type === 'shakeTree').length
    expect(shaken).toBeGreaterThanOrEqual(3)
    expect(shaken).toBeLessThanOrEqual(5)
  })

  it('sheds nothing before the hands are on the trunk', () => {
    const scene = gearScene()
    standsAtTree(scene)
    scene.gear.use()
    for (let t = 0; t < 1 && !scene.events.some(({ type }) => type === 'shakeTree'); t += STEP) scene.step()
    const { grips } = scene.step().handling
    const { pose } = scene.step()
    for (const side of SIDES) expect(length(sub(pose.get(`${side}:hand`)!.position, grips[side]!.position)), side).toBeLessThan(0.05)
  })

  it('is let go by somebody who walks away', () => {
    const scene = gearScene()
    standsAtTree(scene)
    scene.gear.use()
    scene.go(0.35)
    expect(scene.gear.hands.shaking).not.toBeNull()
    let bent = 0
    for (let t = 0; t < 0.6; t += STEP) {
      scene.player.z += 2.1 * STEP
      bent = Math.max(bent, length(scene.step().bend))
    }
    expect(bent).toBeLessThan(0.85)
    expect(scene.gear.hands.shaking).toBeNull()
  })
})

describe('what was asked for too early', () => {
  it('a blow is forgotten together with the thing that it was meant for', () => {
    const scene = gearScene()
    lies('rock')(scene)
    scene.put(2, 'stick', 0.8, -0.8)
    scene.gear.use()
    tap(scene)
    for (let t = 0; t < 0.6; t += STEP) { scene.player.z += 3.5 * STEP; scene.step() }
    expect(scene.gear.hands.item).toBeNull()
    scene.player.z = scene.placed(0, 0).z
    scene.go(1)
    scene.lookAtItem(2)
    scene.go(0.1)
    scene.gear.use()
    scene.go(2)
    expect(scene.gear.hands.item?.id).toBe(2)
    expect(scene.events.map(({ type }) => type)).not.toContain('swing')
  })

  it('a stroke ends when the shovel is put away', () => {
    const scene = gearScene()
    holdsShovel(scene)
    tap(scene)
    scene.step()
    scene.gear.stowHeld()
    scene.step()
    scene.gear.selectSlot(0)
    scene.go(2)
    expect(scene.gear.hasShovel).toBe(true)
    expect(scene.events.map(({ type }) => type)).not.toContain('soil')
  })

  it('a heap that was to follow a stroke does not come any more when the keys are lost, as behind the menu', () => {
    const heaps = (isLost: boolean): number => {
      const scene = gearScene()
      holdsShovel(scene)
      tap(scene)
      scene.go(0.3)
      scene.gear.secondary()
      if (isLost) scene.gear.cancel()
      scene.go(2.5)
      return scene.events.filter((event) => event.type === 'soil' && event.action === 'heap').length
    }
    expect([heaps(false), heaps(true)]).toEqual([1, 0])
  })

  it('a throw comes to its end before the hand takes the next thing', () => {
    const thrown = (early: boolean) => {
      const scene = gearScene()
      lies('rock', 0.9)(scene)
      scene.put(2, 'stick', 0.8, -0.6)
      scene.gear.use()
      scene.go(2)
      scene.player.pitch = 0
      scene.go(0.5)
      scene.gear.primaryStart()
      scene.go(0.9)
      scene.gear.primaryEnd(STILL)
      scene.go(2 * STEP)
      if (early) {
        scene.gear.hands.take(2, scene.world.items.get(2)!.body.translation())
        expect(scene.gear.hands.item?.id).toBe(2)
      }
      const { body } = scene.world.items.get(1)!
      for (let t = 0; t < 1 && !body.isDynamic(); t += STEP) scene.step()
      return { at: body.translation(), speed: body.linvel() }
    }
    const [usual, hurried] = [thrown(false), thrown(true)]
    expect(length(sub(hurried.at, usual.at))).toBeLessThan(0.05)
    expect(length(sub(hurried.speed, usual.speed))).toBeLessThan(0.5)
  })
})

describe('hands', () => {
  it('are on everything that moves with the player, also when one thing follows another', () => {
    const scene = gearScene()
    lies('rock', 1.3)(scene)
    scene.put(2, 'stick', 0.7, -0.5)
    scene.go(1)
    scene.gear.use()
    scene.go(2 * STEP)
    scene.gear.stowHeld()
    scene.go(STEP)
    scene.gear.hands.take(2, scene.world.items.get(2)!.body.translation())
    const places = new Map([1, 2].map((id) => [id, scene.world.items.get(id)!.body.translation()]))
    scene.go(3, (moment) => {
      for (const id of [1, 2]) {
        const item = scene.world.items.get(id)!
        const now = item.body.translation()
        if (item.body.isEnabled() && item.body.isKinematic() && length(sub(now, places.get(id)!)) > 0.004) expect(palmTo(item, moment), `${item.kind}`).toBeLessThan(0.1)
        places.set(id, now)
      }
    })
    expect(scene.gear.hands.isReady).toBe(true)
  })

  /** A stone in front of the player, and something else a step aside. */
  const stoneAnd = (kind: 'stick' | 'shovel', size?: number) => (scene: GearScene): void => {
    scene.put(2, kind, 0.4, -0.9, 1, 1.5)
    lies('rock', size)(scene)
  }
  const look = (id: number) => (scene: GearScene): void => { scene.player.looksAt = scene.world.items.get(id)!.body.translation() }
  const cases: readonly (readonly [string, (scene: GearScene) => void, Script])[] = [
    ['a stone is put away, and a stick is taken at once', stoneAnd('stick'), [[0, use], [1.4, look(2)], [1.7, stow], [1.75, use]]],
    ['a stone is put away, and is taken back while it is on its way', stoneAnd('stick'), [[0, use], [1.5, stow], [1.6, firstSlot]]],
    ['a stick is packed while the other hand holds a stone', stoneAnd('stick'), [[0, use], [1.4, look(2)], [1.7, use]]],
    ['a shovel is packed while both hands reach for a stone', stoneAnd('shovel', 0.95), [[0, use], [0.05, look(2)], [0.35, use], [0.5, look(1)]]],
    ['a shovel is taken out while both hands still put a heavy stone away', stoneAnd('shovel', 1.3), [[0, look(2)], [0.3, use], [1.8, stow], [2.5, look(1)], [2.8, use], [4.6, stow], [4.65, firstSlot]]],
  ]
  it.each(cases)('do not jump when %s', (_, prepare, script) => {
    const scene = gearScene()
    prepare(scene)
    const hands = handWatch(scene)
    act(scene, script, 6.5, hands.seen)
    expect(scene.events.filter(({ type }) => type === 'grab')).toHaveLength(script.filter(([, does]) => does === use).length)
    expect(hands.most.left).toBeLessThan(9)
    expect(hands.most.right).toBeLessThan(9)
  })

  it('never leave a thing hanging in the air: what the left one is packing comes out of the backpack again', () => {
    const scene = gearScene()
    stoneAnd('stick', 0.5)(scene)
    scene.gear.use()
    scene.go(1.6)
    scene.lookAtItem(2)
    scene.go(0.1)
    scene.gear.use()
    const { hands } = scene.gear
    for (let t = 0; t < 2 && !(hands.work.stowing.left?.from); t += STEP) scene.step()
    expect(hands.work.stowing.left?.item.id).toBe(2)
    scene.go(3 * STEP)
    scene.gear.selectSlot(0)
    const stick = scene.world.items.get(2)!
    const isInFront = (): boolean => dot(sub(stick.body.translation(), scene.view().eye), aheadOf(scene.player.yaw)) > 0.05
    scene.go(3, (moment) => { if (stick.body.isEnabled() && isInFront()) expect(palmTo(stick, moment)).toBeLessThan(0.1) })
    expect([hands.item?.id, hands.isReady]).toEqual([2, true])
    expect(scene.world.items.get(2)!.body.isEnabled()).toBe(true)
  })

  it('keep what they have, or are about to take, when the player is put somewhere else', () => {
    for (const after of [0.2, 0.7]) {
      const scene = gearScene()
      lies('rock')(scene)
      scene.gear.use()
      scene.go(after)
      scene.player.x -= 6
      scene.go(1.5)
      const { eye } = scene.view()
      expect(scene.gear.hands.isReady, `after ${after} s`).toBe(true)
      expect(length(sub(scene.world.items.get(1)!.body.translation(), eye)), `after ${after} s`).toBeLessThan(1)
    }
  })

  it('lift a shovel over whatever is beside the player, but not all at once', () => {
    // As high as a knee, or a wall with a steep edge.
    const besides: readonly ((scene: GearScene) => void)[] = [
      (scene) => { scene.world.addCapsule(scene.placed(0.2, -0.95, 0.15), scene.placed(0.9, -0.95, 0.15), 0.45, { type: 'stone' }) },
      (scene) => { scene.world.addRuins([{ center: scene.placed(0.5, -0.9, 0.3), half: vec3(0.4, 0.35, 0.8), rotation: quatFromYaw(0), material: 'stone', part: 'wall' }]) },
    ]
    for (const beside of besides) {
      const scene = gearScene()
      holdsShovel(scene)
      scene.player.pitch = -0.9
      scene.player.yaw = 0
      scene.go(1)
      beside(scene)
      const hands = handWatch(scene)
      const [shovel, tip] = [scene.world.items.get(1)!.body, vec3(SHOVEL.tip, 0, 0)]
      const heightOfTip = (): number => add(shovel.translation(), rotate(shovel.rotation(), tip)).y - scene.placed(0, 0).y
      const before = heightOfTip()
      for (let t = 0; t < 1.5; t += STEP) {
        scene.player.yaw = Math.min(1.1, t * 3)
        scene.go(STEP, hands.seen)
      }
      expect(before).toBeLessThan(0.4)
      expect(heightOfTip()).toBeGreaterThan(0.6)
      expect(Math.max(hands.most.left, hands.most.right)).toBeLessThan(6)
    }
  })

  it('stay calm on the shovel of somebody who crouches, digs and creeps up to the spot', () => {
    for (const far of [1.4, 1.7, 2, 2.3]) {
      const scene = gearScene()
      holdsShovel(scene)
      scene.player.crouches = true
      scene.player.looksAt = scene.placed(far, 0)
      scene.go(1.2)
      const hands = handWatch(scene)
      scene.gear.primaryStart()
      const end = scene.player.z - far + 0.55
      for (let t = 0; t < 2.5; t += STEP) {
        scene.player.z = Math.max(end, scene.player.z - 1.2 * STEP)
        scene.go(STEP, hands.seen)
      }
      expect(Math.max(hands.most.left, hands.most.right), `${far} m away`).toBeLessThan(5)
    }
  })

  it('leave a thing where it lies when the player walks away from it, and then it is not in the backpack either', () => {
    const scene = gearScene()
    scene.put(1, 'stick', 0.9, 0.1)
    scene.put(2, 'rock', 0.95, -0.35)
    scene.go(1)
    const { gear, world, player } = scene
    scene.lookAtItem(1)
    scene.go(0.1)
    gear.use()
    scene.go(1.5)
    scene.lookAtItem(2)
    scene.go(0.1)
    gear.use()
    expect(gear.backpack.slots[0]).toMatchObject({ kind: 'rock' })
    const { x, y, z } = world.items.get(2)!.body.translation()
    for (let t = 0; t < 1; t += STEP) { player.z += 4 * STEP; scene.step() }
    const { body } = world.items.get(2)!
    expect(gear.backpack.slots).toEqual(gear.backpack.slots.map(() => null))
    expect([body.isEnabled(), body.isDynamic()]).toEqual([true, true])
    expect(length(sub(body.translation(), vec3(x, y, z)))).toBeLessThan(0.02)
    expect(gear.hands.item?.id).toBe(1)
  })

  it('fetch both of two things that are packed right after each other', () => {
    const scene = gearScene()
    scene.put(1, 'rock', 0.9, 0.2)
    scene.put(2, 'rock', 0.95, -0.35)
    scene.go(1)
    const { gear, world } = scene
    for (const id of [1, 2]) {
      scene.lookAtItem(id)
      scene.go(0.1)
      gear.use()
      scene.go(0.1)
      gear.stowHeld()
    }
    const [taken, waiting] = [new Set<number>(), new Set([1, 2])]
    scene.go(4, () => {
      for (const id of waiting) {
        const { body } = world.items.get(id)!
        if (body.isEnabled() && body.isKinematic()) taken.add(id)
        if (body.isEnabled()) continue
        expect(taken.has(id), `${id}`).toBe(true)
        waiting.delete(id)
      }
    })
    expect(waiting.size).toBe(0)
    expect(gear.backpack.slots[0]!.items.map(({ id }) => id)).toEqual([1, 2])
  })

  it('give up what they cannot reach, and the body stands up again', () => {
    const scene = gearScene()
    lies('rock')(scene)
    scene.gear.use()
    scene.go(0.2)
    // It has fallen down a steep bank.
    const { body } = scene.world.items.get(1)!
    body.setTranslation(scene.placed(1.2, 0, -2.5), true)
    body.setGravityScale(0, true)
    body.setLinvel(STILL, true)
    expect(length(scene.go(2.5).bend)).toBeLessThan(0.05)
    expect(scene.gear.hands.item).toBeNull()
  })
})

describe('digging takes both hands', () => {
  /** Holds the shovel, and a stone and bare ground are in front of the player. */
  const besideStone = (scene: GearScene): void => {
    holdsShovel(scene)
    scene.put(2, 'rock', 0.95, 0.25, 0.5)
    scene.go(1)
  }
  const digs = (scene: GearScene): void => { scene.lookAt(scene.placed(0.9, -0.3)); scene.go(STEP); tap(scene) }
  const collects = (scene: GearScene): void => { scene.lookAtItem(2); scene.go(STEP); scene.gear.use() }

  it.each([
    ['it picks something up first', [[0, collects], [0.1, digs]]],
    ['the stroke comes first', [[0, digs], [0.1, collects]]],
    ['it is still bending down when a stroke is ordered', [[0, collects], [0.4, digs]]],
  ] as const)('the left one picks nothing up during a stroke: %s', (_, script) => {
    const scene = gearScene()
    besideStone(scene)
    const { hands } = scene.gear
    let strokes = 0
    act(scene, script, 5, () => {
      if (!hands.isStroking) return
      strokes++
      expect(hands.work.stowing.left).toBeNull()
    })
    expect(strokes).toBeGreaterThan(20)
    expect(scene.events.some(({ type }) => type === 'soil')).toBe(true)
    // The stone is in the backpack in the end.
    expect(scene.world.items.get(2)!.body.isEnabled()).toBe(false)
  })

  it('whoever keeps on digging still picks things up in between', () => {
    const scene = gearScene()
    besideStone(scene)
    scene.lookAt(scene.placed(0.9, -0.3))
    scene.go(STEP)
    scene.gear.primaryStart()
    scene.go(1)
    collects(scene)
    scene.go(3)
    expect(scene.world.items.get(2)!.body.isEnabled()).toBe(false)
  })
})
