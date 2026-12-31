import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Season } from '../src/config/settings'
import { between, createRandom } from '../src/core/random'
import { SEEN_BY } from '../src/render/layers'
import { TreeRenderer } from '../src/render/treeRenderer'
import type { TreePlacement } from '../src/world/layout'
import { speciesIndex } from '../src/world/treeSkeleton'
import { TreeIndex } from '../src/world/woods'
import { drawnFor, eyesAt, layersOf, type Viewer } from './viewers'
import { environmentWith } from './weather'

const NEAR = 20
/** Metres from the eye, which looks along −z: one tree close by, one further away, two in the distance and one far beyond everything. */
const OAKS = [6, 30, 70, 90, 400]
const JUNIPERS = [8, 34]

const plant = (name: string, places: readonly number[], first: number): readonly TreePlacement[] =>
  places.map((away, n) => ({ id: first + n, species: speciesIndex(name), shape: 0, x: 0, y: 0, z: -away, yaw: 0, scale: 1, leanX: 0, leanZ: 0 }))
const trees = [...plant('oak', OAKS, 0), ...plant('juniper', JUNIPERS, OAKS.length)]
const inSeason = (season: Season) => environmentWith({ season, weather: 'overcast' })

let forest: TreeRenderer
const showIn = (season: Season): void => forest.update(() => ({ swayX: 0, swayZ: 0, jitter: 0 }), () => ({ snow: 0, wet: 1 }), inSeason(season))

const drawnOf = (grove: TreeRenderer, viewer: Viewer): readonly THREE.InstancedMesh[] => drawnFor(viewer, grove.group, viewer === 'water' ? [grove.unmirrored] : [])
const drawn = (viewer: Viewer): readonly THREE.InstancedMesh[] => drawnOf(forest, viewer)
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
    forest.assign(eyesAt(), 0)
    showIn('summer')
  })

  it('draws every tree that can be seen, and nothing beyond', () => {
    expect(once(distances(drawn('eyes')))).toEqual([6, 8, 30, 34, 70, 90])
  })

  it('mirrors the same trees, but bushes only close by', () => {
    expect(once(distances(drawn('water')))).toEqual([6, 8, 30, 70, 90])
  })

  it('mirrors every tree once, with one mesh for its wood and one for its leaves', () => {
    const mirrored = distances(drawn('water')).map(Math.round)
    for (const away of [6, 8, 30, 70, 90]) expect(mirrored.filter((other) => other === away), `${away} m away`).toHaveLength(2)
  })

  it('draws trees in the distance once for the eyes and for the water', () => {
    const afar = (viewer: Viewer) => drawn(viewer).filter((mesh) => distances([mesh]).some((away) => away > 60))
    expect(afar('water')).toEqual(afar('eyes'))
  })

  it('mirrors them with a small part of the triangles', () => {
    expect(triangles(drawn('water'))).toBeLessThan(triangles(drawn('eyes')) * 0.25)
  })

  it('sends numbers to the graphics card only for trees that move', () => {
    const [still, shaken] = [{ swayX: 0, swayZ: 0, jitter: 0 }, { swayX: 0.2, swayZ: 0, jitter: 0.5 }]
    const move = (id: number | null, snow = 0): void => forest.update((tree) => (tree === id ? shaken : still), () => ({ snow, wet: 1 }), inSeason('summer'))
    /** How often the numbers of each mesh were sent so far. */
    const sent = (): readonly number[] => all.map(({ geometry }) => (geometry.getAttribute('aShake') as THREE.InstancedBufferAttribute).version)
    const all = [...new Set([...drawn('eyes'), ...drawn('water')])]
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
    expect(changed(() => { forest.assign(eyesAt({ at: [0, 1.7, -2] }), 0); move(null, 0.5) })).toBe(all.length)
    forest.assign(eyesAt(), 0)
  })

  it('mirrors no leaves in winter, except on evergreens', () => {
    const count = (season: Season): number => { showIn(season); return drawn('water').length }
    // Oaks close by and in the distance: wood and leaves. The juniper keeps its needles.
    expect([count('summer'), count('winter')]).toEqual([6, 4])
    showIn('summer')
  })
})

describe('trees that throw a shadow', () => {
  const [UPSTREAM, TOWARD_THE_SUN] = [Math.PI / 2, 0]
  /** Behind the right shoulder of somebody who looks upstream, further ahead, and toward the sun. The shadow of the first one falls in front of them. */
  const PLACES = { behind: [10, -28], ahead: [-60, 0], sunward: [8, -62] } as const
  const oaks = Object.values(PLACES).map(([x, z], id) => ({ id, species: speciesIndex('oak'), shape: 0, x, y: 0, z, yaw: 0, scale: 1, leanX: 0, leanZ: 0 }))
  const shadows = (yaw: number, sunny: boolean): Readonly<Record<'near' | 'far', readonly number[]>> => {
    const at = new THREE.Matrix4()
    const grove = new TreeRenderer(oaks, new TreeIndex(oaks), new THREE.Texture(), NEAR)
    grove.assign(eyesAt({ at: [0, 6, 0], yaw }), Number(sunny))
    const casting = (viewer: Viewer): readonly number[] => {
      const meshes = drawnOf(grove, viewer).filter(({ castShadow }) => castShadow)
      const found = meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, n) => { mesh.getMatrixAt(n, at); return oaks.findIndex(({ x }) => x === at.elements[12]) }))
      return [...new Set(found)].toSorted()
    }
    return { near: casting('shadowsNear'), far: casting('shadowsFar') }
  }

  it('are there although they stand behind the eyes, as soon as the sun shines', () => {
    expect(shadows(UPSTREAM, false)).toEqual({ near: [], far: [1] })
    expect(shadows(UPSTREAM, true)).toEqual({ near: [0], far: [0, 1] })
  })

  it('are as fine as the shadow is near', () => {
    expect(shadows(TOWARD_THE_SUN, false).near).not.toContain(2)
    expect(shadows(TOWARD_THE_SUN, true).near).toContain(2)
  })
})

describe('trees outside of the picture', () => {
  /** So many metres to the right of the eyes, and behind them. */
  const oakAt = (x: number, z: number, more: Partial<TreePlacement> = {}): TreePlacement => ({ id: 0, species: speciesIndex('oak'), shape: 0, x, y: 0, z, yaw: 0, scale: 1, leanX: 0, leanZ: 0, ...more })
  const groveOf = (trees: readonly TreePlacement[]): TreeRenderer => new TreeRenderer(trees, new TreeIndex(trees), new THREE.Texture(), NEAR)
  /** For whom the tree is drawn. */
  const viewersOf = (tree: TreePlacement, eyes: THREE.PerspectiveCamera, sunny = 0): readonly Viewer[] => {
    const grove = groveOf([tree])
    grove.assign(eyes, sunny)
    return (Object.keys(SEEN_BY) as Viewer[]).filter((viewer) => drawnOf(grove, viewer).length > 0)
  }

  it('are left out, but the water still mirrors them and they still throw a shadow', () => {
    expect(viewersOf(oakAt(0, 14), eyesAt())).toEqual(['shadowsNear', 'shadowsFar', 'water'])
    expect(viewersOf(oakAt(0, -14), eyesAt())).toEqual(['eyes', 'shadowsNear', 'shadowsFar', 'water'])
  })

  it('are drawn as soon as somebody looks up at them, and left out when they look at the ground', () => {
    expect(viewersOf(oakAt(0, 5), eyesAt())).not.toContain('eyes')
    expect(viewersOf(oakAt(0, 5), eyesAt({ pitch: 1.2 }))).toContain('eyes')
    expect(viewersOf(oakAt(0, -20), eyesAt({ pitch: -1.1 }))).not.toContain('eyes')
  })

  it('in the distance are still there for the water and for shadows far away', () => {
    expect(viewersOf(oakAt(20, -75), eyesAt({ pitch: -1.1 }))).toEqual(['shadowsFar', 'water'])
    expect(viewersOf(oakAt(20, -75), eyesAt())).toEqual(['eyes', 'shadowsFar', 'water'])
  })

  it('cost no call at all, and neither does a kind of tree that is nowhere near', () => {
    const grove = groveOf([oakAt(0, 14), oakAt(0, 300, { id: 1, species: speciesIndex('beech') })])
    grove.assign(eyesAt(), 0)
    const called = (viewer: Viewer): number => {
      let count = 0
      grove.group.traverseVisible((mesh) => { if (mesh instanceof THREE.InstancedMesh && mesh.layers.test(layersOf(viewer))) count++ })
      return count
    }
    expect(called('eyes')).toBe(0)
    expect(called('water')).toBe(2)
  })

  it('are never missing: whatever wood is in the picture is drawn, until the lists are made anew', () => {
    const random = createRandom(31)
    const kinds = ['oak', 'beech', 'hazel', 'bentBeech', 'limeCluster', 'bramble'] as const
    const [corner, at] = [new THREE.Vector3(), new THREE.Matrix4()]
    const isInPicture = (mesh: THREE.InstancedMesh, camera: THREE.PerspectiveCamera): boolean => {
      const { array, count } = mesh.geometry.getAttribute('position')
      mesh.getMatrixAt(0, at)
      for (let n = 0; n < count; n += 7) {
        corner.fromArray(array, n * 3).applyMatrix4(at).project(camera)
        if (Math.abs(corner.x) < 1 && Math.abs(corner.y) < 1 && corner.z < 1) return true
      }
      return false
    }
    let [seen, left] = [0, 0]
    for (let n = 0; n < 240; n++) {
      const kind = kinds[n % kinds.length]!
      const tree = oakAt(between(random, -16, 16), between(random, -16, 16), { species: speciesIndex(kind), scale: between(random, 0.7, 1.4), leanX: between(random, -0.3, 0.3), leanZ: between(random, -0.3, 0.3) })
      const [yaw, pitch] = [between(random, -3, 3), between(random, -1.2, 1.2)]
      const one = groveOf([tree])
      one.assign(eyesAt({ yaw, pitch }), 0)
      const camera = eyesAt({ at: [0.8, 1.7, -0.8], yaw: yaw + 0.09, pitch: pitch - 0.09 })
      one.assign(camera, 0)
      const all = drawnOf(one, 'shadowsNear')
      const is = all.some((mesh) => isInPicture(mesh, camera))
      if (is) expect(drawnOf(one, 'eyes').length, `${kind} at ${tree.x} ${tree.z}, ${yaw} ${pitch}`).toBeGreaterThan(0)
      if (is) seen++
      else if (drawnOf(one, 'eyes').length === 0) left++
    }
    expect(seen).toBeGreaterThan(60)
    expect(left).toBeGreaterThan(60)
  })
})
