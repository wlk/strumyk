import { describe, expect, it } from 'vitest'
import { add, cross, dot, quatFromAxis, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { BODY, BONES, EYE, signOf, SIDES } from '../src/player/skeleton'
import { bodyParts, CLOTH, type Cloth, type Part } from '../src/render/bodyShape'
import { crudeHead, headParts } from '../src/render/headShape'
import type { Surface } from '../src/render/surfaceNets'

const parts = headParts()
const cornersOf = ({ surface: { position } }: Pick<Part, 'surface'>): readonly Vec3[] =>
  Array.from({ length: position.length / 3 }, (_, i) => vec3(position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!))
const madeOf = (cloth: Cloth): readonly Part[] => parts.filter((part) => part.cloth === cloth)
const [skin, hat, scarf, hair] = [CLOTH.skin, CLOTH.hat, CLOTH.scarf, CLOTH.hair].map((cloth) => madeOf(cloth)[0]!) as [Part, Part, Part, Part]

interface Triangle { readonly corners: readonly [Vec3, Vec3, Vec3]; readonly normal: Vec3 }
const trianglesOf = (surface: Surface): readonly Triangle[] => {
  const places = cornersOf({ surface })
  return Array.from({ length: surface.index.length / 3 }, (_, t) => {
    const [a, b, c] = [0, 1, 2].map((n) => surface.index[t * 3 + n]!) as [number, number, number]
    const [n, corners] = [vec3(surface.normal[a * 3]!, surface.normal[a * 3 + 1]!, surface.normal[a * 3 + 2]!), [places[a]!, places[b]!, places[c]!] as const]
    return { corners, normal: n }
  })
}
/** Everything that a straight line along the z axis meets from the front, the closest first: how far ahead it is. */
const metFrom = (surface: Surface, x: number, y: number): readonly number[] =>
  trianglesOf(surface).flatMap(({ corners: [a, b, c] }) => {
    const side = (p: Vec3, q: Vec3) => (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)
    const [u, v, w] = [side(b, c), side(c, a), side(a, b)]
    if (!((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) || u + v + w === 0) return []
    return [-(a.z * u + b.z * v + c.z * w) / (u + v + w)]
  }).sort((a, b) => b - a)
const front = (part: Part, x: number, y: number): number => metFrom(part.surface, x, y)[0] ?? -Infinity
/** Edges that only one triangle has. */
const openEdges = ({ surface }: Part): readonly Vec3[] => {
  const [seen, places] = [new Map<string, number>(), cornersOf({ surface })]
  const { index } = surface
  for (let i = 0; i < index.length; i += 3) for (let n = 0; n < 3; n++) {
    const [a, b] = [index[i + n]!, index[i + ((n + 1) % 3)]!]
    const key = a < b ? `${a}-${b}` : `${b}-${a}`
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  return [...seen].filter(([, count]) => count === 1).map(([key]) => places[Number(key.split('-')[0])]!)
}

/** Is there something of these parts further away from the middle of the head, in the direction of this place? */
const isUnder = (place: Vec3, above: readonly Triangle[]): boolean => {
  const [from, way] = [vec3(0, place.y, 0), vec3(place.x, 0, place.z)]
  return above.some(({ corners: [a, b, c] }) => {
    const [u, v] = [sub(b, a), sub(c, a)]
    const across = cross(way, v)
    const det = dot(u, across)
    if (Math.abs(det) < 1e-12) return false
    const off = sub(from, a)
    const [s, turned] = [dot(off, across) / det, cross(off, u)]
    const t = dot(way, turned) / det
    // 1 is the place itself.
    return s >= 0 && t >= 0 && s + t <= 1 && dot(v, turned) / det > 1
  })
}

describe('shape of the head', () => {
  it('has a face, a hat, some hair, a scarf, and two eyes with lids', () => {
    expect([skin, hat, scarf, hair].every(Boolean)).toBe(true)
    expect(madeOf(CLOTH.eyes)).toHaveLength(2)
    expect(madeOf(CLOTH.lids)).toHaveLength(4)
  })

  it('faces outward everywhere', () => {
    for (const { surface, cloth } of parts) {
      const all = trianglesOf(surface).map(({ corners: [a, b, c], normal }) => dot(cross(sub(b, a), sub(c, a)), normal))
      expect(all.filter((side) => side < -1e-9).length / all.length, `cloth ${cloth}`).toBeLessThan(0.02)
    }
  })

  it('has holes only where hat and hair hide them', () => {
    for (const cloth of [CLOTH.hat, CLOTH.scarf] as const) expect(openEdges(madeOf(cloth)[0]!)).toHaveLength(0)
    const [under, over] = [[...trianglesOf(hat.surface), ...trianglesOf(hair.surface)], trianglesOf(hat.surface)]
    expect(openEdges(skin).length).toBeGreaterThan(50)
    for (const edge of openEdges(skin)) expect(isUnder(edge, under), JSON.stringify(edge)).toBe(true)
    for (const edge of openEdges(hair)) expect(isUnder(edge, over), JSON.stringify(edge)).toBe(true)
  })

  it('has eyes where the player sees from, and nothing in front of them', () => {
    for (const [n, side] of SIDES.entries()) {
      const eye = madeOf(CLOTH.eyes)[n]!
      const x = signOf(side) * EYE.x
      expect(front(eye, x, EYE.y)).toBeCloseTo(0.1, 2)
      for (const part of parts) if (part !== eye) expect(front(part, x, EYE.y), `cloth ${part.cloth}`).toBeLessThan(front(eye, x, EYE.y) - 0.002)
    }
  })

  it('has lids that hide the eyes when they turn down', () => {
    const lids = madeOf(CLOTH.lids)
    const eye = madeOf(CLOTH.eyes)[1]!
    const centre = vec3(EYE.x, EYE.y, -EYE.ahead)
    const right = lids.filter((lid) => cornersOf(lid)[0]!.x > 0)
    const turned = (part: Part, angle: number): Surface => {
      const turn = quatFromAxis(vec3(1, 0, 0), angle)
      const isUpper = part.follow(0, 0, 0)[0] === 'right:lid'
      return { ...part.surface, position: Float32Array.from(cornersOf(part).flatMap((p) => { const { x, y, z } = isUpper ? add(centre, rotate(turn, sub(p, centre))) : p; return [x, y, z] })) }
    }
    const isHidden = (x: number, y: number, angle: number) => right.some((lid) => (metFrom(turned(lid, angle), EYE.x + x, EYE.y + y)[0] ?? -Infinity) > front(eye, EYE.x + x, EYE.y + y))
    for (const x of [-0.006, 0.0003, 0.006]) for (let y = -0.009; y <= 0.009; y += 0.0015) expect(isHidden(x, y, -0.7), `${x} ${y.toFixed(4)}`).toBe(true)
    expect(isHidden(0.0003, 0.002, 0)).toBe(false)
    expect(isHidden(0.0003, 0.009, 0)).toBe(true)
  })

  it('has a hat over the whole skull, and a scarf over the open top of the jacket', () => {
    // From above only the hat is seen, except for the tip of the nose, the ears and what the scarf covers.
    const hatTop = cornersOf(hat)
    for (const { x, y, z } of cornersOf(skin).filter(({ y }) => y > EYE.y + 0.04)) {
      const over = hatTop.filter((p) => Math.hypot(p.x - x, p.z - z) < 0.008 && p.y > y)
      expect(over.length, `${x} ${y} ${z}`).toBeGreaterThan(0)
    }
    const top = cornersOf(bodyParts()[0]!).filter(({ y }) => y > 1.452)
    const around = cornersOf(scarf)
    for (const { x, z } of top.filter(({ x, z }) => Math.hypot(x, z) > 0.03)) {
      const angle = Math.atan2(x, z)
      const reach = Math.max(...around.filter((p) => p.y > 1.45 && Math.cos(Math.atan2(p.x, p.z) - angle) > 0.99).map((p) => Math.hypot(p.x, p.z)))
      expect(reach, `${x} ${z}`).toBeGreaterThan(Math.hypot(x, z))
    }
  })

  it('hangs on bones that exist: the face on the head, the scarf on neck and chest', () => {
    const known = new Set<string>(BONES)
    for (const { surface, follow } of parts) for (const { x, y, z } of cornersOf({ surface })) {
      const [bone, next, share] = follow(x, y, z)
      if (!known.has(bone) || !known.has(next) || !(share >= 0 && share <= 1)) throw new Error(`${bone} ${next} ${share}`)
    }
    // The chin is lower than the back of the neck, but does not bend with it.
    const chin = cornersOf(skin).filter(({ y, z }) => z < -0.08 && y < 1.55)
    expect(chin.length).toBeGreaterThan(20)
    for (const { x, y, z } of chin) { const [, next, share] = skin.follow(x, y, z); expect([next, share > 0.97]).toEqual(['head', true]) }
  })

  it('is affordable', () => {
    expect(parts.reduce((sum, { surface }) => sum + surface.index.length / 3, 0)).toBeLessThan(60_000)
  })

  it('throws the shadow of something that is simpler, and lies inside of it', () => {
    const crude = crudeHead()
    expect(crude.surface.index.length / 3).toBeLessThan(3000)
    const heights = cornersOf(crude).map(({ y }) => y)
    const crown = Math.max(...cornersOf(hat).map(({ y }) => y))
    expect(Math.max(...heights)).toBeLessThan(crown)
    expect(Math.max(...heights)).toBeGreaterThan(crown - 0.03)
    expect(Math.min(...heights)).toBeLessThan(BODY.neck + 0.03)
    // Otherwise the face would always lie in the shadow of its own head.
    for (const { x, y, z } of cornersOf(crude).filter(({ y, z }) => y > 1.56 && y < 1.66 && z < -0.05)) expect(Math.max(...parts.map((part) => front(part, x, y))), `${x} ${y} ${z}`).toBeGreaterThan(-z)
  })
})
