import { beforeAll, describe, expect, it } from 'vitest'
import { add, length, levelDistance, quatFromAxis, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP, type Item } from '../src/physics/physicsWorld'
import { restingTurn } from '../src/player/atRest'
import type { View } from '../src/player/hands'
import { SIDES } from '../src/player/skeleton'
import { gearScene, handWatch, headWatch, palmTo } from './gearScene'
import { beyondHuman, handScene, LOW_EYES, type Lying } from './handScene'
import { balanceOf } from './weight'

beforeAll(loadRapier)

const LEVEL = { x: 0, y: 0, z: 0, w: 1 }
const SMALL: Lying = { kind: 'rock', size: 0.6, at: vec3(0.1, 0.1, -0.7) }
const HEAVY: Lying = { kind: 'rock', size: 1.5, variant: 3, at: vec3(0.2, 0.2, -1) }
const STICK: Lying = { kind: 'stick', size: 1, at: vec3(0, 0.05, -0.8) }
const THINGS = [['a small stone', SMALL], ['a heavy stone', HEAVY], ['a stick', STICK]] as const

/** A player who crouches on level ground, holds what lay there and looks at a place. */
const crouchesWith = (lying: Lying, spot: Vec3) => {
  const scene = handScene(lying)
  scene.hands.take(1, scene.item.body.translation())
  scene.go(2)
  scene.player.eyes = LOW_EYES
  /** The eyes move with the head and lean back under a load, so it takes a few looks. Returns the view of somebody who is not bent. */
  const look = (at: Vec3): View => {
    for (let i = 0; i < 6; i++) {
      const way = sub(at, add(scene.view().eye, scene.hands.bendAt()))
      scene.player.yaw = Math.atan2(-way.x, -way.z)
      scene.player.pitch = Math.atan2(way.y, Math.hypot(way.x, way.z))
      scene.go(0.1)
    }
    return scene.view()
  }
  look(spot)
  return { ...scene, look }
}
/** How far a stone rolls on level ground that is let go when it is turned like this, just above it. Metres. */
const rollsFrom = ({ kind, variant, scale: size }: Item, turn: Quat): number => {
  const world = new PhysicsWorld()
  world.addGround(() => 0, { minX: -3, maxX: 3, minZ: -3, maxZ: 3 }, 0.5)
  const stone = world.addItem({ id: 1, kind, variant, scale: size }, vec3(0, 1, 0), turn)
  world.step()
  const { share } = world.firstTouch(stone, { position: vec3(0, 1, 0), rotation: turn }, vec3(0, -1, 0))!
  stone.body.setTranslation(vec3(0, 1.002 - share, 0), true)
  stone.body.setLinvel(vec3(0, 0, 0), true)
  const from = stone.body.worldCom()
  for (let t = 0; t < 3; t += STEP) world.step()
  const rolled = levelDistance(stone.body.worldCom(), from)
  world.dispose()
  return rolled
}
const SPOTS = [vec3(0, 0, -0.9), vec3(0.4, 0, -0.75), vec3(-0.45, 0, -0.8)] as const

describe('somebody who crouches and puts a thing down', () => {
  it.each(THINGS)('lays it exactly where they look, and it stays there: %s', (_, lying) => {
    for (const spot of SPOTS) {
      const { hands, item, view, go } = crouchesWith(lying, spot)
      expect(hands.drop(view(), true)).toBe(1)
      go(3)
      expect(item.body.isDynamic()).toBe(true)
      expect(levelDistance(item.body.translation(), spot), `${spot.x}, ${spot.z}`).toBeLessThan(0.03)
    }
  })

  it.each(THINGS)('does not let it fall: %s', (_, lying) => {
    const { hands, item, view, step } = crouchesWith(lying, SPOTS[0])
    hands.drop(view(), true)
    let fastest = 0
    for (let t = 0; t < 2; t += STEP) {
      step()
      if (item.body.isDynamic()) fastest = Math.max(fastest, length(item.body.linvel()))
    }
    expect(fastest).toBeLessThan(0.45)
  })

  it('lays a stone onto a flat one, also if they look at its side', () => {
    const at = vec3(0, 0, -0.85)
    const { world, hands, item, go, look } = crouchesWith(SMALL, at)
    const { body } = world.addItem({ id: 2, kind: 'rock', variant: 6, scale: 1.6 }, vec3(at.x, 0.25, at.z), LEVEL)
    go(1.5)
    const { x, y, z } = body.translation()
    hands.drop(look(vec3(x, y + 0.02, z)), true)
    go(3)
    expect(item.body.translation().y).toBeGreaterThan(y + 0.05)
    expect(levelDistance(item.body.translation(), vec3(x, y, z))).toBeLessThan(0.2)
  })

  it('lays it on the ground beside another stone if they look right next to that, not onto its round side', () => {
    for (const aside of [0.17, 0.2, 0.24]) {
      const at = vec3(-0.15, 0, -0.95)
      const { world, hands, item, go, look } = crouchesWith(SMALL, at)
      const { body } = world.addItem({ id: 2, kind: 'rock', variant: 0, scale: 1.5 }, vec3(at.x, 0.2, at.z), LEVEL)
      go(1.5)
      const spot = vec3(body.translation().x + aside, 0, body.translation().z + 0.02)
      hands.drop(look(spot), true)
      go(0.9)
      const laid = item.body.translation()
      go(3)
      const { x, y, z } = item.body.translation()
      expect(y, `${aside}`).toBeLessThan(0.1)
      expect(levelDistance(vec3(x, y, z), spot), `${aside}`).toBeLessThan(0.16)
      expect(levelDistance(vec3(x, y, z), laid), `${aside}`).toBeLessThan(0.03)
    }
  })

  it('turns a stone that is held on its edge onto the side where it can lie: it does not roll away', () => {
    let furthest = 0
    for (const variant of [0, 2, 4, 6]) {
      const { item } = handScene({ kind: 'rock', size: 1, variant, at: vec3(0, 0.15, -0.7) })
      for (const angle of [0.5, 0.9, 1.6, 2.4]) {
        const held = quatFromAxis(vec3(0.6, 0, 0.8), angle)
        furthest = Math.max(furthest, rollsFrom(item, held))
        expect(rollsFrom(item, restingTurn(item, held)), `${variant}, ${angle}`).toBeLessThan(0.02)
      }
    }
    // Left as they were, they would.
    expect(furthest).toBeGreaterThan(0.1)
  })

  it('lays it in front of a trunk that they look at, not into it', () => {
    const trunk = vec3(0, 0, -1.1)
    const { world, hands, item, go, look } = crouchesWith(SMALL, vec3(0, 0, -0.8))
    world.addCapsule(vec3(trunk.x, -1, trunk.z), vec3(trunk.x, 3, trunk.z), 0.15, { type: 'tree', id: 7 })
    go(0.1)
    hands.drop(look(vec3(0, 0.4, -0.95)), true)
    go(3)
    const at = item.body.translation()
    expect(levelDistance(at, trunk)).toBeGreaterThan(0.15)
    expect(levelDistance(at, trunk)).toBeLessThan(0.35)
    expect(at.y).toBeLessThan(0.12)
  })

  it('lays it as far toward a distant place as the arms get, also if they look into the sky', () => {
    for (const far of [vec3(2, 0, -5), vec3(1, 2.5, -3)]) {
      const { hands, item, view, go } = crouchesWith(SMALL, far)
      hands.drop(view(), true)
      expect(hands.work.laying).not.toBeNull()
      go(3)
      const { x, y, z } = item.body.translation()
      expect(Math.hypot(x, z)).toBeGreaterThan(0.9)
      expect(Math.hypot(x, z)).toBeLessThan(1.5)
      // In that direction.
      expect(Math.atan2(x, -z)).toBeCloseTo(Math.atan2(far.x, -far.z), 1)
      expect(y).toBeLessThan(0.12)
    }
  })

  it('lays it beside the feet when they look straight down', () => {
    const { hands, item, view, player, go } = crouchesWith(SMALL, vec3(0, 0, -0.8))
    player.pitch = -1.45
    go(0.3)
    hands.drop(view(), true)
    go(3)
    const { x, z } = item.body.translation()
    expect(Math.hypot(x, z)).toBeGreaterThan(0.27)
    expect(Math.hypot(x, z)).toBeLessThan(0.7)
  })

  it('lets go at once when they stand', () => {
    const { hands, item, view } = crouchesWith(SMALL, SPOTS[0])
    hands.drop(view())
    expect(item.body.isDynamic()).toBe(true)
  })
})

/** Somebody with a backpack who crouches, and has taken the first of two things that lie there. */
const crouchesInForest = (kind: 'rock' | 'stick' | 'shovel', size = 1, taking = 2) => {
  const scene = gearScene()
  const item = scene.put(1, kind, 0.8, 0.1, size)
  scene.put(2, 'rock', 0.7, -0.5, 0.5)
  scene.go(1)
  scene.player.crouches = true
  scene.go(0.6)
  scene.lookAtItem(1)
  scene.go(0.1)
  scene.gear.use()
  scene.go(taking)
  /** Looks at the other thing with eyes that have moved with the head: whoever lifts something leans. */
  const lookAtNext = (): void => {
    for (let i = 0; i < 3; i++) {
      const way = sub(scene.world.items.get(2)!.body.translation(), add(scene.view().eye, scene.gear.hands.bendAt()))
      scene.player.yaw = Math.atan2(-way.x, -way.z)
      scene.player.pitch = Math.atan2(way.y, Math.hypot(way.x, way.z))
      scene.go(STEP)
    }
  }
  return { ...scene, item, lookAtNext }
}

describe('hands that lay something down', () => {
  it.each([['a small stone', 'rock', 0.5], ['a heavy stone', 'rock', 1.3], ['a stick', 'stick', 1]] as const)('stay on it until it lies, the way people can, and nobody falls over: %s', (_, kind, size) => {
    const scene = crouchesInForest(kind, size)
    const { gear, item } = scene
    const [head, hands] = [headWatch(), handWatch(scene)]
    gear.putDown()
    expect(gear.hands.item).toBeNull()
    let steps = 0
    scene.go(2.5, (moment) => {
      head.seen(moment)
      hands.seen(moment)
      const { laying } = gear.hands.work
      if (!laying) return
      steps++
      expect(item.body.isKinematic()).toBe(true)
      expect(palmTo(item, moment)).toBeLessThan(0.05)
      for (const side of SIDES) if (moment.handling.grips[side]) expect(beyondHuman(moment.pose, side).beyond, side).toBeLessThan(10)
      // The ground takes the weight over at the end.
      expect(balanceOf(moment.pose, { mass: gear.hands.load, at: item.body.translation() })).toBeGreaterThan(0)
    })
    expect(steps * STEP).toBeGreaterThan(0.4)
    expect(steps * STEP).toBeLessThan(1.4)
    expect(head.most.jerk).toBeLessThan(1)
    expect(Math.max(hands.most.left, hands.most.right)).toBeLessThan(5)
    expect(item.body.isDynamic()).toBe(true)
  })

  it('also lay down what is still on its way up', () => {
    for (const taking of [0.55, 0.7, 0.85]) {
      const { gear, item, go } = crouchesInForest('rock', 0.7, taking)
      expect(gear.hands.isReady).toBe(false)
      gear.putDown()
      const { to } = gear.hands.work.laying!
      go(2)
      expect(item.body.isDynamic()).toBe(true)
      expect(levelDistance(item.body.translation(), to.position)).toBeLessThan(0.03)
    }
  })

  it('open when the player leaves, and leave nothing hanging in the air', () => {
    const { gear, item, player, go, placed } = crouchesInForest('rock', 0.6)
    gear.putDown()
    for (let t = 0; t < 0.6; t += STEP) { player.z += 4 * STEP; go(STEP) }
    expect(gear.hands.work.laying).toBeNull()
    go(1.5)
    expect(item.body.isDynamic()).toBe(true)
    expect(item.body.translation().y).toBeLessThan(placed(0, 0).y + 0.4)
  })

  it('finish that before they take the next thing, and do not jump there', () => {
    const scene = crouchesInForest('rock', 0.5)
    const { gear, world, item, go } = scene
    const hands = handWatch(scene)
    gear.putDown()
    go(0.1, hands.seen)
    const next = world.items.get(2)!.body
    expect(gear.hands.take(2, next.translation())).toBe('held')
    let wasLaid = false
    go(3, (moment) => {
      hands.seen(moment)
      wasLaid ||= item.body.isDynamic()
      if (!wasLaid) expect(next.isDynamic()).toBe(true)
    })
    expect([wasLaid, gear.hands.item?.id, gear.hands.isReady]).toEqual([true, 2, true])
    expect(Math.max(hands.most.left, hands.most.right)).toBeLessThan(5)
  })

  it('finish picking up with the left one first, and still lay it where the player looked', () => {
    const scene = crouchesInForest('rock', 0.5)
    const { gear, world, item, player, view, go, lookAt, lookAtItem, placed } = scene
    lookAtItem(2)
    go(0.1)
    gear.use()
    go(0.1)
    lookAt(placed(0.9, 0.3))
    go(0.05)
    const { eye, direction } = view()
    const seen = world.castRay(add(eye, gear.hands.bendAt()), direction, 5)!.point
    gear.putDown()
    player.pitch = -0.4
    const hands = handWatch(scene)
    go(3, (moment) => {
      hands.seen(moment)
      const { laying, stowing } = gear.hands.work
      expect(laying && stowing.left).toBeNull()
    })
    expect(gear.backpack.slots[0]).toMatchObject({ kind: 'rock' })
    expect(world.items.get(2)!.body.isEnabled()).toBe(false)
    expect(gear.hands.item).toBeNull()
    expect(levelDistance(item.body.translation(), seen)).toBeLessThan(0.05)
    expect(Math.max(hands.most.left, hands.most.right)).toBeLessThan(9)
  })

  it('lay it down also if a throw was asked for before, while the thing was still on its way up', () => {
    const { gear, item, go, lookAtNext } = crouchesInForest('rock', 0.5, 0.3)
    gear.primaryStart()
    go(0.25)
    gear.primaryEnd(vec3(0, 0, 0))
    expect(gear.hands.isThrowing).toBe(true)
    lookAtNext()
    gear.use()
    go(0.05)
    expect(gear.hands.work.stowing.left).not.toBeNull()
    gear.putDown()
    let wasLaid = false
    go(3, () => {
      expect(gear.hands.work.launch).toBeNull()
      wasLaid ||= gear.hands.work.laying !== null
    })
    expect(wasLaid).toBe(true)
    expect(item.body.isDynamic()).toBe(true)
  })

  it('do not lay it onto what the left one takes away', () => {
    const { gear, world, item, go, lookAtNext } = crouchesInForest('rock', 0.5)
    const { x, y, z } = world.items.get(2)!.body.translation()
    lookAtNext()
    gear.use()
    go(0.1)
    lookAtNext()
    expect(gear.hands.work.stowing.left).not.toBeNull()
    gear.putDown()
    let released: number | null = null
    go(3, () => { if (item.body.isDynamic()) released ??= item.body.translation().y })
    expect(gear.backpack.slots[0]).toMatchObject({ kind: 'rock' })
    expect(levelDistance(item.body.translation(), vec3(x, y, z))).toBeLessThan(0.12)
    expect(released! - item.body.translation().y).toBeLessThan(0.02)
  })

  it('do not wind up for a throw any more', () => {
    const { gear, go, lookAtNext } = crouchesInForest('rock', 0.5)
    lookAtNext()
    gear.use()
    go(0.1)
    gear.putDown()
    gear.primaryStart()
    go(3)
    expect(gear.hands.item).toBeNull()
    expect(gear.charge).toBe(0)
  })

  it('cannot take it back before they have let go, and stop when another player has it', () => {
    const { gear, item, go } = crouchesInForest('rock', 0.5)
    gear.putDown()
    go(0.2)
    expect(gear.hands.things).toContain(item)
    expect(gear.hands.take(1, item.body.translation())).toBeNull()
    gear.forget(1)
    expect(gear.hands.work.laying).toBeNull()
    expect(item.body.isDynamic()).toBe(true)
  })

  it('just let go of a shovel', () => {
    const { gear, item } = crouchesInForest('shovel')
    gear.putDown()
    expect(gear.hands.work.laying).toBeNull()
    expect(item.body.isDynamic()).toBe(true)
  })
})
