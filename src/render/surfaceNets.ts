import { clamp01 } from '../core/math'

/** Distance to a surface, negative inside. Only the values close to the surface have to be exact. */
export type Shape = (x: number, y: number, z: number) => number
export interface Box { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] }
export interface Surface {
  /** Three numbers for each corner. */
  readonly position: Float32Array
  readonly normal: Float32Array
  /** Three corners for each triangle, counter-clockwise from outside. */
  readonly index: Uint32Array
}

/** Corners of a cell, and the pairs of them that form its edges. */
const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]] as const
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const

/** Points of the grid are looked at in blocks of so many along each side. */
const BLOCK = 6
/** Shapes may tell a distance that is up to this many times too long. */
const TOO_LONG = 1.6

type Size = readonly [nx: number, ny: number, nz: number]
/** The shape at every point of the grid. Blocks that are far from the surface get one value for all their points: only its sign counts there. */
const valuesOf = (shape: Shape, min: Box['min'], cell: number, [nx, ny, nz]: Size): Float32Array => {
  const values = new Float32Array(nx * ny * nz)
  const half = ((BLOCK - 1) * cell) / 2
  const far = (Math.sqrt(3) * half + cell) * TOO_LONG
  for (let k0 = 0; k0 < nz; k0 += BLOCK) for (let j0 = 0; j0 < ny; j0 += BLOCK) for (let i0 = 0; i0 < nx; i0 += BLOCK) {
    const middle = shape(min[0] + i0 * cell + half, min[1] + j0 * cell + half, min[2] + k0 * cell + half)
    const isFar = Math.abs(middle) > far
    const [i1, j1, k1] = [Math.min(nx, i0 + BLOCK), Math.min(ny, j0 + BLOCK), Math.min(nz, k0 + BLOCK)]
    for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      values[i + nx * (j + ny * k)] = isFar ? middle : shape(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)
    }
  }
  return values
}

/**
 * Turns a shape into a closed net of triangles with smooth normals: one corner in every cell that the surface
 * passes through. The box has to contain the whole shape. Numbers and arrays only: this runs for 100 000s of points.
 * Triangles that lie inside of `cover` are left out: nobody sees them.
 */
export const surfaceNet = (shape: Shape, { min, max }: Box, cell: number, cover?: Shape): Surface => {
  const size = [0, 1, 2].map((axis) => Math.ceil((max[axis]! - min[axis]!) / cell) + 1) as [number, number, number]
  const [nx, ny, nz] = size
  const values = valuesOf(shape, min, cell, size)
  const position: number[] = []
  const cornerOf = new Int32Array(values.length).fill(-1)
  const steps = CORNERS.map(([i, j, k]) => i + nx * (j + ny * k))
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const here = i + nx * (j + ny * k)
    let inside = 0
    for (let n = 0; n < 8; n++) if (values[here + steps[n]!]! < 0) inside++
    // Nearly all cells lie on one side of the surface.
    if (inside === 0 || inside === 8) continue
    let [x, y, z, crossings] = [0, 0, 0, 0]
    for (const [a, b] of EDGES) {
      const [u, v] = [values[here + steps[a]!]!, values[here + steps[b]!]!]
      if (u < 0 === v < 0) continue
      const [p, q, t] = [CORNERS[a]!, CORNERS[b]!, u / (u - v)]
      x += p[0] + (q[0] - p[0]) * t
      y += p[1] + (q[1] - p[1]) * t
      z += p[2] + (q[2] - p[2]) * t
      crossings++
    }
    cornerOf[here] = position.length / 3
    position.push(min[0] + (i + x / crossings) * cell, min[1] + (j + y / crossings) * cell, min[2] + (k + z / crossings) * cell)
  }
  const index = facesOf(values, cornerOf, size)
  const net = cover ? uncovered(position, index, cover) : { position, index }
  return { position: Float32Array.from(net.position), normal: normalsOf(shape, net.position, cell), index: Uint32Array.from(net.index) }
}

interface Net { readonly position: readonly number[]; readonly index: readonly number[] }
/** Without the triangles whose corners all lie inside of something else, and without the corners that nothing needs then. */
const uncovered = (position: readonly number[], index: readonly number[], cover: Shape): Net => {
  const isCovered = Uint8Array.from({ length: position.length / 3 }, (_, n) => (cover(position[n * 3]!, position[n * 3 + 1]!, position[n * 3 + 2]!) < 0 ? 1 : 0))
  const kept = index.filter((_, i) => { const first = i - (i % 3); return !(isCovered[index[first]!] && isCovered[index[first + 1]!] && isCovered[index[first + 2]!]) })
  const numbers = new Int32Array(isCovered.length).fill(-1)
  const places: number[] = []
  for (const corner of kept) {
    if (numbers[corner]! >= 0) continue
    numbers[corner] = places.length / 3
    places.push(position[corner * 3]!, position[corner * 3 + 1]!, position[corner * 3 + 2]!)
  }
  return { position: places, index: kept.map((corner) => numbers[corner]!) }
}

const normalsOf = (shape: Shape, position: readonly number[], cell: number): Float32Array => {
  const normal = new Float32Array(position.length)
  const e = cell * 0.5
  for (let i = 0; i < position.length; i += 3) {
    const [x, y, z] = [position[i]!, position[i + 1]!, position[i + 2]!]
    const [a, b, c] = [shape(x + e, y, z) - shape(x - e, y, z), shape(x, y + e, z) - shape(x, y - e, z), shape(x, y, z + e) - shape(x, y, z - e)]
    const l = Math.hypot(a, b, c) || 1
    normal.set([a / l, b / l, c / l], i)
  }
  return normal
}

/** Distances from the surface at which its surroundings are felt, metres, the closest one counts most. */
const FEELERS = [[0.004, 0.45], [0.01, 0.33], [0.022, 0.22]] as const

/** For every corner how open its surroundings are: 1 on a free surface, close to 0 deep in a gap or a fold. */
export const openness = ({ position: p, normal: n }: Surface, around: Shape): Float32Array =>
  Float32Array.from({ length: p.length / 3 }, (_, corner) => {
    const i = corner * 3
    return FEELERS.reduce((sum, [reach, weight]) => {
      const free = around(p[i]! + n[i]! * reach, p[i + 1]! + n[i + 1]! * reach, p[i + 2]! + n[i + 2]! * reach) / reach
      return sum + weight * clamp01(free)
    }, 0)
  })

/** Every grid edge that passes through the surface is surrounded by four cells: they form two triangles. */
const facesOf = (values: Float32Array, cornerOf: Int32Array, [nx, ny, nz]: Size): readonly number[] => {
  const index: number[] = []
  const steps = [1, nx, nx * ny] as const
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = i + nx * (j + ny * k)
    const inside = values[here]! < 0
    for (let axis = 0; axis < 3; axis++) {
      if (inside === values[here + steps[axis]!]! < 0) continue
      const [u, v] = [steps[(axis + 1) % 3]!, steps[(axis + 2) % 3]!]
      const [a, b, c, d] = [cornerOf[here - u - v]!, cornerOf[here - v]!, cornerOf[here]!, cornerOf[here - u]!]
      index.push(...(inside ? [a, b, c, a, c, d] : [a, c, b, a, d, c]))
    }
  }
  return index
}
