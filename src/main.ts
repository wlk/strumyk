import { ROOMS_ADDRESS } from './config/rooms'
import { madeUpName } from './config/playerName'
import { defaultsFor, keepSettings, loadSettings, type Settings } from './config/settings'
import { BUILD } from './config/version'
import { Game, type Beginning } from './game/game'
import { knockAt } from './game/rooms'
import type { SavedWalk } from './game/savedWalk'
import { Simulation } from './game/simulation'
import { createTestApi } from './game/testApi'
import { WalkShelf } from './game/walkShelf'
import { invitationIn } from './net/invitation'
import { openWire } from './net/room'
import { loadRapier } from './physics/physicsWorld'
import { presetOf } from './render/quality'
import type { SurfaceBench } from './render/surfaceBench'
import { orderTextures } from './render/textures'
import { isHandheld } from './ui/device'
import type { Loading } from './ui/loading'
import { createLayout, type Layout } from './world/layout'

/** Let the browser draw the loading text before the next block of work. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30))

/** Somebody left the shovel at a different place every time. Tests can ask for one place with ?shovel=2. */
const shovelSpot = (search: string): number => {
  const wanted = new URLSearchParams(search).get('shovel')
  const spot = wanted ? Number(wanted) : Number.NaN
  return Number.isInteger(spot) && spot >= 0 ? spot : Math.floor(Math.random() * 1000)
}

/**
 * The saved walk goes on, or a new one begins. Whatever is wrong with a saved walk must not keep anybody out of the forest.
 * `visiting`: the room of this page, if others walk in it. The forest is theirs then, and they can only tell how it differs from an untouched one.
 */
const beginWalk = (layout: Layout, settings: Settings, store: Storage | null, visiting: string | null): Omit<Beginning, 'door' | 'textures'> => {
  const shelf = new WalkShelf(store, layout)
  const { walk, start } = shelf.open(visiting)
  const create = (saved: SavedWalk | null): Simulation => new Simulation(layout, settings, undefined, shovelSpot(location.search), saved)
  try {
    const sim = create(walk)
    // Back in a room: the forest is told by the others, but the map and the time are the player's own.
    if (shelf.remembered) sim.recall(shelf.remembered)
    return { sim, layout, shelf, walk, start }
  } catch (error) {
    if (!walk) throw error
    console.warn('The saved walk could not go on.', error)
    shelf.beginNew()
    return { sim: create(null), layout, shelf, walk: null, start: 'unreadable' }
  }
}

/**
 * The settings of this walk. Everybody has a name from the first start, so that walkers can be told apart without
 * anybody having to choose one. It is kept at once, and alone: what the address asks for is not kept before the
 * player changes something.
 */
const namedSettings = (store: Storage | null, defaults: Settings): Settings => {
  const kept = loadSettings(store, '', defaults)
  const name = kept.name === '' ? madeUpName() : kept.name
  if (kept.name === '') keepSettings(store, { name })
  return loadSettings(store, location.search, { ...defaults, name })
}

/** Called by opening.ts, which shows the loading screen and sets up the bench for the surfaces before this file has arrived. */
export const start = async (ui: HTMLElement, store: Storage | null, loading: Loading, bench: SurfaceBench): Promise<void> => {
  const canvas = document.querySelector<HTMLCanvasElement>('#view')
  if (!canvas) throw new Error('The page is missing its canvas')
  const handheld = isHandheld()
  const settings = namedSettings(store, defaultsFor({ handheld, development: import.meta.env.DEV }))
  // The network has nothing else to do from here on, and the page is about to stand still.
  const textures = orderTextures(presetOf(settings.quality, handheld), bench)
  const game = new Game(canvas, ui, settings, store, loading)
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('test')) window.__strumyk = createTestApi(game)
  // Asked first of all, so that the answer is there when the forest is to be built.
  const invitation = ROOMS_ADDRESS === '' ? null : invitationIn(location.search, location.hash)
  const door = invitation && knockAt(ROOMS_ADDRESS, BUILD, openWire, invitation)
  try {
    await loadRapier()
    if (door) game.progress('Looking for the others…')
    const visiting = door !== null && (await door.others) > 0 ? door.invitation.room : null
    game.progress('Filling the stream…')
    await breathe()
    const layout = createLayout()
    const beginning = beginWalk(layout, game.settings, store, visiting)
    game.progress('Growing the forest…')
    await breathe()
    await game.begin({ ...beginning, door, textures })
  } catch (error) {
    console.error(error)
    const detail = error instanceof Error ? error.message : String(error)
    game.fail(`The forest could not be loaded. Your browser needs WebGL 2. (${detail})`)
  }
}
