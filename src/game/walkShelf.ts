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
  /** How long somebody played it. In walks of older versions, how long its forest was there. */
  readonly seconds: number
  /** How far they walked. Missing in walks of older versions: nobody counted. */
  readonly metres?: number
  /** Name of the place along the stream. Older versions may have had others. */
  readonly place: string
  /** The forest it was saved in, see `forestMark`. */
  readonly forest: string
  /** The room it was last saved in. Missing in walks of older versions, null for a walk alone. */
  readonly room?: string | null
}
interface Index {
  readonly current: number | null
  /** Number of the next walk. Numbers are never used again: a page may still have the deleted walk open. */
  readonly next: number
  readonly walks: readonly Entry[]
}
const NO_WALKS: Index = { current: null, next: 1, walks: [] }

/** A saved walk as the player sees it in the list. */
export interface WalkSummary extends Omit<Entry, 'forest' | 'room'> {
  /** The one that is being played. */
  readonly isCurrent: boolean
  /** It can go on in the forest as it is now. */
  readonly fits: boolean
}

/** What a player keeps of a walk whose forest is told by others now. */
export type WalkMemory = Pick<SavedWalk, 'seconds' | 'logged' | 'places' | 'sights'>

/** How the game begins, for the message to the player. */
export type WalkStart = 'new' | 'resumed' | 'changedForest' | 'unreadable'

/**
 * `elsewhere`: another page has gone on with the same walk or deleted it, so this one must not touch it any more.
 * `away`: the forest of this page is that of a room, and nobody has told yet what it is like. There is nothing to save.
 */
export type SaveResult = 'saved' | 'failed' | 'elsewhere' | 'away'

const isEntry = (raw: unknown): raw is Entry => {
  if (typeof raw !== 'object' || raw === null) return false
  const { id, savedAt, seconds, metres, place, forest } = raw as Partial<Record<keyof Entry, unknown>>
  return Number.isInteger(id) && Number.isFinite(savedAt) && Number.isFinite(seconds) && (metres === undefined || Number.isFinite(metres))
    && typeof place === 'string' && typeof forest === 'string'
}

/** The saved walks in the storage of the browser. Every page goes on with its own walk, also when two are open. */
export class WalkShelf {
  private readonly forest: string
  /** The walk of this page, or null until a new one is saved for the first time. */
  private mine: number | null = null
  /** `savedAt` of that walk when this page last read or wrote it. */
  private seen = 0
  private isElsewhere = false
  /** The room that the walk is in now. It is saved along, so that whoever comes back into that room goes on with this walk. */
  private room: string | null = null
  /** The forest of this page is that of others, who have not told yet what it is like. */
  private isAway = false
  /** The walk that the player saved in the room of this page when they were there before, as it was when the page loaded. */
  private before: { readonly room: string; readonly entry: Entry; readonly memory: WalkMemory } | null = null

  constructor(private readonly storage: ShelfStorage | null, private readonly layout: Layout, private readonly now: () => number = Date.now) {
    this.forest = forestMark(layout)
  }

  get canSave(): boolean { return this.storage !== null }
  /** The newest first. */
  get walks(): readonly WalkSummary[] {
    return this.index.walks.map(({ id, savedAt, seconds, metres, place, forest }) => ({ id, savedAt, seconds, metres, place, isCurrent: id === this.mine, fits: forest === this.forest }))
      .sort((a, b) => b.savedAt - a.savedAt || a.id - b.id)
  }
  /** There is no room for a copy or another new walk. */
  get isFull(): boolean { return this.index.walks.length >= MAX_WALKS }

  /**
   * The walk that goes on now. One that cannot go on stays in the list, and a new one begins.
   * `visit`: the room of this page, in which others walk already. The forest is theirs, so it begins untouched and no
   * saved walk is laid under it. Nothing is saved until `walkIn` says that their forest has come.
   */
  open(visit: string | null = null): { readonly walk: SavedWalk | null; readonly start: WalkStart } {
    if (visit !== null) {
      this.isAway = true
      this.before = this.walkOf(visit)
      return { walk: null, start: 'new' }
    }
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

  /** The newest walk that was saved in a room, if it can still be read. */
  private walkOf(room: string): WalkShelf['before'] {
    const [entry] = this.index.walks.filter((walk) => walk.room === room && walk.forest === this.forest).sort((a, b) => b.savedAt - a.savedAt)
    const walk = entry ? readWalk(this.storage?.getItem(walkKey(entry.id)) ?? null, this.layout) : null
    return entry && walk ? { room, entry, memory: { seconds: walk.seconds, logged: walk.logged, places: walk.places, sights: walk.sights } } : null
  }

  /** Places, sights, time and metres of the walk that the player saved in this room before. The forest itself is told by the others. */
  get remembered(): WalkMemory | null { return this.before?.memory ?? null }

  /**
   * The walk is in a room from now on, or alone again with null. Whoever came into the forest of others goes on with
   * the walk that they saved in that room last, or begins a new one: every other walk stays as it is.
   */
  walkIn(room: string | null): void {
    if (this.isAway && room !== null) {
      const { before } = this
      // Not if another page has gone on with that walk since this one loaded.
      if (before?.room === room && this.index.walks.find(({ id }) => id === before.entry.id)?.savedAt === before.entry.savedAt) {
        this.mine = before.entry.id
        this.seen = before.entry.savedAt
      }
      this.isAway = false
    }
    this.room = room
  }

  /** Whether a walk is still there and can be read. */
  canGoOn(id: number): boolean {
    const isKnown = this.index.walks.some((entry) => entry.id === id && entry.forest === this.forest)
    return isKnown && readWalk(this.storage?.getItem(walkKey(id)) ?? null, this.layout) !== null
  }

  /** Save the walk of this page. */
  save(walk: SavedWalk): SaveResult {
    // An untouched forest must not take the place of a walk.
    if (this.isAway) return 'away'
    if (this.wentElsewhere) return 'elsewhere'
    const { next, walks } = this.index
    const id = this.mine ?? next
    const { seconds, metres } = walk.logged
    const entry: Entry = { id, savedAt: this.now(), seconds: Math.round(seconds), metres: Math.round(metres), place: placeAt(walk.player.x), forest: this.forest, room: this.room }
    if (!this.write(id, writeWalk(walk), { current: id, next: Math.max(next, id + 1), walks: [...walks.filter((other) => other.id !== id), entry] })) return 'failed'
    this.mine = id
    this.seen = entry.savedAt
    return 'saved'
  }

  /** Put a copy of the walk as it was last saved on the shelf. It stays as it is while the walk goes on, and belongs to no room. */
  copy(): boolean {
    const { current, next, walks } = this.index
    const entry = walks.find(({ id }) => id === this.mine)
    const text = entry && this.storage?.getItem(walkKey(entry.id))
    if (!entry || !text || this.isFull) return false
    return this.write(next, text, { current, next: next + 1, walks: [...walks, { ...entry, id: next, room: null }] })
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
