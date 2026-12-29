import { add, clamp, length, normalize, quatFromUp, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'

/** Mud that sticks to wood, stones or walls. It is never changed: when it grows or shrinks, another one takes its place. */
export interface Lump {
  /** The middle, in whole millimetres. No two lumps have the same one: it is their name for all players. */
  readonly at: Vec3
  /** Away from what it was thrown on. */
  readonly out: Vec3
  /** Cubic metres. */
  readonly volume: number
}
/** What became of a lump. Null: there was none before, or there is none any more. */
export interface LumpEdit { readonly before: Lump | null; readonly after: Lump | null }
/** Who did it: this player, another one, or somebody before this player came here. */
export type DaubBy = 'self' | 'other' | 'before'
export type DaubListener = (edits: readonly LumpEdit[], by: DaubBy) => void

/** Cubic metres: less crumbles away, and more goes to the lump beside it. */
export const LUMP = { least: 0.0012, most: 0.045 } as const
/** A lump of less than this falls off at once. */
const CRUMBLES = LUMP.least / 2
/** Mud thrown on something spreads: so thick it is compared with how wide. */
const FLAT = 0.3
/** Soil that lands this close to the middle of a lump joins it: share of how wide that is. */
const JOINS = 0.55
/** A new lump sinks into what it lands on by this share of its thickness, or light would shine through between them. */
const SUNK = 0.45
const PER_METRE = 1000
/**
 * More lumps than anybody throws in a day: another player must not be able to fill the forest with them. This player stops a few
 * before that, so that what several of them throw at the same moment still finds room everywhere.
 */
export const MOST_LUMPS = 4000
const SPARE = 40

const inMillimetres = ({ x, y, z }: Vec3): Vec3 => vec3(Math.round(x * PER_METRE) / PER_METRE, Math.round(y * PER_METRE) / PER_METRE, Math.round(z * PER_METRE) / PER_METRE)
export const lumpKey = ({ at: { x, y, z } }: Pick<Lump, 'at'>): string => `${Math.round(x * PER_METRE)},${Math.round(y * PER_METRE)},${Math.round(z * PER_METRE)}`

/** Metres from the middle to the rim, and to the front. */
export const sizeOf = ({ volume }: Pick<Lump, 'volume'>): { readonly wide: number; readonly thick: number } => {
  const wide = Math.cbrt((3 * volume) / (4 * Math.PI * FLAT))
  return { wide, thick: wide * FLAT }
}
/** Turns +y to where the lump faces. */
export const turnOf = ({ out }: Pick<Lump, 'out'>): Quat => quatFromUp(out)

/** All mud that sticks to something in the forest. Picture, water and colliders follow with `onChange`. */
export class Daub {
  private readonly lumps = new Map<string, Lump>()
  private readonly listeners = new Set<DaubListener>()
  /** What this player added to lumps (+) and took from them (-) since `takeChanges` was last called. */
  private readonly journal = new Map<string, Lump>()

  get all(): Iterable<Lump> { return this.lumps.values() }
  get count(): number { return this.lumps.size }
  get(key: string): Lump | null { return this.lumps.get(key) ?? null }

  /** Returns a function that ends the subscription. */
  onChange(listener: DaubListener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Throw soil at a surface that faces `out`. It joins a lump that is there already. Returns false if none of it sticks: there is no room for more, or it is too little. */
  put(point: Vec3, out: Vec3, volume: number): boolean {
    const facing = normalize(out)
    const old = this.joining(point, volume)
    if (!old && (volume < CRUMBLES || this.lumps.size >= MOST_LUMPS - SPARE)) return false
    this.edit([{ ...(old ?? { at: this.freeAt(point, facing, sizeOf({ volume }).thick), out: facing }), volume }])
    return true
  }

  /** Where a new lump goes: on top of a full one if there is one at the same place. */
  private freeAt(point: Vec3, facing: Vec3, thick: number): Vec3 {
    for (let out = thick * (1 - 2 * SUNK); ; out += thick) {
      const at = inMillimetres(add(point, scale(facing, out)))
      if (!this.lumps.has(lumpKey({ at }))) return at
    }
  }

  private joining(point: Vec3, volume: number): Lump | null {
    let best: Lump | null = null
    let least = Infinity
    for (const lump of this.lumps.values()) {
      if (Math.abs(lump.at.x - point.x) > 1 || lump.volume + volume > LUMP.most) continue
      const [far, wide] = [length(sub(lump.at, point)), sizeOf(lump).wide]
      if (far < wide * JOINS + sizeOf(lump).thick * SUNK && far < least) [best, least] = [lump, far]
    }
    return best
  }

  /** Take soil from a lump. What would be left of it and is too little comes along. Returns how much it was. */
  take(key: string, volume: number): number {
    const lump = this.lumps.get(key)
    if (!lump) return 0
    const taken = lump.volume - volume < LUMP.least ? lump.volume : volume
    this.edit([{ ...lump, volume: -taken }])
    return taken
  }

  /** This player changes lumps: `volume` is how much more there is. */
  private edit(changes: readonly Lump[]): void {
    for (const change of changes) {
      const key = lumpKey(change)
      this.journal.set(key, { ...change, volume: change.volume + (this.journal.get(key)?.volume ?? 0) })
    }
    this.change(changes, 'self')
  }

  /** What somebody else did to lumps, or did before. Changes add up, so two who dig at the same lump both count. */
  apply(changes: readonly Lump[], by: Exclude<DaubBy, 'self'> = 'other'): void { this.change(changes, by) }

  private change(changes: readonly Lump[], by: DaubBy): void {
    const edits = changes.flatMap(({ at, out, volume }): readonly LumpEdit[] => {
      const key = lumpKey({ at })
      const before = this.lumps.get(key) ?? null
      const left = clamp((before?.volume ?? 0) + volume, 0, 2 * LUMP.most)
      const after = left < CRUMBLES ? null : { at: before?.at ?? inMillimetres(at), out: before?.out ?? normalize(out), volume: left }
      if (!before && (!after || this.lumps.size >= MOST_LUMPS)) return []
      if (after) this.lumps.set(key, after)
      else this.lumps.delete(key)
      return [{ before, after }]
    })
    if (edits.length > 0) for (const listener of this.listeners) listener(edits, by)
  }

  /** What this player changed since the last call. */
  takeChanges(): readonly Lump[] {
    const changes = [...this.journal.values()].filter(({ volume }) => volume !== 0)
    this.journal.clear()
    return changes
  }

  /** All of it, cubic metres. */
  volume(): number { return [...this.lumps.values()].reduce((sum, lump) => sum + lump.volume, 0) }
}
