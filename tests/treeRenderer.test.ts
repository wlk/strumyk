import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings, type Season } from '../src/config/settings'
import { LAYERS } from '../src/render/layers'
import { TreeRenderer } from '../src/render/treeRenderer'
import type { TreePlacement } from '../src/world/layout'
import { speciesIndex } from '../src/world/treeSkeleton'
import { TreeIndex } from '../src/world/woods'

const NEAR = 20
/** Metres from the eye, which looks along −z: one tree close by, one further away, two in the distance and one far beyond everything. */
const OAKS = [6, 30, 70, 90, 400]
const JUNIPERS = [8, 34]

const plant = (name: string, places: readonly number[], first: number): readonly TreePlacement[] =>
  places.map((away, n) => ({ id: first + n, species: speciesIndex(name), shape: 0, x: 0, y: 0, z: -away, yaw: 0, scale: 1, leanX: 0, leanZ: 0 }))
const trees = [...plant('oak', OAKS, 0), ...plant('juniper', JUNIPERS, OAKS.length)]
const inSeason = (season: Season) => targetEnvironment(updateSettings(DEFAULT_SETTINGS, { season, weather: 'overcast' }))

let forest: TreeRenderer
const showIn = (season: Season): void => forest.update(() => ({ swayX: 0, swayZ: 0, jitter: 0 }), () => ({ snow: 0, wet: 1 }), inSeason(season))

/** What somebody draws who sees this layer, without the objects that are hidden from them. */
const drawn = (layer: number, hidden: readonly THREE.Object3D[] = []): readonly THREE.InstancedMesh[] => {
  const seen = new THREE.Layers()
  seen.enable(layer)
  const visit = (object: THREE.Object3D): readonly THREE.InstancedMesh[] => {
    if (!object.visible || hidden.includes(object)) return []
    const own = object instanceof THREE.InstancedMesh && object.count > 0 && object.layers.test(seen) ? [object] : []
    return [...own, ...object.children.flatMap(visit)]
  }
  return visit(forest.group)
}
const triangles = (meshes: readonly THREE.InstancedMesh[]): number =>
  meshes.reduce((sum, { geometry, count }) => sum + count * Math.min(geometry.index!.count, geometry.drawRange.count) / 3, 0)
/** How far away the trees stand that these meshes draw. */
const distances = (meshes: readonly THREE.InstancedMesh[]): readonly number[] => {
  const at = new THREE.Matrix4()
  return meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, n) => { mesh.getMatrixAt(n, at); return -at.elements[14]! }))
}
const once = (values: readonly number[]): readonly number[] => [...new Set(values.map(Math.round))].toSorted((a, b) => a - b)

describe('trees in the picture and in the water', () => {
  beforeAll(() => {
    forest = new TreeRenderer(trees, new TreeIndex(trees), new THREE.Texture(), NEAR)
    forest.assign(new THREE.Vector3(0, 1.7, 0), 0, false)
    showIn('summer')
  })

  it('draws every tree that can be seen, and nothing beyond', () => {
    expect(once(distances(drawn(LAYERS.fine)))).toEqual([6, 8, 30, 34, 70, 90])
  })

  it('mirrors the same trees, but bushes only close by', () => {
    expect(once(distances(drawn(LAYERS.simple, [forest.unmirrored])))).toEqual([6, 8, 30, 70, 90])
  })

  it('mirrors every tree once, with one mesh for its wood and one for its leaves', () => {
    const inMirror = drawn(LAYERS.simple, [forest.unmirrored]).filter(({ layers }) => layers.isEnabled(LAYERS.simple))
    expect(inMirror).toHaveLength(4)
    expect(distances(inMirror).map(Math.round).filter((away) => away === 6)).toHaveLength(2)
  })

  it('mirrors them with a small part of the triangles', () => {
    expect(triangles(drawn(LAYERS.simple, [forest.unmirrored]))).toBeLessThan(triangles(drawn(LAYERS.fine)) * 0.25)
  })

  it('sends numbers to the graphics card only for trees that move', () => {
    const [still, shaken] = [{ swayX: 0, swayZ: 0, jitter: 0 }, { swayX: 0.2, swayZ: 0, jitter: 0.5 }]
    const move = (id: number | null, snow = 0): void => forest.update((tree) => (tree === id ? shaken : still), () => ({ snow, wet: 1 }), inSeason('summer'))
    /** How often the numbers of each mesh were sent so far. */
    const sent = (): readonly number[] => all.map(({ geometry }) => (geometry.getAttribute('aShake') as THREE.InstancedBufferAttribute).version)
    const all = [...drawn(LAYERS.fine), ...drawn(LAYERS.simple)]
    const changed = (then: () => void): number => { const before = sent(); then(); return sent().filter((times, n) => times !== before[n]).length }
    move(null)
    expect(changed(() => move(null))).toBe(0)
    // The tree close by, in the picture and in the water: wood and leaves, and twigs that are drawn on their own.
    const moving = changed(() => move(0))
    expect(moving).toBeGreaterThan(2)
    expect(moving).toBeLessThan(all.length / 2)
    expect(changed(() => move(0))).toBe(0)
    expect(changed(() => move(null))).toBe(moving)
    expect(changed(() => move(null, 0.5))).toBe(all.length)
    // After a step to the side other trees have these places.
    expect(changed(() => { forest.assign(new THREE.Vector3(0, 1.7, -2), 0, false); move(null, 0.5) })).toBe(all.length)
    forest.assign(new THREE.Vector3(0, 1.7, 0), 0, false)
  })

  it('mirrors no leaves in winter, except on evergreens', () => {
    const count = (season: Season): number => { showIn(season); return drawn(LAYERS.simple, [forest.unmirrored]).length }
    expect([count('summer'), count('winter')]).toEqual([4, 3])
    showIn('summer')
  })
})

describe('trees that throw a shadow', () => {
  const [UPSTREAM, TOWARD_THE_SUN] = [Math.PI / 2, 0]
  /** Behind the right shoulder of somebody who looks upstream, further ahead, and toward the sun. The shadow of the first one falls in front of them. */
  const PLACES = { behind: [10, -28], ahead: [-60, 0], sunward: [8, -62] } as const
  const oaks = Object.values(PLACES).map(([x, z], id) => ({ id, species: speciesIndex('oak'), shape: 0, x, y: 0, z, yaw: 0, scale: 1, leanX: 0, leanZ: 0 }))
  const shadows = (yaw: number, sunny: boolean): Readonly<Record<'fine' | 'simple', readonly number[]>> => {
    const at = new THREE.Matrix4()
    const grove = new TreeRenderer(oaks, new TreeIndex(oaks), new THREE.Texture(), NEAR)
    grove.assign(new THREE.Vector3(0, 6, 0), yaw, sunny)
    const casting = (layer: number): readonly number[] => {
      const found = new Set<number>()
      grove.group.traverse((mesh) => {
        if (!(mesh instanceof THREE.InstancedMesh) || !mesh.castShadow || !mesh.layers.isEnabled(layer)) return
        for (let n = 0; n < mesh.count; n++) { mesh.getMatrixAt(n, at); found.add(oaks.findIndex(({ x }) => x === at.elements[12])) }
      })
      return [...found].toSorted()
    }
    return { fine: casting(LAYERS.fine), simple: casting(LAYERS.simple) }
  }

  it('are there although they stand behind the eyes, as soon as the sun shines', () => {
    expect(shadows(UPSTREAM, false)).toEqual({ fine: [], simple: [1] })
    expect(shadows(UPSTREAM, true)).toEqual({ fine: [0], simple: [0, 1] })
  })

  it('are as fine as the shadow is near', () => {
    expect(shadows(TOWARD_THE_SUN, false).fine).not.toContain(2)
    expect(shadows(TOWARD_THE_SUN, true).fine).toContain(2)
  })
})
