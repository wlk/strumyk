import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import { gearScene, type GearScene } from './gearScene'

beforeAll(loadRapier)

const HAZEL = 0.035
const degrees = (angle: number): number => (angle * Math.PI) / 180
/** Turns the view, seen from −z: to the right and up. */
const look = (scene: GearScene, right: number, up: number): void => {
  scene.player.yaw = -degrees(right)
  scene.player.pitch = degrees(up)
  scene.go(0.1)
}
const shakes = (scene: GearScene): readonly number[] => {
  scene.gear.use()
  scene.go(0.6)
  return scene.events.flatMap((event) => (event.type === 'shakeTree' ? [event.treeId] : []))
}

describe('shaking a tree without aiming exactly', () => {
  it.each([
    ['at it', 0, 0], ['a little beside it', 8, 0], ['well to the left of it', -20, 0], ['well to the right of it', 20, 0],
    ['at its foot', 0, -50], ['up into its crown', 0, 50], ['down and beside it', 15, -35],
  ])('works for a thin hazel when somebody looks %s', (_, right, up) => {
    const scene = gearScene()
    scene.addTree(7, 1.2, 0, HAZEL)
    look(scene, right, up)
    expect(scene.gear.aim()).toMatchObject({ type: 'tree', id: 7 })
    expect(shakes(scene)).toEqual([7])
  })

  it.each([['looks away from it', 1.2, 50, 0], ['has it behind them', 1.2, 180, 0], ['looks at their boots', 1.2, 0, -75], ['stands too far away', 2.2, 0, 0]])('does nothing when somebody %s', (_, ahead, right, up) => {
    const scene = gearScene()
    scene.addTree(7, ahead, 0, HAZEL)
    look(scene, right, up)
    expect(scene.gear.aim()).toBeNull()
    expect(shakes(scene)).toEqual([])
  })

  it('takes the tree that is closer to the middle of the picture', () => {
    const scene = gearScene()
    scene.addTree(7, 1.1, -0.3, HAZEL)
    scene.addTree(8, 1.1, 0.3, HAZEL)
    look(scene, -4, 0)
    expect(scene.gear.aim()).toMatchObject({ type: 'tree', id: 7 })
    look(scene, 4, 0)
    expect(scene.gear.aim()).toMatchObject({ type: 'tree', id: 8 })
  })

  it('a thing that somebody looks at comes before a tree beside it', () => {
    const scene = gearScene()
    scene.addTree(7, 1.1, 0.25, HAZEL)
    scene.put(1, 'rock', 0.9)
    scene.go(1.2)
    scene.lookAtItem(1)
    scene.go(0.1)
    expect(scene.gear.aim()).toMatchObject({ type: 'item', id: 1 })
  })

  it('nobody reaches through a wall', () => {
    const scene = gearScene()
    scene.addTree(7, 1.2, 0, HAZEL)
    const rotation = { x: 0, y: 0, z: 0, w: 1 }
    scene.world.addRuins([{ center: scene.placed(0.8, 0, 1), half: vec3(1.5, 2, 0.1), rotation, material: 'stone', part: 'wall' }])
    look(scene, 10, 0)
    expect(scene.gear.aim()).toBeNull()
  })
})
