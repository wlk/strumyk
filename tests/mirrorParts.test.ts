import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { MirrorPass } from '../src/render/mirrorPass'
import { BouldersPart } from '../src/render/parts/bouldersPart'
import type { Frame, Studio, ViewPart } from '../src/render/parts/studio'
import { ThingsPart } from '../src/render/parts/thingsPart'
import { WoodPart } from '../src/render/parts/woodPart'
import { startSession, type Session } from './session'

let session: Session
let studio: Studio
beforeAll(async () => {
  session = await startSession({})
  studio = { sim: session.sim, layout: session.sim.layout } as Studio
}, 60_000)

const frame = (): Frame => {
  const eye = session.sim.eyeAt(1)
  return { pose: { eye: new THREE.Vector3(eye.x, eye.y, eye.z), level: eye, yaw: 0, pitch: 0, roll: 0 }, sight: { x: eye.x, z: eye.z, yaw: 0 }, alpha: 1, dt: 0, env: session.sim.environment, sunny: false, unseen: false }
}
/** Corners that a part draws for the eyes, and for the water. */
const drawnBy = (part: ViewPart): { readonly seen: number; readonly mirrored: number } => {
  const corners = (): number => {
    let sum = 0
    for (const object of part.objects ?? []) object.traverseVisible((child) => {
      if (child instanceof THREE.Mesh) sum += (child.geometry as THREE.BufferGeometry).getAttribute('position').count * (child instanceof THREE.InstancedMesh ? child.count : 1)
    })
    return sum
  }
  part.update?.(frame())
  const seen = corners()
  let mirrored = 0
  new MirrorPass({ shadowMap: { needsUpdate: false } } as THREE.WebGLRenderer, [part]).draw(() => { mirrored = corners() })
  expect(corners()).toBe(seen)
  return { seen, mirrored }
}

describe('the mirror image in the water', () => {
  it('has coarser boulders, and no fallen wood that is far away', () => {
    for (const part of [new BouldersPart(studio), new WoodPart(studio)]) {
      const { seen, mirrored } = drawnBy(part)
      expect(mirrored, part.constructor.name).toBeGreaterThan(0)
      expect(mirrored, part.constructor.name).toBeLessThan(seen * 0.7)
    }
  })

  it('has everything that lies around, but nothing that hangs in the hands of the player', () => {
    const { sim, run } = session
    const part = new ThingsPart(studio)
    const lying = drawnBy(part)
    expect(lying.mirrored).toBe(lying.seen)
    const { feet } = sim.player
    const stone = [...sim.physics.items.values()].find(({ kind, mass }) => kind === 'rock' && mass < 4)!
    stone.body.setTranslation(vec3(feet.x, feet.y + 0.2, feet.z - 0.7), true)
    run(0.5)
    sim.hands.take(stone.id, stone.body.translation())
    // The hand is on its way, and the stone still lies there.
    run(0.1, {}, -1.1)
    expect(sim.hands.item).toBe(stone)
    const reaching = drawnBy(part)
    expect(reaching.mirrored).toBe(reaching.seen)
    run(1.5)
    const held = drawnBy(part)
    expect(held.mirrored).toBeLessThan(held.seen)
  })
})
