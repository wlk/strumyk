import type { SavedWalk } from './savedWalk'
import type { SaveResult, WalkShelf, WalkSummary } from './walkShelf'

/** Seconds between two saves while the page is open. Leaving it or opening the settings saves as well. */
const EVERY = 20

/** Why something with the saved walks did not work. */
export type WalkTrouble = Exclude<SaveResult, 'saved'> | 'unreadable'

export interface WalkKeeperOptions {
  readonly shelf: WalkShelf
  /** The walk as it is now. */
  readonly remember: () => SavedWalk
  /** The walk is not saved any more. Said once, not every time. */
  readonly onTrouble: (trouble: WalkTrouble) => void
  /** The page is about to be loaded again with another walk: whatever would lead back into this one has to go first. */
  readonly onLeave?: () => void
}

/** Saves the walk by itself, and changes to another one by loading the page again. */
export class WalkKeeper {
  private readonly listening = new AbortController()
  private readonly timer: number
  private isLeaving = false
  private lastResult: SaveResult = 'saved'

  constructor(private readonly options: WalkKeeperOptions) {
    const { signal } = this.listening
    // A page in the background stands still. It must not write its old walk over the one that goes on in another tab.
    const saveInView = (): void => { if (!document.hidden) this.save() }
    this.timer = window.setInterval(saveInView, EVERY * 1000)
    // Whoever closes a tab in Firefox ends the page in the middle of a step: this is the last moment to save anything there.
    addEventListener('beforeunload', saveInView, { signal })
    // Phones often end a page in the background without another word: being hidden is the last sure sign.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.saveOutOfView()
      // Say it when somebody comes back to an old tab, before they walk on in vain.
      else if (options.shelf.wentElsewhere) this.report('elsewhere')
    }, { signal })
    addEventListener('pagehide', () => { if (!document.hidden) this.saveOutOfView() }, { signal })
  }

  get walks(): readonly WalkSummary[] { return this.options.shelf.walks }
  get canSave(): boolean { return this.options.shelf.canSave }
  get isFull(): boolean { return this.options.shelf.isFull }

  /** Where nothing can be saved there is nothing to report either: the list says so. */
  save(): SaveResult {
    const { shelf, remember } = this.options
    if (this.isLeaving || !shelf.canSave) return 'saved'
    return this.report(shelf.save(remember()))
  }

  /** Physics that was cut off in the middle of a step cannot be read any more. What was saved before stays as it is. */
  private saveOutOfView(): void {
    try {
      this.save()
    } catch (error) {
      console.warn('The walk could not be read when the page was hidden or closed.', error)
    }
  }

  private report(result: SaveResult): SaveResult {
    if (result !== 'saved' && result !== this.lastResult) this.options.onTrouble(result)
    this.lastResult = result
    return result
  }

  /** Returns what went wrong, or null if there is a copy now. */
  copy(): WalkTrouble | null {
    const result = this.save()
    if (result !== 'saved') return result
    return this.options.shelf.copy() ? null : 'failed'
  }

  /** Go on with another walk. Stays here if the present one cannot be saved, or the other one cannot be read. */
  change(id: number): WalkTrouble | null {
    if (this.save() === 'failed') return 'failed'
    return this.options.shelf.canGoOn(id) ? this.leave((shelf) => shelf.choose(id)) : 'unreadable'
  }

  /** The same with a new walk. */
  beginNew(): WalkTrouble | null { return this.save() === 'failed' ? 'failed' : this.leave((shelf) => shelf.beginNew()) }

  /** Without the present walk a new one begins at once. */
  remove(id: number): null {
    const isCurrent = this.walks.some((walk) => walk.id === id && walk.isCurrent)
    if (isCurrent) return this.leave((shelf) => shelf.remove(id))
    this.options.shelf.remove(id)
    return null
  }

  /** Delete all walks and begin a new one. */
  clear(): null { return this.leave((shelf) => shelf.clear()) }

  /** Nothing may be saved from here on: it would bring back what was just deleted. */
  private leave(prepare: (shelf: WalkShelf) => void): null {
    this.isLeaving = true
    this.listening.abort()
    clearInterval(this.timer)
    this.options.onLeave?.()
    prepare(this.options.shelf)
    location.reload()
    return null
  }
}
