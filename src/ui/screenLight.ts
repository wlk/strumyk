/** Milliseconds without a press on the controller until the screen may go dark again. */
const PATIENCE = 3 * 60_000
/** Milliseconds until the next try after the browser has refused, for example because the battery is low. */
const RETRY = 60_000

/** Keeps the screen on while somebody plays with a controller: for the computer nobody touches mouse or keyboard then. */
export class ScreenLight {
  private lock: WakeLockSentinel | null = null
  private asking = false
  private lastUse = 0

  /** Somebody is playing. May be called for every picture. */
  keep(): void {
    this.lastUse = performance.now()
    if (this.lock || this.asking || !('wakeLock' in navigator)) return
    this.asking = true
    navigator.wakeLock.request('screen').then((lock) => {
      this.asking = false
      this.lock = lock
      // The browser also takes it back by itself, when the page is hidden.
      lock.addEventListener('release', () => { this.lock = null })
      this.watch(lock)
    }).catch((error: unknown) => {
      console.warn('The screen may go dark while you play.', error)
      setTimeout(() => { this.asking = false }, RETRY)
    })
  }

  private watch(lock: WakeLockSentinel): void {
    const left = this.lastUse + PATIENCE - performance.now()
    if (left > 0) setTimeout(() => this.watch(lock), left)
    else if (!lock.released) void lock.release()
  }
}
