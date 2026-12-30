import { clamp } from '../core/math'
import type { ItemKind } from '../world/layout'

export interface Stowable { readonly id: number; readonly kind: ItemKind; readonly mass: number }
export type SlotKind = Exclude<ItemKind, 'branch' | 'log'>
export interface Slot { readonly kind: SlotKind; readonly items: readonly Stowable[] }

export interface Backpack {
  readonly slots: readonly (Slot | null)[]
  /** Loose soil from digging, cubic metres. */
  readonly soil: number
}

export const BACKPACK = {
  slots: 8,
  stack: { rock: 4, stick: 8, shovel: 1, bark: 6, fungus: 6, moss: 4 } as Readonly<Record<SlotKind, number>>,
  /** Kilograms, soil not counted. */
  maxWeight: 40,
  /** About nine scoops. */
  maxSoil: 0.25,
} as const

export const EMPTY_BACKPACK: Backpack = Object.freeze({ slots: Object.freeze(Array.from({ length: BACKPACK.slots }, () => null)), soil: 0 })

export type StowProblem = 'tooLong' | 'tooHeavy' | 'full'
export type StowResult =
  | { readonly stowed: true; readonly pack: Backpack; readonly slot: number }
  | { readonly stowed: false; readonly pack: Backpack; readonly reason: StowProblem }

export const weightOf = (pack: Backpack): number =>
  pack.slots.reduce((sum, slot) => sum + (slot?.items.reduce((s, item) => s + item.mass, 0) ?? 0), 0)

export const countOf = (pack: Backpack, kind: SlotKind): number =>
  pack.slots.reduce((sum, slot) => sum + (slot?.kind === kind ? slot.items.length : 0), 0)

const withSlot = (pack: Backpack, index: number, slot: Slot | null): Backpack =>
  ({ ...pack, slots: pack.slots.map((old, i) => (i === index ? slot : old)) })

/** Put a thing in: back into the preferred slot, onto a stack of its kind, or into the first free slot. */
export const stow = (pack: Backpack, item: Stowable, preferred: number | null = null): StowResult => {
  const { kind } = item
  if (kind === 'branch' || kind === 'log') return { stowed: false, pack, reason: 'tooLong' }
  if (weightOf(pack) + item.mass > BACKPACK.maxWeight) return { stowed: false, pack, reason: 'tooHeavy' }
  const hasRoom = (slot: Slot | null | undefined): boolean => slot?.kind === kind && slot.items.length < BACKPACK.stack[kind]
  const wanted = preferred === null ? undefined : pack.slots[preferred]
  const isBack = preferred !== null && (wanted === null || hasRoom(wanted))
  const stack = isBack ? preferred : pack.slots.findIndex(hasRoom)
  const index = stack >= 0 ? stack : pack.slots.indexOf(null)
  if (index < 0) return { stowed: false, pack, reason: 'full' }
  return { stowed: true, slot: index, pack: withSlot(pack, index, { kind, items: [...(pack.slots[index]?.items ?? []), item] }) }
}

/** Take the last thing out of a slot. */
export const takeFrom = (pack: Backpack, index: number): { readonly pack: Backpack; readonly id: number | null } => {
  const slot = pack.slots[index]
  const item = slot?.items.at(-1)
  if (!slot || !item) return { pack, id: null }
  const left = slot.items.slice(0, -1)
  return { id: item.id, pack: withSlot(pack, index, left.length > 0 ? { ...slot, items: left } : null) }
}

/** The next slot with something in it, to the right (1) or to the left (-1), and on from the other end. */
export const nextSlot = ({ slots }: Backpack, from: number | null, step: 1 | -1): number | null => {
  const { length } = slots
  const start = from ?? (step === 1 ? -1 : length)
  const inOrder = slots.map((_, n) => (start + step * (n + 1) + 2 * length) % length)
  return inOrder.find((index) => index !== from && slots[index]) ?? null
}

/** The backpack without one thing, wherever it was: no hand could take it, or another player was faster. */
export const without = (pack: Backpack, id: number): Backpack => {
  const index = pack.slots.findIndex((slot) => slot?.items.some((item) => item.id === id))
  const slot = pack.slots[index]
  if (!slot) return pack
  const left = slot.items.filter((item) => item.id !== id)
  return withSlot(pack, index, left.length > 0 ? { ...slot, items: left } : null)
}

export const addSoil = (pack: Backpack, volume: number): { readonly pack: Backpack; readonly added: number } => {
  const soil = Math.min(BACKPACK.maxSoil, pack.soil + Math.max(0, volume))
  return { pack: { ...pack, soil }, added: soil - pack.soil }
}

export const takeSoil = (pack: Backpack, wanted: number): { readonly pack: Backpack; readonly volume: number } => {
  const volume = clamp(wanted, 0, pack.soil)
  return { volume, pack: { ...pack, soil: pack.soil - volume } }
}
