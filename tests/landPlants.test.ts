import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings, type Season } from '../src/config/settings'
import { kindsOfPlants } from '../src/render/groundCover'
import { LandPlants } from '../src/render/landPlants'
import { fromSandPit, SAND_PIT } from '../src/world/land/forms'
import { MOUNTAIN_PATH } from '../src/world/land/trail'
import { wornAt } from '../src/world/spots/path'
import { streamDistance } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'

const inSeason = (season: Season) => targetEnvironment(updateSettings(DEFAULT_SETTINGS, { season, weather: season === 'winter' ? 'snow' : 'clear' }))
const kinds = kindsOfPlants(1)
const reachOf = new Map(kinds.map(({ key, reach }) => [key, reach]))

interface Seen { readonly key: string; readonly x: number; readonly y: number; readonly z: number }
/** What is drawn around somebody who stands at x, z: every plant, and what it costs. */
const around = (x: number, z: number, season: Season): { readonly plants: readonly Seen[]; readonly calls: number; readonly triangles: number } => {
  const land = new LandPlants(kinds)
  for (const row of land.rows) {
    row.follow(x, z)
    row.work(() => false)
  }
  land.update(inSeason(season))
  const meshes = land.group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh && child.visible)
  const matrix = new THREE.Matrix4()
  return {
    plants: meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, n): Seen => {
      mesh.getMatrixAt(n, matrix)
      const { x: px, y, z: pz } = new THREE.Vector3().setFromMatrixPosition(matrix)
      return { key: mesh.name, x: px, y, z: pz }
    })),
    calls: meshes.length,
    triangles: meshes.reduce((sum, { geometry, count }) => sum + (count * (geometry.index?.count ?? geometry.getAttribute('position').count)) / 3, 0),
  }
}
/** Half way up the mountain, on its path. */
const SLOPE = MOUNTAIN_PATH[Math.floor(MOUNTAIN_PATH.length / 2)]!

describe('small plants on the land beside the valley', () => {
  it('begin where those along the stream end, stand on the ground, and leave the paths and the sand free', () => {
    for (const [x, z] of [[SLOPE.x, SLOPE.z], [226, 26], [SAND_PIT.x, SAND_PIT.z], [-100, -24]] as const) {
      const { plants } = around(x, z, 'spring')
      expect(plants.length, `around ${x}, ${z}`).toBeGreaterThan(100)
      for (const plant of plants) {
        expect(Math.abs(streamDistance(plant.x, plant.z)), plant.key).toBeGreaterThan(reachOf.get(plant.key)!)
        expect(Math.abs(plant.y - terrainHeight(plant.x, plant.z)), plant.key).toBeLessThan(0.02)
        expect(wornAt(plant.x, plant.z)).toBeLessThan(0.55)
        expect(fromSandPit(plant.x, plant.z)).toBeGreaterThan(0.99)
      }
    }
  })

  it('make the way up the mountain green in spring and summer, and some of them stay for the winter', () => {
    const near = (season: Season): readonly Seen[] => around(SLOPE.x, SLOPE.z, season).plants.filter(({ x, z }) => Math.hypot(x - SLOPE.x, z - SLOPE.z) < 25)
    const [spring, summer, winter] = [near('spring'), near('summer'), near('winter')]
    expect(new Set(spring.map(({ key }) => key)).size).toBeGreaterThan(4)
    expect(spring.length).toBeGreaterThan(400)
    expect(summer.length).toBeGreaterThan(200)
    expect(winter.length).toBeGreaterThan(5)
    expect(winter.length).toBeLessThan(summer.length * 0.5)
  })

  it('cost little: few draw calls and triangles, wherever somebody stands', () => {
    for (const [x, z] of [[SLOPE.x, SLOPE.z], [9, 0], [226, 26], [300, -20], [546, 24]] as const) {
      const { calls, triangles } = around(x, z, 'spring')
      expect(calls, `draw calls at ${x}, ${z}`).toBeLessThan(65)
      expect(triangles, `triangles at ${x}, ${z}`).toBeLessThan(1_200_000)
    }
  })
})
