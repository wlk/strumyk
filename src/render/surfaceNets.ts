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

/**
 * Turns a shape into a closed net of triangles with smooth normals: one corner in every cell that the surface
 * passes through. The box has to contain the whole shape. Numbers and arrays only: this runs for 100 000s of points.
 */
export const surfaceNet = (shape: Shape, { min, max }: Box, cell: number): Surface => {
  const [nx, ny, nz] = [0, 1, 2].map((axis) => Math.ceil((max[axis]! - min[axis]!) / cell) + 1) as [number, number, number]
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k)
  const values = new Float32Array(nx * ny * nz)
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    values[at(i, j, k)] = shape(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)
  }
  const position: number[] = []
  const cornerOf = new Int32Array(values.length).fill(-1)
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let [x, y, z, crossings] = [0, 0, 0, 0]
    for (const [a, b] of EDGES) {
      const [p, q] = [CORNERS[a]!, CORNERS[b]!]
      const [u, v] = [values[at(i + p[0], j + p[1], k + p[2])]!, values[at(i + q[0], j + q[1], k + q[2])]!]
      if (u < 0 === v < 0) continue
      const t = u / (u - v)
      x += p[0] + (q[0] - p[0]) * t
      y += p[1] + (q[1] - p[1]) * t
      z += p[2] + (q[2] - p[2]) * t
      crossings++
    }
    if (crossings === 0) continue
    cornerOf[at(i, j, k)] = position.length / 3
    position.push(min[0] + (i + x / crossings) * cell, min[1] + (j + y / crossings) * cell, min[2] + (k + z / crossings) * cell)
  }
  return { position: Float32Array.from(position), normal: normalsOf(shape, position, cell), index: facesOf(values, cornerOf, [nx, ny, nz]) }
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

/** Every grid edge that passes through the surface is surrounded by four cells: they form two triangles. */
const facesOf = (values: Float32Array, cornerOf: Int32Array, [nx, ny, nz]: readonly [number, number, number]): Uint32Array => {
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
  return Uint32Array.from(index)
}
