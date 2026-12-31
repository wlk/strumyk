import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { LOOKS, type Look } from '../src/config/fauna'
import { total } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { MODELS } from '../src/render/animals/models'
import { disposeOwn, ownGeometry } from '../src/render/animals/ownGeometry'
import { Puppet } from '../src/render/animals/puppet'
import { ball, buildBody, type Tube } from '../src/render/animals/shells'
import { individual } from '../src/sim/fauna/individual'
import { TRAY } from '../src/world/feeder'

const built = new Map<Look, THREE.InstancedBufferGeometry>()
const bodyOf = (look: Look): THREE.InstancedBufferGeometry => {
  const known = built.get(look) ?? buildBody(MODELS[look].body())
  built.set(look, known)
  return known
}
const valuesOf = (geometry: THREE.InstancedBufferGeometry, name: string): ArrayLike<number> => geometry.getAttribute(name).array
const rows = (values: ArrayLike<number>, size: number): readonly (readonly number[])[] =>
  Array.from({ length: values.length / size }, (_, n) => Array.from({ length: size }, (_, k) => values[n * size + k]!))

/** Height of the top of the head or the back, metres. */
const HEIGHT: Partial<Record<Look, readonly [number, number]>> = {
  roeBuck: [1.1, 1.35], roeDoe: [1.05, 1.25], boar: [0.78, 0.95], fox: [0.5, 0.65], hare: [0.38, 0.5], hedgehog: [0.1, 0.14], squirrel: [0.13, 0.24], greatTit: [0.04, 0.08], blackbird: [0.08, 0.14], drake: [0.2, 0.32], crane: [0.8, 1],
}

describe('bodies of animals', () => {
  it.each(LOOKS)('%s: whole, on its feet and hung on its joints', (look) => {
    const geometry = bodyOf(look)
    for (const name of ['position', 'normal', 'aCoat', 'aFur', 'skinWeight']) expect(Array.from(valuesOf(geometry, name)).every(Number.isFinite), name).toBe(true)
    const lowest = Math.min(...rows(valuesOf(geometry, 'position'), 3).map(([, y]) => y!))
    expect(Math.abs(lowest)).toBeLessThan(0.025)
    for (const weights of rows(valuesOf(geometry, 'skinWeight'), 4)) expect(total(weights)).toBeCloseTo(1, 2)
    const joints = MODELS[look].body().joints.length
    expect(Math.max(...Array.from(valuesOf(geometry, 'skinIndex')))).toBeLessThan(joints)
  })

  it.each(Object.entries(HEIGHT))('%s: as tall as in nature', (look, [least, most]) => {
    const top = Math.max(...rows(valuesOf(bodyOf(look as Look), 'position'), 3).map(([, y]) => y!))
    expect(top).toBeGreaterThan(least)
    expect(top).toBeLessThan(most)
  })

  it('has surfaces that look outward', () => {
    const geometry = buildBody({ joints: [{ name: 'root', parent: null, at: [0, 0] }], tubes: [ball([0, 0], 1, 'root', () => [1, 1, 1])] })
    const [places, normals] = [rows(valuesOf(geometry, 'position'), 3), rows(valuesOf(geometry, 'normal'), 3)]
    places.forEach((place, n) => expect(place.reduce((sum, v, k) => sum + v * normals[n]![k]!, 0)).toBeGreaterThan(0.3))
  })

  it('melts tubes into each other where they meet', () => {
    const tube = (from: readonly [number, number], to: readonly [number, number], melt: number): Tube => ({ sides: 16, paint: () => [1, 1, 1], skin: 'root', melt, rings: [0, 0.25, 0.5, 0.75, 1].map((t) => ({ at: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], wide: 0.1, high: 0.1 })) })
    const volume = (melt: number): number => {
      const geometry = buildBody({ joints: [{ name: 'root', parent: null, at: [0, 0] }], tubes: [tube([-1, 0], [1, 0], melt), tube([0, 0], [0.001, -1], melt)] })
      return rows(valuesOf(geometry, 'position'), 3).reduce((sum, [x, y, z]) => sum + Math.hypot(x!, y!, z!), 0)
    }
    expect(volume(0.08)).toBeGreaterThan(volume(0))
  })

  it.each([[1.3, 1.3], [-1.3, -1.3], [0.2, 0.2], [3.1, 2.1]])('a deer that watches turns its head to the player: %s radians to the left', (toward, expected) => {
    const { joints } = MODELS.roeDoe.body()
    const puppet = new Puppet(ownGeometry(bodyOf('roeDoe'), individual(createRandom(3), 'roeDoe')), new THREE.MeshBasicMaterial(), joints)
    puppet.rest()
    MODELS.roeDoe.actor(joints, 0.4)(puppet, { action: 'watch', tracks: false, speed: 0, travelled: 0, time: 1, seed: 0.4, carriage: 0, toward, dt: 1, step: { along: 0, aside: 0, rise: 0, turn: 0 }, size: [1, 1, 1], floor: () => 0 })
    puppet.settle(1, () => false)
    puppet.mesh.updateMatrixWorld(true)
    const head = puppet.mesh.skeleton.bones[joints.findIndex(({ name }) => name === 'head')]!
    // Bodies look along +x, and +z is their right side.
    const { x, y, z } = new THREE.Vector3(1, 0, 0).transformDirection(head.matrixWorld)
    expect(Math.abs(Math.atan2(-z, x) - expected)).toBeLessThan(0.15)
    expect(Math.abs(y)).toBeLessThan(0.35)
    puppet.dispose()
  })

  /** Height of the tip of the muzzle above the feet, metres, in somebody of this size who does this. */
  const muzzleOf = (look: Look, size: number, action: 'feed' | 'graze'): number => {
    const { joints } = MODELS[look].body()
    const geometry = bodyOf(look)
    const position = geometry.getAttribute('position')
    const nose = Array.from({ length: position.count }, (_, n) => n).reduce((best, n) => (position.getX(n) > position.getX(best) ? n : best))
    const puppet = new Puppet(ownGeometry(geometry, individual(createRandom(3), look)), new THREE.MeshBasicMaterial(), joints, MODELS[look].sizes)
    const pose = MODELS[look].actor(joints, 0.4)
    puppet.rest()
    pose(puppet, { action, tracks: false, speed: 0, travelled: 0, time: 1, seed: 0.4, carriage: 0, toward: 0, dt: 1, step: { along: 0, aside: 0, rise: 0, turn: 0 }, size: [size, size, size], floor: () => 0 })
    puppet.settle(1, () => true)
    puppet.mesh.updateMatrixWorld(true)
    puppet.mesh.skeleton.update()
    const { y } = puppet.mesh.applyBoneTransform(nose, new THREE.Vector3().fromBufferAttribute(position, nose))
    puppet.dispose()
    return y * size
  }

  it.each([['roeDoe', 0.97], ['roeBuck', 1.04], ['roeWinter', 0.84], ['fawn', 0.66], ['fawn', 0.5], ['boar', 1.06], ['boar', 0.88]] as const)('%s of size %s eats out of the tray of the feeder and not from the ground', (look, size) => {
    expect(muzzleOf(look, size, 'feed')).toBeGreaterThan(TRAY.rim - 0.03)
    expect(muzzleOf(look, size, 'feed')).toBeLessThan(TRAY.rim + 0.2)
    expect(muzzleOf(look, size, 'graze')).toBeLessThan(0.3)
  })

  it('shares its points with others of its kind, and survives them', () => {
    const common = bodyOf('fox')
    const random = createRandom(3)
    const [a, b] = [ownGeometry(common, individual(random, 'fox')), ownGeometry(common, individual(random, 'fox'))]
    expect(a.getAttribute('position')).toBe(b.getAttribute('position'))
    expect(Array.from(valuesOf(a, 'aSelf'))).not.toEqual(Array.from(valuesOf(b, 'aSelf')))
    let freed = 0
    a.addEventListener('dispose', () => { freed = Object.keys(a.attributes).length })
    disposeOwn(a)
    // Only what belongs to it alone is freed.
    expect(freed).toBe(1)
    expect(b.getAttribute('position').count).toBeGreaterThan(1000)
  })
})
