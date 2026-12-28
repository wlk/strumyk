import * as THREE from 'three'
import { add, cross, dot, normalize, sub, vec3, type Vec3 } from '../core/math'
import type { FallenWood } from '../world/layout'
import { wallPoint, wallRings, type RootWall } from '../world/rootWall'
import { TILE } from './tubes'
import { DAMP, layerOf } from './woodTubes'

/** Rings between both faces, and corners in each: a clod as large as a fist still shows on the largest wall. */
const RINGS = 42
const SIDES = 90
/**
 * The texture is laid flat on both faces, and around the edge like a ribbon: from one side only, it would be drawn out to long
 * streaks on the other. Where the wall looks less than this toward its axis, it counts as edge.
 */
const FACE = 0.6
const NOTHING: Vec3 = vec3(0, 0, 0)

/** The corners of one patch of texture, which shares none with the other. */
interface Patch { readonly corners: number[]; readonly numbers: Map<number, number>; readonly index: number[] }
const newPatch = (): Patch => ({ corners: [], numbers: new Map(), index: [] })
const addCorner = ({ corners, numbers, index }: Patch, corner: number): void => {
  if (!numbers.has(corner)) {
    numbers.set(corner, corners.length)
    corners.push(corner)
  }
  index.push(numbers.get(corner)!)
}

/** The wall of earth at the foot of a torn-out tree, with the attributes of `buildTubes`: it is drawn together with the wood around it. */
export const earthWallGeometry = (wall: RootWall, piece: FallenWood): THREE.BufferGeometry => {
  const { middle, axis, side, up, radius } = wall
  // The ribbon begins and ends below the ground, at the lowest place.
  const across = SIDES + 1
  const angleOf = (corner: number): number => ((corner % across) / SIDES) * Math.PI * 2 - Math.PI / 2
  const points = wallRings(RINGS).flatMap(({ out, face }) => Array.from({ length: across }, (_, s) => wallPoint(wall, angleOf(s % SIDES), out, face)))
  const triangles: (readonly [number, number, number])[] = []
  for (let ring = 1; ring < RINGS; ring++) for (let s = 0; s < SIDES; s++) {
    const [a, b] = [(ring - 1) * across + s, (ring - 1) * across + s + 1]
    triangles.push([a, a + across, b], [b, a + across, b + across])
  }
  // The first and the last corner of a ring are the same place, and light must not break there.
  const twin = (corner: number): number => (corner % across === SIDES ? corner - SIDES : corner)
  const sums = new Map<number, Vec3>()
  const lookOf = ([a, b, c]: readonly [number, number, number]): Vec3 => cross(sub(points[b]!, points[a]!), sub(points[c]!, points[a]!))
  const [flat, ribbon] = [newPatch(), newPatch()]
  for (const triangle of triangles) {
    const look = lookOf(triangle)
    const patch = Math.abs(dot(normalize(look), axis)) > FACE ? flat : ribbon
    for (const corner of triangle) {
      sums.set(twin(corner), add(sums.get(twin(corner)) ?? NOTHING, look))
      addCorner(patch, corner)
    }
  }
  const corners = [...flat.corners, ...ribbon.corners]
  const texture = (corner: number, n: number): readonly number[] => {
    const from = sub(points[corner]!, middle)
    return n < flat.corners.length ? [dot(from, side) / TILE, dot(from, up) / TILE] : [(angleOf(corner) * radius) / TILE, dot(from, axis) / TILE]
  }
  const geometry = new THREE.BufferGeometry()
  const give = (name: string, size: number, valuesOf: (corner: number, n: number) => readonly number[]): void => {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(corners.flatMap(valuesOf), size))
  }
  give('position', 3, (corner) => [points[corner]!.x, points[corner]!.y, points[corner]!.z])
  give('normal', 3, (corner) => {
    const { x, y, z } = normalize(sums.get(twin(corner))!)
    return [x, y, z]
  })
  give('uv', 2, texture)
  give('aTwig', 4, () => [radius, 0, wall.seed, 0])
  give('aLook', 4, () => [layerOf(piece, radius), DAMP.earth, 0, piece.moss])
  // Snow lies on it as on the ground, see `buildTubes`.
  give('aShake', 4, () => [0, 0, 0, -1])
  geometry.setIndex([...flat.index, ...ribbon.index.map((n) => n + flat.corners.length)])
  return geometry
}
