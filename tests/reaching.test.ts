import { beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, quatFromYaw, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { poseOf } from '../src/physics/touching'
import { aheadOf } from '../src/player/head'
import { turnFor } from '../src/player/carrying'
import { onThing } from '../src/player/grasp'
import { TWO_HANDED } from '../src/player/grips'
import { fromGround, isHeld, isInReach } from '../src/player/pickUp'
import { SIDES } from '../src/player/skeleton'
import { getThere } from '../src/player/stoop'
import { SHOVEL } from '../src/world/itemShapes'
import { VARIANTS } from '../src/world/kinds'
import type { ItemKind } from '../src/world/layout'
import { gearScene, headWatch, palmTo, turningBetween, type GearScene, type Moment } from './gearScene'

beforeAll(loadRapier)

const WALKING = 2.1
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z)
/** Looks at a thing and presses the key. */
const reachFor = (scene: GearScene, id: number): void => {
  scene.lookAtItem(id)
  scene.go(0.1)
  expect(scene.gear.aim()).toMatchObject({ type: 'item', id })
  scene.gear.use()
}

describe('somebody who walks on while lifting something', () => {
  it.each([['rock', 0.7], ['rock', 1.3], ['stick', 1]] as const)('takes it along: %s, size %d', (kind, size) => {
    const scene = gearScene()
    const { body } = scene.put(1, kind, 0.9, 0.1, size)
    scene.go(1.2)
    reachFor(scene, 1)
    const { hands } = scene.gear
    const begin = { ...scene.player }
    for (let t = 0; t < 2; t += STEP) {
      const { taken } = hands.work
      const isUp = taken !== null && isHeld(taken)
      // They walk on as soon as they have it, to the side.
      if (isUp) scene.player.x += WALKING * hands.slowdown(vec3(1, 0, 0)) * STEP
      const moment = scene.go(STEP)
      if (!isUp) continue
      expect(palmTo(scene.world.items.get(1)!, moment), `after ${t.toFixed(2)} s`).toBeLessThan(0.04)
      expect(flat(body.translation(), scene.player as unknown as Vec3), `after ${t.toFixed(2)} s`).toBeLessThan(1.15)
    }
    expect(scene.player.x - begin.x).toBeGreaterThan(1)
    expect(hands.isReady).toBe(true)
  })
})

describe('whatever is offered', () => {
  const kinds = [['bark', 1], ['fungus', 1], ['moss', 1], ['stick', 1], ['rock', 0.5], ['rock', 1.3], ['shovel', 1]] as const
  const holdsStone = (scene: GearScene): void => {
    scene.put(2, 'rock', 0.9, 0.1, 0.5)
    scene.go(0.6)
    reachFor(scene, 2)
    scene.go(1.4)
  }
  /** Goes backward, away from a thing, and stops where it is offered for the last time. Returns how far away it is there. */
  const standsAtLimit = (scene: GearScene, kind: ItemKind, size: number, aside: number, turned: number): number => {
    const { body } = scene.put(1, kind, 1, aside, size, turned)
    scene.go(0.6)
    const isOffered = (): boolean => {
      scene.lookAtItem(1)
      scene.go(STEP)
      const target = scene.gear.aim()
      return target?.type === 'item' && target.id === 1
    }
    expect(isOffered()).toBe(true)
    const steps = (toward: 1 | -1, wanted: boolean): void => {
      for (let n = 0; n < 60 && isOffered() !== wanted; n++) scene.player.z += toward * 0.02
      scene.go(0.3)
    }
    steps(1, false)
    steps(-1, true)
    // Right at the limit it depends on where exactly the eyes are.
    scene.player.z -= 0.02
    expect(isOffered()).toBe(true)
    return flat(body.translation(), scene.player as unknown as Vec3)
  }
  const isPacked = ({ gear, world }: GearScene): boolean =>
    gear.backpack.slots.some((slot) => slot?.items.some(({ id }) => id === 1)) && !world.items.get(1)!.body.isEnabled()
  const cases = kinds.flatMap(([kind, size]) => [-0.4, 0, 0.4].map((aside) => [kind, size, aside] as const))

  it.each(cases)('gets into the hand: %s, size %d, %d m aside', (kind, size, aside) => {
    for (const turned of [0.4, 2]) {
      const scene = gearScene()
      const far = standsAtLimit(scene, kind, size, aside, turned)
      scene.gear.use()
      scene.go(2.4)
      expect(scene.gear.hands.item?.id, `${far.toFixed(2)} m away`).toBe(1)
      expect(scene.gear.hands.isReady).toBe(true)
      // Nobody has to stand right in front of it.
      expect(far).toBeGreaterThan(1.25)
    }
  })

  it.each(cases)('gets into the backpack when it is put away at once: %s, size %d, %d m aside', (kind, size, aside) => {
    const scene = gearScene()
    const far = standsAtLimit(scene, kind, size, aside, 0.4)
    scene.gear.use()
    scene.go(3 * STEP)
    scene.gear.stowHeld()
    scene.go(2.4)
    expect(isPacked(scene), `${far.toFixed(2)} m away`).toBe(true)
    expect(far).toBeGreaterThan(1.25)
  })

  it.each(cases)('gets there with the left hand while the right one holds a stone: %s, size %d, %d m aside', (kind, size, aside) => {
    const scene = gearScene()
    holdsStone(scene)
    const far = standsAtLimit(scene, kind, size, aside, 0.4)
    scene.gear.use()
    scene.go(2.4)
    expect(isPacked(scene), `${far.toFixed(2)} m away`).toBe(true)
    expect(far).toBeGreaterThan(1.25)
  })

  const shaped = {
    'in a hollow': ({ ground, placed }: GearScene): void => { const { x, z } = placed(1, 0); for (const aside of [-0.2, 0, 0.2]) ground.dig(x + aside, z) },
    'on a heap': ({ ground, placed }: GearScene): void => { const { x, z } = placed(1, 0); for (let n = 0; n < 4; n++) ground.heap(x, z, 0.01) },
  } as const
  const uneven = (['in a hollow', 'on a heap'] as const).flatMap((where) => (['bark', 'moss', 'stick'] as const).map((kind) => [kind, where] as const))
  it.each(uneven)('gets into the hand from uneven ground: %s %s', (kind, where) => {
    const scene = gearScene()
    shaped[where](scene)
    expect(Math.abs(scene.ground.changeAt(scene.placed(1, 0).x, scene.placed(1, 0).z))).toBeGreaterThan(0.05)
    const far = standsAtLimit(scene, kind, 1, 0, 0.4)
    scene.gear.use()
    scene.go(2.4)
    expect(scene.gear.hands.item?.id, `${far.toFixed(2)} m away`).toBe(1)
    // Arms get less far down into a hole.
    expect(far).toBeGreaterThan(where === 'on a heap' ? 1.2 : 1)
  })

  it.each(['bark', 'fungus', 'moss', 'rock'] as const)('is never more than the arms can do, for every shape: %s', (kind) => {
    const scene = gearScene()
    const view = scene.view()
    const turns = [0.3, 1.1, 2.2, 3.3, 4.4, 5.5]
    let id = 0
    for (let variant = 0; variant < VARIANTS[kind]; variant++) for (const size of [0.7, 1.1, 1.5]) for (const [n, turned] of turns.entries()) {
      const item = scene.world.addItem({ id: ++id, kind, variant, scale: size }, scene.placed(1, 0), quatFromYaw(turned))
      const hands = kind === 'rock' && item.mass > TWO_HANDED ? SIDES : [SIDES[n % 2]!]
      const lieAt = (ahead: number): void => item.body.setTranslation(scene.placed(ahead, ((n % 3) - 1) * 0.35, 0.08), false)
      // The last place, going away in steps of a centimetre, that would be offered.
      let ahead = 1
      for (lieAt(ahead); isInReach(scene.world, item, hands, view); lieAt(ahead)) ahead += 0.01
      lieAt(ahead - 0.01)
      const { bend, grasp } = fromGround(scene.world, item, hands, turnFor(item, view, item.body.rotation(), hands[0]), view)
      expect(getThere(view, bend, onThing(grasp(0), poseOf(item))), `shape ${variant}, size ${size}, turned by ${turned}, ${ahead.toFixed(2)} m ahead`).toBe(true)
      expect(ahead).toBeGreaterThan(1.1)
    }
  })

  it('is not hidden by something out of reach', () => {
    const scene = gearScene()
    scene.put(1, 'rock', 1.1, 0, 0.5)
    scene.put(2, 'rock', 1.62, 0, 0.5)
    scene.go(0.6)
    // Between both, and closer to the one further away.
    scene.lookAt(scene.placed(1.45, 0))
    scene.go(0.1)
    expect(scene.gear.aim()).toMatchObject({ type: 'item', id: 1 })
  })
})

describe('a trunk in the way', () => {
  const trunk = { ahead: 0.75, radius: 0.2 }
  const atTrunk = (lies: number): GearScene => {
    const scene = gearScene()
    scene.addTree(7, trunk.ahead, 0, trunk.radius)
    scene.put(1, 'rock', lies, 0.12, 0.5)
    scene.go(1.2)
    return scene
  }

  it('hides what lies behind it: nobody reaches through a tree', () => {
    const scene = atTrunk(1.3)
    for (const aside of [-0.1, 0, 0.1, 0.2]) {
      scene.lookAt(add(scene.world.items.get(1)!.body.translation(), vec3(aside, 0, 0)))
      scene.go(0.1)
      expect(scene.gear.aim()?.type, `looking ${aside} m beside it`).not.toBe('item')
    }
  })

  it('keeps the head out: whoever picks up something at its foot goes down along it', () => {
    const scene = atTrunk(0.42)
    reachFor(scene, 1)
    const middle = scene.placed(trunk.ahead, 0)
    let deepest = 0
    scene.go(2.2, ({ eye, bend }) => {
      expect(flat(eye, middle)).toBeGreaterThan(trunk.radius + 0.12)
      deepest = Math.max(deepest, -bend.y)
    })
    expect(deepest).toBeGreaterThan(0.35)
    expect(scene.gear.hands.isReady).toBe(true)
  })
})

describe('the left hand', () => {
  it('fetches a shovel, too, by the bar, while the right one holds a stone', () => {
    const scene = gearScene()
    scene.put(1, 'rock', 0.9, 0.1, 0.6)
    const shovel = scene.put(2, 'shovel', 1, -0.2, 1, 0.4)
    scene.go(1.2)
    reachFor(scene, 1)
    scene.go(1.6)
    scene.lookAt(shovel.body.translation())
    scene.go(0.1)
    scene.gear.use()
    let carried = 0
    const onBar = ({ handling }: Moment): void => {
      const { left } = scene.gear.hands.work.stowing
      if (left?.item !== shovel || !isHeld(left)) return
      carried++
      const [at, end] = [shovel.body.translation(), vec3(SHOVEL.grip, 0, 0)]
      expect(Math.abs(length(sub(handling.grips.left!.position, at)) - length(end))).toBeLessThan(0.12)
    }
    scene.go(2.5, onBar)
    expect(carried * STEP).toBeGreaterThan(0.3)
    expect(shovel.body.isEnabled()).toBe(false)
    expect(scene.gear.hands.item?.id).toBe(1)
  })
})

describe('whatever the player does meanwhile', () => {
  it('a thing that is being lifted comes along to another place at once', () => {
    const scene = gearScene()
    const { body } = scene.put(1, 'rock', 0.9, 0.1, 0.7)
    scene.go(1.2)
    reachFor(scene, 1)
    scene.go(0.9)
    scene.player.x -= 6
    scene.go(3 * STEP)
    expect(length(sub(body.translation(), scene.view().eye))).toBeLessThan(1.4)
    scene.go(1)
    expect(scene.gear.hands.isReady).toBe(true)
  })

  it('a stroke of the shovel stays in front of somebody who turns around', () => {
    for (const angle of [2.6, 3.14, -2.9]) {
      const scene = gearScene()
      const shovel = scene.put(1, 'shovel', 0.9)
      scene.go(1.2)
      reachFor(scene, 1)
      scene.go(2)
      scene.lookAt(scene.placed(1, 0))
      scene.go(0.2)
      scene.gear.primaryStart()
      scene.gear.primaryEnd(vec3(0, 0, 0))
      scene.go(0.3)
      expect(scene.gear.hands.isStroking).toBe(true)
      scene.player.looksAt = add(scene.view().eye, vec3(-Math.sin(angle) * 2, -1.5, -Math.cos(angle) * 2))
      const head = headWatch()
      scene.go(1.6, (moment) => {
        head.seen(moment)
        // Its middle, seen from the chest.
        const way = sub(shovel.body.translation(), moment.pose.get('chest')!.position)
        expect(dot(way, aheadOf(scene.player.yaw)), `turned by ${angle}`).toBeGreaterThan(0)
      })
      expect(head.most.speed, `turned by ${angle}`).toBeLessThan(4.5)
    }
  })

  it('a stick does not flip over in a blow, wherever the player looks', () => {
    for (const pitch of [-1.5, -1.4, -1.2, -0.6, 0, 0.7]) {
      const scene = gearScene()
      const { body } = scene.put(1, 'stick', 0.9)
      scene.go(1.2)
      reachFor(scene, 1)
      scene.go(1.8)
      scene.player.pitch = pitch
      scene.go(0.4)
      scene.gear.hands.startSwing()
      let [before, fastest] = [body.rotation(), 0]
      scene.go(1, () => { fastest = Math.max(fastest, turningBetween(before, body.rotation())); before = body.rotation() })
      // Straight down it is the longest way. A stick that flips over does more than 150 radians per second.
      expect(fastest, `pitch ${pitch}`).toBeGreaterThan(8)
      expect(fastest, `pitch ${pitch}`).toBeLessThan(60)
    }
  })
})
