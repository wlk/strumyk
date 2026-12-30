/** Starts a worker. Null where there are none, as in the tests, or where the browser refuses: the page does the work itself then. */
export const hire = <T>(start: () => T): T | null => {
  if (typeof Worker === 'undefined') return null
  try {
    return start()
  } catch (error) {
    console.warn('No worker helps the page:', error)
    return null
  }
}
