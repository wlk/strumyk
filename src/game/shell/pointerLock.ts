/** Captures the mouse while the player walks. Without it the game still works: arrow keys turn, and dragging looks around. */
export class PointerLock {
  private had = false
  /** The game has given it back, but the browser has not said so yet. */
  private isLeaving = false

  /** `onLost`: the player gave the mouse back while walking, mostly with Escape. */
  constructor(private readonly canvas: HTMLCanvasElement, isPlaying: () => boolean, onLost: () => void) {
    document.addEventListener('pointerlockchange', () => {
      const { had, isLeaving } = this
      this.had = document.pointerLockElement === canvas
      this.isLeaving = false
      // The mouse was captured only after a panel had opened.
      if (document.pointerLockElement && !isPlaying()) return this.letGo()
      if (document.pointerLockElement || !isPlaying()) return
      // Somebody opened a panel and was back in the forest before the browser had given the mouse back.
      if (isLeaving) this.capture()
      else if (had) onLost()
    })
  }

  capture(): void {
    if (document.pointerLockElement === this.canvas) return
    // Missing on phones and tablets, even with a mouse.
    const canvas: { requestPointerLock?: () => Promise<void> | undefined } = this.canvas
    canvas.requestPointerLock?.()?.catch(() => undefined)
  }

  letGo(): void {
    if (!document.pointerLockElement) return
    this.isLeaving = true
    document.exitPointerLock()
  }
}
