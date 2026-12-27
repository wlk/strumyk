/**
 * Whoever chooses a walk in the settings has said how to begin: the page loads again for it and must not ask.
 * The note is kept for this tab and for that one load only.
 */
const KEY = 'strumyk.walkChosen'

const store = (): Storage | null => {
  try {
    return window.sessionStorage
  } catch {
    return null // blocked in some private windows: then the question is asked once more, which harms nobody
  }
}

/** Before the page is loaded again with another walk. */
export const noteChosenWalk = (): void => {
  try {
    store()?.setItem(KEY, '1')
  } catch {
    // No room left for it: the question is asked once more.
  }
}

/** Whether this load follows such a choice. Asking takes the note away. */
export const takeChosenWalk = (): boolean => {
  const kept = store()
  if (kept?.getItem(KEY) !== '1') return false
  kept.removeItem(KEY)
  return true
}
