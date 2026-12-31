import type * as THREE from 'three'
import { add, cross, dot, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import type { FallenWood } from '../world/layout'
import { wallPoint, wallRings, type RootWall } from '../world/rootWall'
import { atRest, geometryOf } from './geometry'
import { GROUND_TILES } from './groundTiles'
import { DAMP, layerOf } from './woodTubes'

/** Rings between both faces, and corners in each: a clod as large as a fist still shows on the largest wall. */
const RINGS = 42
const SIDES = 90
const NOTHING: Vec3 = vec3(0, 0, 0)

/** A side that the picture of the earth is laid on from, and which way its width and its height run there. The photo stands upright. */
interface Side { readonly toward: Vec3; readonly across: Vec3; readonly down: Vec3 }
/**
 * Along the trunk, along the wall, and from above. Each triangle takes the side that it looks at most, so the picture is drawn out by three
 * quarters at worst. Like a ribbon around the edge, it became streaks wherever the wall is lumpy, and rays around its middle.
 */
const sidesOf = ({ axis, side, up }: RootWall): readonly Side[] =>
  [{ toward: axis, across: side, down: scale(up, -1) }, { toward: side, across: axis, down: scale(up, -1) }, { toward: up, across: side, down: axis }]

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
  const { middle, radius } = wall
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
  const laid = sidesOf(wall).map((side) => ({ side, patch: newPatch() }))
  for (const triangle of triangles) {
    const look = lookOf(triangle)
    const toward = laid.map(({ side }) => Math.abs(dot(look, side.toward)))
    const { patch } = laid[toward.indexOf(Math.max(...toward))]!
    for (const corner of triangle) {
      sums.set(twin(corner), add(sums.get(twin(corner)) ?? NOTHING, look))
      addCorner(patch, corner)
    }
  }
  const { metres } = GROUND_TILES[piece.skin === 'clay' ? 'CLAY' : 'SOIL']
  const texture = laid.flatMap(({ side, patch }) => patch.corners.flatMap((corner) => {
    const from = sub(points[corner]!, middle)
    return [dot(from, side.across) / metres, dot(from, side.down) / metres]
  }))
  const corners = laid.flatMap(({ patch }) => patch.corners)
  const before = laid.map((_, n) => laid.slice(0, n).reduce((sum, { patch }) => sum + patch.corners.length, 0))
  const numbersOf = ({ x, y, z }: Vec3): readonly number[] => [x, y, z]
  return geometryOf({
    position: [corners.flatMap((corner) => numbersOf(points[corner]!)), 3],
    normal: [corners.flatMap((corner) => numbersOf(normalize(sums.get(twin(corner))!))), 3],
    uv: [texture, 2],
    aTwig: [corners.flatMap(() => [radius, 0, wall.seed, 0]), 4],
    aLook: [corners.flatMap(() => [layerOf(piece, radius), DAMP.earth, 0, piece.moss]), 4],
    aShake: [atRest(corners.length), 4],
  }, laid.flatMap(({ patch }, n) => patch.index.map((corner) => corner + before[n]!)))
}
