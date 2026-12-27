import { beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { isHeld } from '../src/player/pickUp'
import { SHOVEL } from '../src/world/itemShapes'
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
