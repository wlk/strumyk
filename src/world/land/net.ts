import type { Area } from '../spots/way'

export type Height = (x: number, z: number) => number

/**
 * The land is a net of triangles over squares of this side, metres. Picture, colliders and feet all use the same triangles, so
 * nothing stands above the ground or sinks into it. Fine enough to walk on, and few enough to have it everywhere.
 */
export const MESH = 0.5
/** Heights are kept in squares of so many meshes. */
const SQUARE = 16
const NODES = SQUARE + 1
/** Both numbers of a square in one: more of them than the world has. */
const keyOf = (i: number, k: number): number => (i + 4096) * 8192 + k + 4096
const squareOf = (node: number): number => Math.floor(node / SQUARE)
/** So many single knots are kept as well, a power of two: whoever looks at the ground around a trunk asks for the same few again and again. */
const RECENT = 2048
const slotOf = (i: number, k: number): number => (i * 47 + k) & (RECENT - 1)

/** Heights of the land at the knots of the net, worked out where they are needed and kept from then on. */
export class Net {
  private readonly squares = new Map<number, Float32Array>()
  private readonly recent = { keys: new Float64Array(RECENT).fill(-1), heights: new Float32Array(RECENT) }

  constructor(private readonly exact: Height) {}

  /** The height at a knot, counted in meshes from the middle of the world. As exact as those that are kept, so that nothing moves once they are. */
  knot(i: number, k: number): number {
    const [a, b] = [squareOf(i), squareOf(k)]
    const square = this.squares.get(keyOf(a, b))
    return square ? square[(i - a * SQUARE) * NODES + k - b * SQUARE]! : this.single(i, k)
  }

  private single(i: number, k: number): number {
    const [key, slot, { keys, heights }] = [keyOf(i, k), slotOf(i, k), this.recent]
    if (keys[slot] !== key) {
      heights[slot] = this.exact(i * MESH, k * MESH)
      keys[slot] = key
    }
    return heights[slot]!
  }

  /** The height on the triangle below or above a place. */
  heightAt(x: number, z: number): number {
    const [fi, fk] = [x / MESH, z / MESH]
    const [i, k] = [Math.floor(fi), Math.floor(fk)]
    const [u, v] = [fi - i, fk - k]
    if (u === 0 && v === 0) return this.knot(i, k)
    const [far, near] = [this.knot(i + 1, k), this.knot(i, k + 1)]
    // Every mesh is cut from (1, 0) to (0, 1), as the physics engine does it.
    if (u + v <= 1) {
      const own = this.knot(i, k)
      return own + (far - own) * u + (near - own) * v
    }
    const across = this.knot(i + 1, k + 1)
    return across + (near - across) * (1 - u) + (far - across) * (1 - v)
  }

  /** Work out all heights in a part of the land. Looking them up one by one takes four times as long. One portion of work between two pauses. */
  *prepare({ minX, maxX, minZ, maxZ }: Area): Generator<void> {
    for (let a = squareOf(minX / MESH); a <= squareOf(maxX / MESH - 1e-6); a++) for (let b = squareOf(minZ / MESH); b <= squareOf(maxZ / MESH - 1e-6); b++) {
      if (this.squares.has(keyOf(a, b))) continue
      const heights = new Float32Array(NODES * NODES)
      for (let i = 0; i < NODES; i++) for (let k = 0; k < NODES; k++) heights[i * NODES + k] = this.exact((a * SQUARE + i) * MESH, (b * SQUARE + k) * MESH)
      this.squares.set(keyOf(a, b), heights)
      yield
    }
  }
}
