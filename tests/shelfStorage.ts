import type { SavedWalk } from '../src/game/savedWalk'
import type { ShelfStorage } from '../src/game/walkShelf'

/** Storage with room for so many characters, like the one of a browser. */
export const createStorage = (room = Infinity): ShelfStorage & { readonly data: Map<string, string> } => {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => { data.delete(key) },
    setItem: (key, value) => {
      const used = [...data].reduce((sum, [name, text]) => sum + (name === key ? 0 : text.length), 0)
      if (used + value.length > room) throw new Error('QuotaExceededError')
      data.set(key, value)
    },
  }
}

/** Somebody at that place along the stream, who has changed nothing. */
export const walkAt = (x: number, seconds = 60): SavedWalk => ({
  seconds, logged: { seconds, metres: seconds * 1.2 }, player: { x, y: 0, z: 0, yaw: 1, pitch: 0, crouching: false }, soil: [], mud: [], water: [], rain: null, things: [], pack: { slots: Array.from({ length: 8 }, () => null), soil: 0 },
  hand: null, shovelSpot: 1, places: [], sights: [],
})
