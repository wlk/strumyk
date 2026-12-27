import './ui/style.css'
import { defaultsFor, loadSettings, type Settings } from './config/settings'
import { Game, type Beginning } from './game/game'
import type { SavedWalk } from './game/savedWalk'
import { Simulation } from './game/simulation'
import { createTestApi } from './game/testApi'
import { WalkShelf } from './game/walkShelf'
import { loadRapier } from './physics/physicsWorld'
import { isHandheld } from './ui/device'
import { createLayout, type Layout } from './world/layout'

const storage = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null // blocked in some private windows: play without saved settings and walks
  }
}

/** Let the browser draw the loading text before the next block of work. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30))

/** Somebody left the shovel at a different place every time. Tests can ask for one place with ?shovel=2. */
const shovelSpot = (search: string): number => {
  const wanted = new URLSearchParams(search).get('shovel')
  const spot = wanted ? Number(wanted) : Number.NaN
  return Number.isInteger(spot) && spot >= 0 ? spot : Math.floor(Math.random() * 1000)
}

/** The saved walk goes on, or a new one begins. Whatever is wrong with a saved walk must not keep anybody out of the forest. */
const beginWalk = (layout: Layout, settings: Settings, store: Storage | null): Beginning => {
  const shelf = new WalkShelf(store, layout)
  const { walk, start } = shelf.open()
  const create = (saved: SavedWalk | null): Simulation => new Simulation(layout, settings, undefined, shovelSpot(location.search), saved)
  try {
    return { sim: create(walk), layout, shelf, walk, start }
  } catch (error) {
    if (!walk) throw error
    console.warn('The saved walk could not go on.', error)
    shelf.beginNew()
    return { sim: create(null), layout, shelf, walk: null, start: 'unreadable' }
  }
}

const start = async (): Promise<void> => {
  const canvas = document.querySelector<HTMLCanvasElement>('#view')
  const ui = document.querySelector<HTMLElement>('#ui')
  if (!canvas || !ui) throw new Error('The page is missing its canvas')
  const store = storage()
  const defaults = defaultsFor({ handheld: isHandheld(), development: import.meta.env.DEV })
  const game = new Game(canvas, ui, loadSettings(store, location.search, defaults), store)
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('test')) window.__strumyk = createTestApi(game)
  try {
    await loadRapier()
    game.progress('Filling the stream…')
    await breathe()
    const layout = createLayout()
    const beginning = beginWalk(layout, game.settings, store)
    game.progress('Growing the forest…')
    await breathe()
    await game.begin(beginning)
  } catch (error) {
    console.error(error)
    const detail = error instanceof Error ? error.message : String(error)
    game.fail(`The forest could not be loaded. Your browser needs WebGL 2. (${detail})`)
  }
}

void start()
