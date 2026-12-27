import type { Layout } from '../world/layout'
import { placeAt } from '../world/places'
import { forestMark, readWalk, writeWalk, type SavedWalk } from './savedWalk'

export type ShelfStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Which walks there are, and which of them goes on after loading. */
const INDEX_KEY = 'strumyk.walks.v1'
const walkKey = (id: number): string => `strumyk.walk.v1.${id}`
/**
 * Browsers give a page about five million characters. A walk through the whole forest takes 100,000, and two thousand scoops with
 * the shovel up to 700,000 more. If that is too much for them, the player is told.
 */
export const MAX_WALKS = 10

interface Entry {
  readonly id: number
  /** Milliseconds since 1970. */
  readonly savedAt: number
  /** Time spent in the forest. */
  readonly seconds: number
  /** Name of the place along the stream. Older versions may have had others. */
  readonly place: string
  /** The forest it was saved in, see `forestMark`. */
  readonly forest: string
}
interface Index {
  readonly current: number | null
  /** Number of the next walk. Numbers are never used again: a page may still have the deleted walk open. */
  readonly next: number
  readonly walks: readonly Entry[]
}
const NO_WALKS: Index = { current: null, next: 1, walks: [] }

/** A saved walk as the player sees it in the list. */
export interface WalkSummary extends Omit<Entry, 'forest'> {
  /** The one that is being played. */
  readonly isCurrent: boolean
  /** It can go on in the forest as it is now. */
  readonly fits: boolean
}

/** How the game begins, for the message to the player. */
export type WalkStart = 'new' | 'resumed' | 'changedForest' | 'unreadable'

/** `elsewhere`: another page has gone on with the same walk or deleted it, so this one must not touch it any more. */
export type SaveResult = 'saved' | 'failed' | 'elsewhere'

const isEntry = (raw: unknown): raw is Entry => {
  if (typeof raw !== 'object' || raw === null) return false
  const { id, savedAt, seconds, place, forest } = raw as Partial<Record<keyof Entry, unknown>>
  return Number.isInteger(id) && Number.isFinite(savedAt) && Number.isFinite(seconds) && typeof place === 'string' && typeof forest === 'string'
}

/** The saved walks in the storage of the browser. Every page goes on with its own walk, also when two are open. */
export class WalkShelf {
  private readonly forest: string
  /** The walk of this page, or null until a new one is saved for the first time. */
  private mine: number | null = null
  /** `savedAt` of that walk when this page last read or wrote it. */
  private seen = 0
  private isElsewhere = false

  constructor(private readonly storage: ShelfStorage | null, private readonly layout: Layout, private readonly now: () => number = Date.now) {
    this.forest = forestMark(layout)
  }

  get canSave(): boolean { return this.storage !== null }
  /** The newest first. */
  get walks(): readonly WalkSummary[] {
    return this.index.walks.map(({ forest, ...entry }) => ({ ...entry, isCurrent: entry.id === this.mine, fits: forest === this.forest })).sort((a, b) => b.savedAt - a.savedAt || a.id - b.id)
  }
  /** There is no room for a copy or another new walk. */
  get isFull(): boolean { return this.index.walks.length >= MAX_WALKS }

  /** The walk that goes on now. One that cannot go on stays in the list, and a new one begins. */
  open(): { readonly walk: SavedWalk | null; readonly start: WalkStart } {
    const { current, walks } = this.index
    const entry = walks.find(({ id }) => id === current)
    if (!entry) return { walk: null, start: 'new' }
    if (entry.forest !== this.forest) return { walk: null, start: 'changedForest' }
    const walk = readWalk(this.storage?.getItem(walkKey(entry.id)) ?? null, this.layout)
    if (!walk) return { walk, start: 'unreadable' }
    this.mine = entry.id
    this.seen = entry.savedAt
    return { walk, start: 'resumed' }
  }

  /** Another page has gone on with the walk of this page, or deleted it. Its own state is older and is never saved again. */
  get wentElsewhere(): boolean {
    if (this.mine !== null && this.index.walks.find(({ id }) => id === this.mine)?.savedAt !== this.seen) {
      this.mine = null
      this.isElsewhere = true
    }
    return this.isElsewhere
  }

  /** Whether a walk is still there and can be read. */
  canGoOn(id: number): boolean {
    const isKnown = this.index.walks.some((entry) => entry.id === id && entry.forest === this.forest)
    return isKnown && readWalk(this.storage?.getItem(walkKey(id)) ?? null, this.layout) !== null
  }

  /** Save the walk of this page. */
  save(walk: SavedWalk): SaveResult {
    if (this.wentElsewhere) return 'elsewhere'
    const { next, walks } = this.index
    const id = this.mine ?? next
    const entry: Entry = { id, savedAt: this.now(), seconds: Math.round(walk.seconds), place: placeAt(walk.player.x), forest: this.forest }
    if (!this.write(id, writeWalk(walk), { current: id, next: Math.max(next, id + 1), walks: [...walks.filter((other) => other.id !== id), entry] })) return 'failed'
    this.mine = id
    this.seen = entry.savedAt
    return 'saved'
  }

  /** Put a copy of the walk as it was last saved on the shelf. It stays as it is while the walk goes on. */
  copy(): boolean {
    const { current, next, walks } = this.index
    const entry = walks.find(({ id }) => id === this.mine)
    const text = entry && this.storage?.getItem(walkKey(entry.id))
    if (!entry || !text || this.isFull) return false
    return this.write(next, text, { current, next: next + 1, walks: [...walks, { ...entry, id: next }] })
  }

  /** After the next loading this walk goes on. */
  choose(id: number): void { this.writeIndex({ ...this.index, current: id }) }

  /** After the next loading a new walk begins. The present one stays on the shelf. */
  beginNew(): void {
    this.writeIndex({ ...this.index, current: null })
    this.mine = null
  }

  /** Without the present walk a new one begins after the next loading. */
  remove(id: number): void {
    const { current, next, walks } = this.index
    this.writeIndex({ next, current: current === id ? null : current, walks: walks.filter((entry) => entry.id !== id) })
    this.storage?.removeItem(walkKey(id))
    if (this.mine === id) this.mine = null
  }

  clear(): void { for (const { id } of this.index.walks) this.remove(id) }

  /** Read again every time: another page may have changed it. */
  private get index(): Index {
    try {
      const raw: unknown = JSON.parse(this.storage?.getItem(INDEX_KEY) ?? 'null')
      if (raw === null) return NO_WALKS
      const { current, next, walks } = raw as Partial<Record<keyof Index, unknown>>
      if (!Array.isArray(walks)) throw new Error('No list of walks')
      const known: readonly Entry[] = walks.filter(isEntry)
      return {
        current: Number.isInteger(current) ? (current as number) : null, walks: known,
        next: Math.max(Number.isInteger(next) ? (next as number) : 1, ...known.map(({ id }) => id + 1)),
      }
    } catch (error) {
      console.warn('The list of saved walks could not be read.', error)
      return NO_WALKS
    }
  }

  /** The walk first: if there is no room for it, the list stays right. */
  private write(id: number, text: string, index: Index): boolean {
    try {
      this.storage?.setItem(walkKey(id), text)
    } catch (error) {
      console.warn('The walk could not be saved.', error)
      return false
    }
    return this.writeIndex(index)
  }

  private writeIndex(index: Index): boolean {
    try {
      this.storage?.setItem(INDEX_KEY, JSON.stringify(index))
      return this.storage !== null
    } catch (error) {
      console.warn('The list of saved walks could not be written.', error)
      return false
    }
  }
}
