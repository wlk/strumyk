/**
 * Who has which thing. A thing is in the world, in one player's hands or in one player's backpack, and the player who
 * moved it last tells the others where it is. All players hear the same changes in the same order, so all keep the same book.
 */
export interface Thing {
  /** The player who says where the thing is, or null if nobody has touched it or they left. */
  readonly owner: number | null
  /** In whose hands it is: carried, or dragged along. */
  readonly holder: number | null
  /** In whose backpack it is. */
  readonly packedBy: number | null
}
export type Ledger = ReadonlyMap<number, Thing>
export const UNTOUCHED: Thing = Object.freeze({ owner: null, holder: null, packedBy: null })

export const OP_TYPES = ['hold', 'free', 'stow', 'unstow', 'claim'] as const
export type ThingOp =
  /** Take into the hands, let go, put into the backpack, or say "this is moving where I am, I tell where it goes". */
  | { readonly type: 'hold' | 'free' | 'stow' | 'claim'; readonly id: number }
  /** Out of the backpack: into the hands, or straight into the world. */
  | { readonly type: 'unstow'; readonly id: number; readonly toHand: boolean }

const next = (thing: Thing, by: number, op: ThingOp): Thing | null => {
  const inOtherHands = thing.holder !== null && thing.holder !== by
  if (op.type === 'unstow') return thing.packedBy === by ? { owner: by, holder: op.toHand ? by : null, packedBy: null } : null
  if (op.type === 'free') return thing.holder === by ? { ...thing, holder: null } : null
  // Whoever was first has it: the second one to reach for a thing finds it gone.
  if (inOtherHands || thing.packedBy !== null) return null
  if (op.type === 'hold') return { owner: by, holder: by, packedBy: null }
  if (op.type === 'stow') return { owner: by, holder: null, packedBy: by }
  return { ...thing, owner: by }
}

/** What the book says after one player did something. `accepted` is false if they came too late. */
export const applyOp = (ledger: Ledger, by: number, op: ThingOp): { readonly ledger: Ledger; readonly accepted: boolean } => {
  const after = next(ledger.get(op.id) ?? UNTOUCHED, by, op)
  return after ? { ledger: new Map([...ledger, [op.id, after]]), accepted: true } : { ledger, accepted: false }
}

/** A player left: what they held is free, and what they carried in the backpack has to go back into the world. */
export const withoutPlayer = (ledger: Ledger, player: number): { readonly ledger: Ledger; readonly freed: readonly number[]; readonly unpacked: readonly number[] } => {
  const [freed, unpacked]: [number[], number[]] = [[], []]
  const left = new Map([...ledger].map(([id, thing]): [number, Thing] => {
    if (thing.holder === player) freed.push(id)
    if (thing.packedBy === player) unpacked.push(id)
    return [id, { owner: thing.owner === player ? null : thing.owner, holder: thing.holder === player ? null : thing.holder, packedBy: thing.packedBy === player ? null : thing.packedBy }]
  }))
  return { ledger: left, freed, unpacked }
}

/** The same book for a player who got another number. */
export const renumbered = (ledger: Ledger, from: number, to: number): Ledger => {
  const swap = (player: number | null): number | null => (player === from ? to : player)
  return from === to ? ledger : new Map([...ledger].map(([id, { owner, holder, packedBy }]) => [id, { owner: swap(owner), holder: swap(holder), packedBy: swap(packedBy) }]))
}
