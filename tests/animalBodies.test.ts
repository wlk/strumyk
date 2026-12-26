import type * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { LOOKS, type Look } from '../src/config/fauna'
import { createRandom } from '../src/core/random'
import { MODELS } from '../src/render/animals/models'
import { disposeOwn, ownGeometry } from '../src/render/animals/ownGeometry'
import { ball, buildBody, type Tube } from '../src/render/animals/shells'
import { individual } from '../src/sim/fauna/individual'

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
    for (const weights of rows(valuesOf(geometry, 'skinWeight'), 4)) expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2)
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
