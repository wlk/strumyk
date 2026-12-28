import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { clothingFor } from '../src/player/clothing'
import { Figure, type Posture } from '../src/player/figure'
import { BONES, EYE } from '../src/player/skeleton'
import { CLOTH } from '../src/render/bodyShape'
import type { Skins } from '../src/render/head/skinGeometry'
import { PlayerBody } from '../src/render/playerBody'
import { HANDS_FREE } from './handScene'
import { testSkins } from './heads'

let skins: Skins
beforeAll(async () => { skins = await testSkins() })

const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, EYE.y, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true,
  stride: { count: 0, progress: 0, length: 0.75 }, footing: () => 0, ...HANDS_FREE,
}
/** Heights from just above the hem of the jacket up to the hips, metres. */
const HEIGHTS = [0.86, 0.88, 0.9, 0.92, 0.94, 0.96, 0.98] as const
const DIRECTIONS = 48
/** Arms hang beside the jacket and would hide what is behind them. */
const ARMS = new Set(BONES.flatMap((bone, n) => (/arm|hand|finger/i.test(bone) ? [n] : [])))

/** What is worn over the trousers, and when. */
const TOPS = { shirt: { season: 'summer', weather: 'clear' }, raincoat: { season: 'summer', weather: 'rain' }, jacket: { season: 'lateAutumn', weather: 'fog' }, down: { season: 'winter', weather: 'clear' } } as const
type Top = keyof typeof TOPS
const wearing = (top: Top): PlayerBody => {
  const clothing = clothingFor(targetEnvironment({ ...DEFAULT_SETTINGS, ...TOPS[top], intensity: 1 }), 0)
  expect(clothing.top).toBe(top)
  return new PlayerBody(skins, clothing)
}

/** Cloth of the top or of the trousers around the hips, as the graphics card would place it. */
const hipsOf = (body: PlayerBody, wanted: (cloth: number) => boolean): THREE.Mesh => {
  const worn = body.group.children.find((mesh) => mesh instanceof THREE.SkinnedMesh && wanted(mesh.geometry.getAttribute('aCloth')?.getX(0) ?? -1)) as THREE.SkinnedMesh
  const [cloth, bones, count] = [worn.geometry.getAttribute('aCloth'), worn.geometry.getAttribute('skinIndex'), worn.geometry.getAttribute('position').count]
  const corners = Array.from({ length: count }, (_, i) => worn.getVertexPosition(i, new THREE.Vector3()))
  const near = (i: number): boolean => wanted(cloth.getX(i)) && !ARMS.has(bones.getX(i)) && Math.abs(corners[i]!.y - 0.92) < 0.15
  const index = worn.geometry.index!.array
  const triangles = Array.from({ length: index.length / 3 }, (_, t) => [index[t * 3]!, index[t * 3 + 1]!, index[t * 3 + 2]!]).filter((all) => all.every(near))
  const geometry = new THREE.BufferGeometry().setFromPoints(corners).setIndex(triangles.flat())
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
}

/** Share of the looks from all around, above the hem of the jacket, that meet the trousers first. */
const trousersSeen = (body: PlayerBody): number => {
  const isTop = new Set<number>([CLOTH.jacket, CLOTH.shirt, CLOTH.down])
  const [top, trousers] = [hipsOf(body, (cloth) => isTop.has(cloth)), hipsOf(body, (cloth) => cloth === CLOTH.trousers)]
  const { x, z } = body.placeOf('pelvis')
  const looks = HEIGHTS.flatMap((y) => Array.from({ length: DIRECTIONS }, (_, n) => {
    const way = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), (n / DIRECTIONS) * 2 * Math.PI)
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z).sub(way), way)
    const [above, below] = [top, trousers].map((mesh) => ray.intersectObject(mesh)[0]?.distance ?? Infinity) as [number, number]
    return below < above
  }))
  return looks.filter((isBelow) => isBelow).length / looks.length
}

describe('the clothes of a walker', () => {
  it.each(Object.keys(TOPS) as readonly Top[])('fit over each other: no trousers come through the %s of somebody who stands', (kind) => {
    const [body, figure] = [wearing(kind), new Figure(1, 'hanging')]
    const pose = Array.from({ length: 60 }, () => figure.update(standing, STEP)).at(-1)!
    body.update(pose, false)
    expect(trousersSeen(body)).toBe(0)
    body.dispose()
  })

  it.each(Object.keys(TOPS) as readonly Top[])('stay so, but for a corner here and there, while their owner walks: %s', (kind) => {
    const [body, figure] = [wearing(kind), new Figure(1, 'hanging')]
    const [speed, length] = [1.4, 0.75]
    const seen = Array.from({ length: 128 }, (_, n) => {
      const way = (n + 1) * speed * STEP
      const pose = figure.update({
        ...standing, feet: vec3(0, 0, -way), level: vec3(0, EYE.y, -way), motion: vec3(0, 0, -speed),
        stride: { count: Math.floor(way / length), progress: (way / length) % 1, length },
      }, STEP)
      // Two steps in eight pictures, once the walker is under way.
      if (n < 64 || n % 8 !== 0) return 0
      body.update(pose, false)
      return trousersSeen(body)
    })
    expect(seen.reduce((sum, share) => sum + share, 0) / 8).toBeLessThan(0.01)
    body.dispose()
  })
})
