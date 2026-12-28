/** Captures the mouse while the player walks. Without it the game still works: arrow keys turn, and dragging looks around. */
export class PointerLock {
  private had = false

  /** `onLost`: the player gave the mouse back while walking, mostly with Escape. */
  constructor(private readonly canvas: HTMLCanvasElement, isPlaying: () => boolean, onLost: () => void) {
    document.addEventListener('pointerlockchange', () => {
      // The mouse was captured only after a panel had opened.
      if (document.pointerLockElement && !isPlaying()) document.exitPointerLock()
      if (!document.pointerLockElement && isPlaying() && this.had) onLost()
      this.had = document.pointerLockElement === canvas
    })
  }

  capture(): void {
    if (document.pointerLockElement === this.canvas) return
    // Missing on phones and tablets, even with a mouse.
    const canvas: { requestPointerLock?: () => Promise<void> | undefined } = this.canvas
    canvas.requestPointerLock?.()?.catch(() => undefined)
  }

  letGo(): void { if (document.pointerLockElement) document.exitPointerLock() }
}
