import './ui/style.css'
import { defaultsFor, loadSettings } from './config/settings'
import { SurfaceBench } from './render/surfaceBench'
import { isHandheld } from './ui/device'
import { Loading } from './ui/loading'

const storage = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null // blocked in some private windows: play without saved settings and walks
  }
}

/**
 * The first thing the page runs, and small on purpose: the loading screen shows while the game itself, some megabytes
 * with the physics engine, is still on its way. Import nothing here that brings in three.js, Rapier or game/.
 */
const open = async (): Promise<void> => {
  const ui = document.querySelector<HTMLElement>('#ui')
  if (!ui) throw new Error('The page is missing its place for texts')
  const store = storage()
  const { season } = loadSettings(store, location.search, defaultsFor({ handheld: isHandheld(), development: import.meta.env.DEV }))
  const loading = new Loading(season)
  ui.append(loading.root)
  const bench = new SurfaceBench()
  const giveUp = (message: string) => (error: unknown): void => {
    console.error(error)
    loading.fail(message)
  }
  await import('./main').then(
    ({ start }) => start(ui, store, loading, bench).catch(giveUp('The game could not start. Please reload the page.')),
    giveUp('The game could not be loaded. Please check the connection and reload the page.'),
  )
}

void open()
