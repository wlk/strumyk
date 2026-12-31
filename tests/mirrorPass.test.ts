import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, type Item } from '../src/physics/physicsWorld'
import { Boulders } from '../src/render/boulders'
import { MirrorPass } from '../src/render/mirrorPass'
import { ItemRenderer } from '../src/render/objects'
import type { BoulderPlacement, ItemKind } from '../src/world/layout'
import { drawnFor, eyesAt, type Viewer } from './viewers'

const renderer = () => ({ shadowMap: { needsUpdate: true } }) as unknown as THREE.WebGLRenderer

describe('while the mirror image is drawn', () => {
  it('nothing is there that the water does not mirror, and no shadow is drawn anew', () => {
    const [leaves, frog, trees] = [new THREE.Group(), new THREE.Group(), new THREE.Group()]
    frog.visible = false
    const told: boolean[] = []
    const gl = renderer()
    const pass = new MirrorPass(gl, [{ objects: [leaves, frog], hiddenInMirror: [leaves, frog] }, { objects: [trees], mirrored: (is) => { told.push(is) } }])
    let seen: readonly boolean[] = []
    pass.draw(() => { seen = [leaves.visible, trees.visible, gl.shadowMap.needsUpdate, ...told] })
    expect(seen).toEqual([false, true, false, true])
    expect([leaves.visible, frog.visible, trees.visible, gl.shadowMap.needsUpdate]).toEqual([true, false, true, true])
    expect(told).toEqual([true, false])
  })

  it('an error leaves nothing invisible', () => {
    const leaves = new THREE.Group()
    expect(() => new MirrorPass(renderer(), [{ hiddenInMirror: [leaves] }]).draw(() => { throw new Error('no graphics card') })).toThrow('no graphics card')
    expect(leaves.visible).toBe(true)
  })
})

describe('boulders', () => {
  // One metre apart, from the feet of the player on, all of the same shape: ahead of them and behind.
  const row = Array.from({ length: 41 }, (_, n): BoulderPlacement => ({ variant: 0, x: 0, y: 0, z: 16 - n, yaw: 0, scale: 1 }))
  const view = new Boulders(row)
  /** Which stones a viewer draws, by how far ahead of the player they are, and with how many corners in all. */
  const drawn = (viewer: Viewer) => {
    const meshes = drawnFor(viewer, view.group)
    const stones = meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, n) => { const at = new THREE.Matrix4(); mesh.getMatrixAt(n, at); return Math.round(-at.elements[14]!) }))
    return { stones: stones.toSorted((a, b) => a - b), corners: meshes.reduce((sum, { geometry, count }) => sum + geometry.getAttribute('position').count * count, 0) }
  }
  const mirrored = (): ReturnType<typeof drawn> => {
    view.showMirrored(true)
    const all = drawn('water')
    view.showMirrored(false)
    return all
  }
  const everywhere = row.map(({ z }) => -z).toSorted((a, b) => a - b)

  it('are drawn for the eyes where they look, and all around for the sun: their shadows may fall into the picture', () => {
    view.assign(eyesAt())
    const { stones } = drawn('eyes')
    expect(stones).toEqual(expect.arrayContaining(everywhere.filter((ahead) => ahead > 2)))
    expect(stones.filter((ahead) => ahead < -2)).toEqual([])
    expect(drawn('shadowsNear').stones).toEqual(everywhere)
    expect(drawn('shadowsFar').stones).toEqual(everywhere)
  })

  it('are all there in the water, with a fraction of their corners, and then as before for the eyes', () => {
    view.assign(eyesAt({ pitch: -0.2 }))
    const [seen, sun] = [drawn('eyes'), drawn('shadowsNear')]
    const inWater = mirrored()
    expect(inWater.stones).toEqual(everywhere)
    expect(inWater.corners).toBeLessThan(sun.corners * 0.5)
    expect(drawn('eyes')).toEqual(seen)
    expect(drawn('shadowsNear')).toEqual(sun)
  })

  it('close to the player are as fine in the water as ever, also those beside the picture', () => {
    view.assign(eyesAt({ yaw: Math.PI / 2 }))
    view.showMirrored(true)
    const [finest] = drawnFor('water', view.group).toSorted((a, b) => b.geometry.getAttribute('position').count - a.geometry.getAttribute('position').count)
    view.showMirrored(false)
    // From two metres behind to two metres ahead.
    expect(finest!.count).toBe(5)
  })

  it('are drawn for whoever turns around, before they come into the picture', () => {
    for (let yaw = 0; yaw <= Math.PI; yaw += 0.03) {
      const eyes = eyesAt({ yaw })
      view.assign(eyes)
      const { stones } = drawn('eyes')
      const inPicture = everywhere.filter((ahead) => { const at = new THREE.Vector3(0, 0, -ahead).project(eyes); return Math.abs(at.x) < 1 && Math.abs(at.y) < 1 && at.z < 1 })
      expect(stones, `turned by ${yaw}`).toEqual(expect.arrayContaining(inPicture))
    }
  })
})

describe('things in the hands of the player', () => {
  beforeAll(loadRapier)

  const KINDS: readonly ItemKind[] = ['rock', 'rock', 'rock', 'stick', 'shovel']
  /** Everything that somebody draws: where the instances of all meshes are, and the shovel. */
  const drawnIn = ({ group }: ItemRenderer, viewer: Viewer): readonly number[] => [
    ...drawnFor(viewer, group).flatMap((mesh) => Array.from({ length: mesh.count }, (_, n) => { const at = new THREE.Matrix4(); mesh.getMatrixAt(n, at); return at.elements[12]! })),
    ...group.children.flatMap((child) => (child.visible && !(child instanceof THREE.InstancedMesh) ? [child.position.x] : [])),
  ].toSorted((a, b) => a - b)
  /** Things one beside the other along x, a metre apart, and somebody who sees all of them two metres ahead. */
  const scene = () => {
    const world = new PhysicsWorld()
    const items = KINDS.map((kind, n): Item => world.addItem({ id: n + 1, kind, variant: 0, scale: 1 }, vec3(n, 1, -2), { x: 0, y: 0, z: 0, w: 1 }))
    const view = new ItemRenderer(KINDS.map((kind) => ({ kind, variant: 0 })))
    const show = (inHand: readonly Item[], eyes = eyesAt({ at: [2, 1.7, 1], pitch: -0.2 })) => {
      view.update(items, { alpha: 1, dt: 0, cover: () => 0, snowOn: () => null, inHand }, eyes)
      const [all, sun] = [drawnIn(view, 'eyes'), drawnIn(view, 'shadowsNear')]
      view.leaveOutHeld(true)
      const mirrored = drawnIn(view, 'water')
      view.leaveOutHeld(false)
      expect(drawnIn(view, 'eyes')).toEqual(all)
      return { all, sun, mirrored }
    }
    return { world, items, show }
  }
  const ALL = [0, 1, 2, 3, 4]

  it('are in the picture but not in the mirror image, where nobody is seen who holds them', () => {
    const { world, items: [first, , , stick, shovel], show } = scene()
    expect(show([])).toEqual({ all: ALL, sun: ALL, mirrored: ALL })
    // The other stones of the same shape stay.
    expect(show([first!, stick!])).toEqual({ all: ALL, sun: ALL, mirrored: [1, 2, 4] })
    expect(show([shovel!])).toEqual({ all: ALL, sun: ALL, mirrored: [0, 1, 2, 3] })
    // A shovel that sticks in the ground is seen in the water.
    expect(show([]).mirrored).toContain(4)
    world.dispose()
  })

  it('and those outside of the picture are there only for the sun and for the water', () => {
    const { world, items: [first], show } = scene()
    // Turned to the right: what lies on the left is out of the picture. The shovel is always drawn.
    const eyes = eyesAt({ at: [2, 1.2, 0], yaw: -1.9 })
    const { all, sun, mirrored } = show([], eyes)
    expect(all).toEqual([4])
    expect([sun, mirrored]).toEqual([ALL, ALL])
    // What is in the hand is drawn in any case, and so are the others of its shape.
    expect(show([first!], eyes)).toEqual({ all: [0, 1, 2, 4], sun: ALL, mirrored: [1, 2, 3, 4] })
    world.dispose()
  })

  it('and one in the hand that is seen does not take the place of one behind the player in the water', () => {
    const { world, items: [, , third], show } = scene()
    // Past the second stone toward the third one, which is in the hand. The first one lies behind.
    const eyes = eyesAt({ at: [1.2, 1.2, -2], yaw: -Math.PI / 2 })
    expect(show([], eyes).all).not.toContain(0)
    expect(show([third!], eyes).mirrored).toEqual([0, 1, 3, 4])
    world.dispose()
  })
})
