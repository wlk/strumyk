import { beforeAll, describe, expect, it } from 'vitest'
import { add, distance, normalize, rotate, scale, sub, type Vec3 } from '../src/core/math'
import { loadRapier, STEP, type Item } from '../src/physics/physicsWorld'
import { gearScene, handWatch, headWatch, palmsTo, palmTo, type GearScene } from './gearScene'

beforeAll(loadRapier)

const endsOf = ({ shape, scale: size, body }: Item): readonly [low: Vec3, high: Vec3] => {
  if (shape.kind === 'rock') throw new Error('no wood')
  const [a, b] = [shape.limbs[0]![0]!, shape.limbs[0]!.at(-1)!].map((end) => add(body.translation(), rotate(body.rotation(), scale(end, size)))) as [Vec3, Vec3]
  return a.y < b.y ? [a, b] : [b, a]
}
const steepness = (item: Item): number => { const [low, high] = endsOf(item); return normalize(sub(high, low)).y }

/** Somebody who has just picked this up. */
const withStick = (): { readonly scene: GearScene; readonly stick: Item } => {
  const scene = gearScene()
  const stick = scene.put(1, 'stick', 0.8, 0.1)
  scene.go(0.5)
  scene.lookAtItem(1)
  scene.go(0.05)
  scene.gear.use()
  scene.go(1.5)
  return { scene, stick }
}
const withBranch = (yaw = 0): { readonly scene: GearScene; readonly branch: Item } => {
  const scene = gearScene()
  const branch = scene.put(1, 'branch', 0.8, 0, 1, yaw)
  scene.go(1)
  scene.lookAt(branch.body.worldCom())
  scene.go(0.05)
  scene.gear.use()
  scene.go(2)
  return { scene, branch }
}

describe('standing a stick up', () => {
  it('it stays where it was pushed into the soil, and the hand is empty again', () => {
    const { scene: { world, gear, events, player, go }, stick } = withStick()
    expect(gear.hands.item?.id).toBe(1)
    player.pitch = -0.95
    go(0.1)
    gear.standUp()
    go(1.5)
    expect(gear.hands.item?.id).toBeUndefined()
    expect(world.isFast(stick)).toBe(true)
    expect(steepness(stick)).toBeGreaterThan(0.98)
    const before = stick.body.translation()
    go(1)
    expect(distance(stick.body.translation(), before)).toBe(0)
    expect(events.some(({ type }) => type === 'stood')).toBe(true)
  })

  it('the hand stays on it until it stands, and nothing jumps', () => {
    const { scene, stick } = withStick()
    scene.player.pitch = -0.95
    scene.go(0.3)
    const [head, hands] = [headWatch(), handWatch(scene)]
    scene.gear.standUp()
    let least = Infinity
    let last = stick.body.translation()
    for (let t = 0; t < 1.5; t += STEP) {
      const moment = scene.step()
      head.seen(moment)
      hands.seen(moment)
      if (scene.gear.hands.work.raising) least = Math.max(least === Infinity ? 0 : least, palmTo(stick, moment))
      expect(distance(stick.body.translation(), last) / STEP).toBeLessThan(4)
      last = stick.body.translation()
    }
    expect(least).toBeLessThan(0.06)
    expect(head.most.speed).toBeLessThan(2.5)
    expect(head.most.jerk).toBeLessThan(0.5)
    expect(hands.most.right).toBeLessThan(1.5)
  })

  it('it can be taken again', () => {
    const { scene: { world, gear, player, lookAt, go }, stick } = withStick()
    player.pitch = -0.95
    go(0.1)
    gear.standUp()
    go(2.5)
    lookAt(stick.body.worldCom())
    go(0.1)
    expect(gear.aim()).toMatchObject({ type: 'item', id: 1 })
    gear.use()
    go(1.5)
    expect(gear.hands.item?.id).toBe(1)
    expect(world.isFast(stick)).toBe(false)
    expect(gear.hands.isReady).toBe(true)
  })
})

describe('standing a branch up', () => {
  it('without anything to lean on it stays in the hands, and the player is told why', () => {
    const { scene: { gear, events, player, go } } = withBranch()
    player.pitch = -0.3
    go(0.2)
    gear.standUp()
    go(0.5)
    expect(events.at(-1)).toEqual({ type: 'notice', notice: 'noHold' })
    expect(gear.hands.item?.id).toBe(1)
  })

  for (const [name, yaw] of [['lay across', 0], ['pointed at the player', Math.PI / 2], ['pointed away', -Math.PI / 2]] as const) {
    it(`one that ${name} leans on a trunk, and both hands stay on it until then`, () => {
      const { scene, branch } = withBranch(yaw)
      const { world, gear, events, player, placed, addTree, go, step } = scene
      // Beyond whatever the player has pulled the branch to.
      addTree(9, 2.1, 0, 0.14)
      player.looksAt = placed(2.1, 0, 0.9)
      go(0.6)
      const [head, hands] = [headWatch(), handWatch(scene)]
      gear.standUp()
      expect(events).toEqual([expect.objectContaining({ type: 'grab' })])
      expect(gear.hands.work.raising?.item.id).toBe(1)
      // One end stays on the ground.
      expect(gear.hands.aloft).toHaveLength(0)
      const start = steepness(branch)
      let furthest = 0
      while (gear.hands.work.raising) {
        const moment = step()
        head.seen(moment)
        hands.seen(moment)
        furthest = Math.max(furthest, ...palmsTo(branch, moment))
      }
      expect(world.isFast(branch)).toBe(true)
      expect(steepness(branch)).toBeGreaterThan(Math.max(0.5, start))
      expect(steepness(branch)).toBeLessThan(0.999)
      expect(furthest).toBeLessThan(0.12)
      expect(head.most.speed).toBeLessThan(2.5)
      expect(head.most.jerk).toBeLessThan(0.5)
      expect(Math.max(hands.most.left, hands.most.right)).toBeLessThan(2.5)
      go(1)
      expect(gear.hands.item?.id).toBeUndefined()
    })
  }

  it('whoever walks away lets go of it', () => {
    const { scene: { gear, world, player, addTree, lookAt, placed, go }, branch } = withBranch()
    addTree(9, 2.1, 0, 0.14)
    lookAt(placed(2.1, 0, 0.9))
    go(0.4)
    gear.standUp()
    go(0.3)
    expect(gear.hands.work.raising?.item.id).toBe(1)
    player.z += 5
    go(1)
    expect(gear.hands.work.raising?.item.id).toBeUndefined()
    expect(world.isFast(branch)).toBe(false)
    expect(branch.body.isDynamic()).toBe(true)
  })
})
