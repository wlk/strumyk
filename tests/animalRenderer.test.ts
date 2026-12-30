import * as THREE from 'three'
import { afterAll, describe, expect, it } from 'vitest'
import type { Look } from '../src/config/fauna'
import { vec3, type Vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { AnimalRenderer } from '../src/render/animals/animalRenderer'
import { MODELS } from '../src/render/animals/models'
import { legJoints, LEGS } from '../src/render/animals/quadruped'
import { individual } from '../src/sim/fauna/individual'
import { advance, move, setOut, stay, UP, type Leg } from '../src/sim/fauna/route'

const STEP = 1 / 60
const FAR = new THREE.Vector3(0, 1.6, 12)
type Land = (x: number, z: number) => number

const renderers: AnimalRenderer[] = []
afterAll(() => { for (const renderer of renderers) renderer.dispose() })

/** One animal goes its way over the ground, and is drawn. `bones`: where its joints are, picture by picture; `soles`: the same for its feet. */
const drawn = (look: Look, legs: readonly Leg[], seconds: number, land: Land = () => 0) => {
  const renderer = new AnimalRenderer(1, land)
  renderers.push(renderer)
  const { joints } = MODELS[look].body()
  const indexOf = (name: string): number => joints.findIndex((joint) => joint.name === name)
  let animal = setOut({ id: 7, look, scale: 1, self: individual(createRandom(5), look), legs })
  return Array.from({ length: Math.round(seconds / STEP) }, () => {
    animal = advance(animal, STEP)
    renderer.update([animal], 1, STEP, FAR)
    const mesh = renderer.group.children.at(-1) as THREE.SkinnedMesh
    mesh.updateMatrixWorld(true)
    const placeOf = (name: string, below = 0): Vec3 => {
      const { x, y, z } = mesh.skeleton.bones[indexOf(name)]!.localToWorld(new THREE.Vector3(0, -below, 0))
      return vec3(x, y, z)
    }
    return {
      action: animal.action, position: animal.position, chest: placeOf('chest'),
      soles: LEGS.map((leg) => { const name = legJoints(leg)[3]; return placeOf(name, joints[indexOf(name)]!.at[1]) }),
    }
  })
}

describe('an animal in the picture', () => {
  it('a squirrel that leaps onto a trunk stays outside of the bark', () => {
    // The bark is a wall at x = 3.
    const run = move([{ at: vec3(0, 0, 0), up: UP }, { at: vec3(3, 0, 0), up: UP }], 'run', 4.2)
    const out = vec3(-1, 0, 0)
    const climb = move([{ at: vec3(3, 0.05, 0), up: out }, { at: vec3(3, 5, 0), up: out }], 'climb', 2.4)
    const pictures = drawn('squirrel', [run, climb], 2.4)
    const climbing = pictures.filter(({ action, position }) => action === 'climb' && position.y > 0.25)
    expect(climbing.length).toBeGreaterThan(40)
    // Its legs are not quite six centimetres long.
    for (const { chest, position } of climbing) expect(3 - chest.x, `${position.y.toFixed(2)} m up`).toBeGreaterThan(0.025)
  })

  it('stands on the ground as it is drawn, though its way was planned a little above or below', () => {
    // Over a hillside, slantwise: ahead and aside must not be mixed up.
    const land: Land = (x, z) => 0.3 * x - 0.2 * z
    const at = (x: number, off: number) => ({ at: vec3(x, land(x, x * 0.6) + off, x * 0.6), up: UP })
    const pictures = drawn('roeDoe', [move([at(0, 0.08), at(3, -0.06)], 'walk', 1), stay('stand', 5)], 8, land)
    for (const { soles } of pictures.slice(-60)) for (const { x, y, z } of soles) expect(Math.abs(y - land(x, z))).toBeLessThan(0.02)
  })
})
