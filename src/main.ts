import './ui/style.css'
import { defaultsFor, loadSettings } from './config/settings'
import { Game } from './game/game'
import { Simulation } from './game/simulation'
import { createTestApi } from './game/testApi'
import { invitationIn } from './net/invitation'
import { loadRapier } from './physics/physicsWorld'
import { isHandheld } from './ui/device'
import { createLayout } from './world/layout'

const storage = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null // blocked in some private windows: play without saved settings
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

const start = async (): Promise<void> => {
  const canvas = document.querySelector<HTMLCanvasElement>('#view')
  const ui = document.querySelector<HTMLElement>('#ui')
  if (!canvas || !ui) throw new Error('The page is missing its canvas')
  const store = storage()
  const game = new Game(canvas, ui, loadSettings(store, location.search, defaultsFor(isHandheld())), store)
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('test')) window.__strumyk = createTestApi(game)
  try {
    await loadRapier()
    game.progress('Filling the stream…')
    await breathe()
    const layout = createLayout()
    const sim = new Simulation(layout, game.settings, undefined, shovelSpot(location.search))
    game.progress('Growing the forest…')
    await breathe()
    await game.begin(sim, layout, invitationIn(location.search, location.hash))
  } catch (error) {
    console.error(error)
    const detail = error instanceof Error ? error.message : String(error)
    game.fail(`The forest could not be loaded. Your browser needs WebGL 2. (${detail})`)
  }
}

void start()
