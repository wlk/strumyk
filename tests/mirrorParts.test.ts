import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { MirrorPass } from '../src/render/mirrorPass'
import { BouldersPart } from '../src/render/parts/bouldersPart'
import type { Frame, Studio, ViewPart } from '../src/render/parts/studio'
import { ThingsPart } from '../src/render/parts/thingsPart'
import { WoodPart } from '../src/render/parts/woodPart'
import { startSession, type Session } from './session'
import { cornersFor, eyesAt, type Viewer } from './viewers'

let session: Session
let studio: Studio
beforeAll(async () => {
  session = await startSession({})
  const { sim } = session
  studio = { sim, layout: sim.layout, camera: eyesAt() } as Studio
}, 60_000)

const frame = (): Frame => {
  const eye = session.sim.eyeAt(1)
  studio.camera.position.set(eye.x, eye.y, eye.z)
  studio.camera.updateMatrixWorld()
  return { pose: { eye: new THREE.Vector3(eye.x, eye.y, eye.z), level: eye, yaw: 0, pitch: 0, roll: 0 }, sight: { x: eye.x, z: eye.z, yaw: 0 }, alpha: 1, dt: 0, env: session.sim.environment, sunny: false, unseen: false }
}
/** Corners that a part draws for the sun, which sees everything around, and for the water. */
const drawnBy = (part: ViewPart): { readonly around: number; readonly mirrored: number } => {
  const corners = (viewer: Viewer): number => cornersFor(viewer, part.objects ?? [])
  part.update?.(frame())
  const [around, seen] = [corners('shadowsNear'), corners('eyes')]
  let mirrored = 0
  new MirrorPass({ shadowMap: { needsUpdate: false } } as THREE.WebGLRenderer, [part]).draw(() => { mirrored = corners('water') })
  expect([corners('shadowsNear'), corners('eyes')]).toEqual([around, seen])
  return { around, mirrored }
}

describe('the mirror image in the water', () => {
  it('has coarser boulders, and no fallen wood that is far away', () => {
    for (const part of [new BouldersPart(studio), new WoodPart(studio)]) {
      const { around, mirrored } = drawnBy(part)
      expect(mirrored, part.constructor.name).toBeGreaterThan(0)
      expect(mirrored, part.constructor.name).toBeLessThan(around * 0.7)
    }
  })

  it('has everything that lies around, but nothing that hangs in the hands of the player', () => {
    const { sim, run } = session
    const part = new ThingsPart(studio)
    const lying = drawnBy(part)
    expect(lying.mirrored).toBe(lying.around)
    const { feet } = sim.player
    const stone = [...sim.physics.items.values()].find(({ kind, mass }) => kind === 'rock' && mass < 4)!
    stone.body.setTranslation(vec3(feet.x, feet.y + 0.2, feet.z - 0.7), true)
    run(0.5)
    sim.hands.take(stone.id, stone.body.translation())
    // The hand is on its way, and the stone still lies there.
    run(0.1, {}, -1.1)
    expect(sim.hands.item).toBe(stone)
    const reaching = drawnBy(part)
    expect(reaching.mirrored).toBe(reaching.around)
    run(1.5)
    const held = drawnBy(part)
    expect(held.mirrored).toBeLessThan(held.around)
  })
})
