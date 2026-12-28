import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld } from '../src/physics/physicsWorld'
import { MudBodies } from '../src/physics/mudBodies'
import { touchedByMud, touchedByThing } from '../src/physics/touching'
import { Daub } from '../src/world/daub'
import type { ItemKind } from '../src/world/layout'

beforeAll(loadRapier)
const flat = () => 0
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

const scene = () => {
  const world = new PhysicsWorld()
  world.addGround(flat, { minX: -4, maxX: 4, minZ: -4, maxZ: 4 }, 0.25)
  const daub = new Daub()
  const bodies = new MudBodies(world, daub)
  const add = (id: number, kind: ItemKind, x: number, y: number, z = 0) => world.addItem({ id, kind, variant: 0, scale: 1 }, vec3(x, y, z), LEVEL)
  const run = (steps: number) => { for (let n = 0; n < steps; n++) world.step() }
  return { world, daub, bodies, add, run }
}

describe('what touches what', () => {
  it('a stick on the ground lies on it, and mud on the stick clings to it', () => {
    const { world, daub, bodies, add, run } = scene()
    const stick = add(1, 'stick', 0, 0.1)
    run(120)
    expect(touchedByThing(world, stick, flat, bodies.lumpAt).every(({ by, at }) => by === null && at.y < 0.1)).toBe(true)
    daub.put(stick.body.worldCom(), vec3(0, 1, 0), 0.008)
    const [lump] = daub.all
    expect(touchedByMud(world, lump!, flat, bodies.lumpAt).some(({ loose }) => loose === 1)).toBe(true)
    world.setFast(stick, true)
    run(2)
    expect(touchedByMud(world, lump!, flat, bodies.lumpAt).some(({ by }) => by === 'thing 1')).toBe(true)
    expect(touchedByThing(world, stick, flat, bodies.lumpAt).some(({ by }) => by?.startsWith('mud'))).toBe(true)
  })

  it('things that are apart do not touch', () => {
    const { world, daub, bodies, add, run } = scene()
    const [low, high] = [add(1, 'rock', 0, 0.2), add(2, 'rock', 1.5, 0.2)]
    run(120)
    for (const [one, other] of [[low, high], [high, low]] as const) expect(touchedByThing(world, one, flat, bodies.lumpAt).some(({ loose }) => loose === other.id)).toBe(false)
    daub.put(vec3(0.7, 1.2, 0), vec3(0, 0, 1), 0.01)
    run(1)
    expect(touchedByMud(world, [...daub.all][0]!, flat, bodies.lumpAt)).toHaveLength(0)
  })
})
