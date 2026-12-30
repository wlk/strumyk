import { nearestIn } from './tables'

type Point = readonly [number, number]

/** A smooth curve through four numbers, between the second and the third. */
export const bend = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))

/** A line in so many parts: what `at` says for its beginning (0), its end (1) and the places between them. `n` counts them. */
export const inParts = <T>(parts: number, at: (t: number, n: number) => T): readonly T[] => Array.from({ length: parts + 1 }, (_, n) => at(n / parts, n))

/** A smooth line through the corners, with `parts` points for every one of them. */
export const smoothLine = (corners: readonly Point[], parts: number): readonly Point[] => {
  const at = (n: number): Point => nearestIn(corners, n)
  return Array.from({ length: (corners.length - 1) * parts + 1 }, (_, i): Point => {
    const [n, t] = [Math.floor(i / parts), (i % parts) / parts]
    const [a, b, c, d] = [at(n - 1), at(n), at(n + 1), at(n + 2)]
    return [bend(a[0], b[0], c[0], d[0], t), bend(a[1], b[1], c[1], d[1], t)]
  })
}
