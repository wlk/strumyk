import * as THREE from 'three'
import type { Board } from '../world/ruins'
import { layerIndex } from './textures'
import { createWoodDepthMaterial, createWoodMaterial } from './woodMaterial'

/** Metres of wood covered by one texture tile. */
const TILE = 0.85
const MOSS = 0.35
/** Tells the wood material that these boards belong to the place, not to a tree. */
const SNOW_OF_THE_PLACE = -1

/** Sawn boards as one mesh, with the attributes that the wood material asks for. */
export const createBoards = (boards: readonly Board[]): THREE.Mesh => {
  const parts = boards.map(({ center, half, rotation, seed }) => {
    const geometry = new THREE.BoxGeometry(half.x * 2, half.y * 2, half.z * 2)
    const [position, normal, uv] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
    const size = [half.x, half.y, half.z]
    const long = size.indexOf(Math.max(...size))
    for (let i = 0; i < position.count; i++) {
      const p = [position.getX(i), position.getY(i), position.getZ(i)]
      const facing = [normal.getX(i), normal.getY(i), normal.getZ(i)].findIndex((v) => Math.abs(v) > 0.5)
      // The grain runs along the board.
      const across = [0, 1, 2].find((axis) => axis !== long && axis !== facing)!
      uv.setXY(i, p[across]! / TILE + seed * 7, (facing === long ? p[(long + 1) % 3]! : p[long]!) / TILE + seed * 3)
    }
    geometry.applyQuaternion(new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w)).translate(center.x, center.y, center.z)
    return { geometry, seed }
  })
  const merged = new THREE.BufferGeometry()
  const gather = (name: 'position' | 'normal' | 'uv', width: number): void => {
    merged.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap(({ geometry }) => [...geometry.getAttribute(name).array]), width))
  }
  gather('position', 3)
  gather('normal', 3)
  gather('uv', 2)
  const perVertex = (values: (seed: number) => readonly number[]): THREE.Float32BufferAttribute =>
    new THREE.Float32BufferAttribute(parts.flatMap(({ geometry, seed }) => Array.from({ length: geometry.getAttribute('position').count }, () => values(seed)).flat()), 4)
  merged.setAttribute('aTwig', perVertex(() => [0.1, 0, 0, 1]))
  merged.setAttribute('aLook', perVertex((seed) => [layerIndex('deadwood'), 0, 0, MOSS * ((seed * 9.1) % 1)]))
  merged.setAttribute('aShake', perVertex(() => [0, 0, 0, SNOW_OF_THE_PLACE]))
  let start = 0
  merged.setIndex(parts.flatMap(({ geometry }) => {
    const index = [...geometry.getIndex()!.array].map((i) => i + start)
    start += geometry.getAttribute('position').count
    return index
  }))
  for (const { geometry } of parts) geometry.dispose()
  const mesh = new THREE.Mesh(merged, createWoodMaterial())
  mesh.customDepthMaterial = createWoodDepthMaterial()
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
