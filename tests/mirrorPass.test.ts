import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, type Item } from '../src/physics/physicsWorld'
import { Boulders } from '../src/render/boulders'
import { MirrorPass } from '../src/render/mirrorPass'
import { ItemRenderer } from '../src/render/objects'
import type { BoulderPlacement, ItemKind } from '../src/world/layout'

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
  // One metre apart, from the feet of the player on, all of the same shape.
  const row = Array.from({ length: 24 }, (_, n): BoulderPlacement => ({ variant: 0, x: 0, y: 0, z: -n, yaw: 0, scale: 1 }))
  const view = new Boulders(row)
  const meshes = view.group.children.filter((child) => child instanceof THREE.InstancedMesh)
  /** Which stones are drawn, and with how many corners in all. */
  const drawn = () => {
    const shown = meshes.filter(({ visible }) => visible)
    const stones = shown.flatMap((mesh) => Array.from({ length: mesh.count }, (_, n) => { const at = new THREE.Matrix4(); mesh.getMatrixAt(n, at); return Math.round(-at.elements[14]!) }))
    return { stones: stones.toSorted((a, b) => a - b), corners: shown.reduce((sum, { geometry, count }) => sum + geometry.getAttribute('position').count * count, 0) }
  }

  it('are all there in the water, with a fraction of their corners, and then as before for the eyes', () => {
    view.assign({ x: 0, z: 0, yaw: 0 })
    const seen = drawn()
    view.showMirrored(true)
    const mirrored = drawn()
    view.showMirrored(false)
    expect(seen.stones).toEqual(row.map((_, n) => n))
    expect(mirrored.stones).toEqual(seen.stones)
    expect(mirrored.corners).toBeLessThan(seen.corners * 0.5)
    expect(drawn()).toEqual(seen)
  })
})

describe('things in the hands of the player', () => {
  beforeAll(loadRapier)

  const KINDS: readonly ItemKind[] = ['rock', 'rock', 'rock', 'stick', 'shovel']
  /** Everything that is drawn: where the instances of all meshes are, and the shovel. */
  const drawnIn = ({ group }: ItemRenderer): readonly number[] => group.children.flatMap((child) => {
    if (!child.visible) return []
    if (!(child instanceof THREE.InstancedMesh)) return [child.position.x]
    return Array.from({ length: child.count }, (_, n) => { const at = new THREE.Matrix4(); child.getMatrixAt(n, at); return at.elements[12]! })
  }).toSorted((a, b) => a - b)

  it('are in the picture but not in the mirror image, where nobody is seen who holds them', () => {
    const world = new PhysicsWorld()
    // One beside the other, a metre apart.
    const items = KINDS.map((kind, n): Item => world.addItem({ id: n + 1, kind, variant: 0, scale: 1 }, vec3(n, 1, -2), { x: 0, y: 0, z: 0, w: 1 }))
    const view = new ItemRenderer(KINDS.map((kind) => ({ kind, variant: 0 })))
    const [first, , , stick, shovel] = items
    const show = (inHand: readonly Item[]) => {
      view.update(items, { alpha: 1, dt: 0, cover: () => 0, snowOn: () => null, inHand }, { x: 2, z: 0, yaw: 0 })
      const all = drawnIn(view)
      view.leaveOutHeld(true)
      const mirrored = drawnIn(view)
      view.leaveOutHeld(false)
      expect(drawnIn(view)).toEqual(all)
      return { all, mirrored }
    }
    expect(show([])).toEqual({ all: [0, 1, 2, 3, 4], mirrored: [0, 1, 2, 3, 4] })
    // The other stones of the same shape stay.
    expect(show([first!, stick!])).toEqual({ all: [0, 1, 2, 3, 4], mirrored: [1, 2, 4] })
    expect(show([shovel!])).toEqual({ all: [0, 1, 2, 3, 4], mirrored: [0, 1, 2, 3] })
    // A shovel that sticks in the ground is seen in the water.
    expect(show([]).mirrored).toContain(4)
    world.dispose()
  })
})
