/** The graphics card counts corners with 16 bits, and the last number has another meaning there. */
const MOST_CORNERS = 65_535

/** A mesh whose faces were cut into four, and the way to find the values of its corners. */
export interface Finer {
  readonly corners: number
  /** Four corners for each face, in the same direction as before. The first corners are those of the coarse mesh. */
  readonly quads: Uint16Array
  /** Whatever belongs to a corner, `size` numbers each: places, or how far it is from a lip. */
  readonly apply: (values: Float32Array, size: number) => Float32Array
}

interface Edges {
  /** The two corners of every edge, and the two faces beside it: -1 where there is only one. */
  readonly ends: readonly number[]
  readonly faces: readonly number[]
  /** For every face the edge that begins at each of its corners. */
  readonly around: Uint32Array
}

const edgesOf = (quads: Uint16Array, corners: number): Edges => {
  const [ends, faces, around]: [number[], number[], Uint32Array] = [[], [], new Uint32Array(quads.length)]
  const known = new Map<number, number>()
  for (let i = 0; i < quads.length; i++) {
    const [a, b] = [quads[i]!, quads[i % 4 === 3 ? i - 3 : i + 1]!]
    const key = Math.min(a, b) * corners + Math.max(a, b)
    const edge = known.get(key) ?? ends.length / 2
    if (known.has(key)) faces[edge * 2 + 1] = i >> 2
    else {
      known.set(key, edge)
      ends.push(a, b)
      faces.push(i >> 2, -1)
    }
    around[i] = edge
  }
  return { ends, faces, around }
}

/**
 * The rule of Catmull and Clark: every face becomes four, and the corners move to where a smooth surface goes through them. So a
 * few thousand corners are enough for a face without visible edges, and only those have to be sent.
 */
export const subdivision = (quads: Uint16Array, corners: number): Finer => {
  const { ends, faces, around } = edgesOf(quads, corners)
  const [edges, count] = [ends.length / 2, quads.length / 4]
  const total = corners + edges + count
  if (total > MOST_CORNERS) throw new Error(`A head may have ${MOST_CORNERS} corners when it is made finer, not ${total}`)
  const finer = Uint16Array.from({ length: quads.length * 4 }, (_, n) => {
    const [i, at] = [n >> 2, n % 4]
    if (at === 0) return quads[i]!
    if (at === 2) return corners + edges + (i >> 2)
    return corners + around[at === 1 ? i : i % 4 === 0 ? i + 3 : i - 1]!
  })
  // How many edges meet in a corner, and how many of them are cut ones.
  const [meet, open] = [new Uint8Array(corners), new Uint8Array(corners)]
  for (let i = 0; i < ends.length; i++) { meet[ends[i]!]!++; if (faces[(i >> 1) * 2 + 1]! < 0) open[ends[i]!]!++ }

  const apply = (values: Float32Array, size: number): Float32Array => {
    const out = new Float32Array(total * size)
    const [onEdges, onFaces] = [corners * size, (corners + edges) * size]
    for (let i = 0; i < quads.length; i++) for (let c = 0; c < size; c++) out[onFaces + (i >> 2) * size + c]! += values[quads[i]! * size + c]! / 4
    // Sums over the edges and faces around a corner. At a cut only the cut edges count: it stays a smooth line of its own.
    const sums = new Float32Array(corners * size)
    for (let i = 0; i < quads.length; i++) if (!open[quads[i]!]) for (let c = 0; c < size; c++) sums[quads[i]! * size + c]! += out[onFaces + (i >> 2) * size + c]!
    for (let edge = 0; edge < edges; edge++) {
      const [a, b, f, g] = [ends[edge * 2]! * size, ends[edge * 2 + 1]! * size, faces[edge * 2]! * size, faces[edge * 2 + 1]! * size]
      const [ofA, ofB] = [open[ends[edge * 2]!]!, open[ends[edge * 2 + 1]!]!]
      for (let c = 0; c < size; c++) {
        const middle = (values[a + c]! + values[b + c]!) / 2
        out[onEdges + edge * size + c] = g < 0 ? middle : (middle * 2 + out[onFaces + f + c]! + out[onFaces + g + c]!) / 4
        if (g < 0 || !ofA) sums[a + c]! += g < 0 ? middle : middle * 2
        if (g < 0 || !ofB) sums[b + c]! += g < 0 ? middle : middle * 2
      }
    }
    for (let corner = 0; corner < corners; corner++) for (let c = 0; c < size; c++) {
      const [i, n] = [corner * size + c, meet[corner]!]
      // Where two cuts meet there is no smooth line: such a corner stays, or it would be thrown far away.
      out[i] = !open[corner] ? (sums[i]! / n + (n - 3) * values[i]!) / n : open[corner] === 2 ? (sums[i]! + 2 * values[i]!) / 4 : values[i]!
    }
    return out
  }
  return { corners: total, quads: finer, apply }
}
