import { add, cross, lerp3, lerp, normalize, scale, sub, vec3, type Vec3 } from '../../core/math'
import { between, pick, type Random } from '../../core/random'
import type { FallenWood } from '../layout'

/** hoof: tinder fungus, grey with a pale rim. shelf: a flat orange one. */
export type BracketKind = 'hoof' | 'shelf'
/** A bracket fungus. `out` points away from the wood, `size` is its width in metres. */
export interface Bracket { readonly x: number; readonly y: number; readonly z: number; readonly out: Vec3; readonly size: number; readonly kind: BracketKind }

/** Where on a trunk: 0..1 along it, the angle above the horizontal, and which side. */
interface Seat { readonly along: number; readonly rise: number; readonly side: 1 | -1 }

/** This share of the radius away from the middle of the trunk they are fixed to the bark. */
const SUNK = 0.96

const bracketOn = ({ nodes }: FallenWood, { along, rise, side }: Seat, size: number, kind: BracketKind): Bracket => {
  const f = Math.min(along, 0.999) * (nodes.length - 1)
  const [a, b, t] = [nodes[Math.floor(f)]!, nodes[Math.floor(f) + 1]!, f % 1]
  const axis = normalize(sub(b, a))
  const flat = normalize(cross(axis, Math.abs(axis.y) > 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0)))
  const out = normalize(add(scale(flat, side * Math.cos(rise)), scale(cross(flat, axis), Math.sin(rise))))
  return { ...add(lerp3(a, b, t), scale(out, lerp(a.r, b.r, t) * SUNK)), out, size, kind }
}

export interface Colony { readonly from: number; readonly to: number; readonly clusters: number; readonly each: readonly [number, number]; readonly size: readonly [number, number]; readonly rise: readonly [number, number] }

/** They come in groups: many small ones around a few that have grown for years. */
export const colony = (trunk: FallenWood, { from, to, clusters, each, size, rise }: Colony, random: Random): readonly Bracket[] => Array.from({ length: clusters }, (_, n) => {
  const [middle, high, side] = [lerp(from, to, (n + between(random, 0.15, 0.85)) / clusters), between(random, ...rise), pick(random, [1, -1] as const)]
  return Array.from({ length: Math.round(between(random, ...each)) }, (__, k) => bracketOn(
    trunk, { along: Math.min(to, Math.max(from, middle + between(random, -0.05, 0.05))), rise: high + between(random, -0.35, 0.35), side },
    k === 0 ? size[1] * between(random, 0.75, 1) : lerp(size[0], size[1], random() ** 2.2), 'hoof',
  ))
}).flat()

export const single = (trunk: FallenWood, seat: Seat, size: number, kind: BracketKind): Bracket => bracketOn(trunk, seat, size, kind)
