import { el, show } from './dom'

/** Seconds until the picture is dark, and until it is back. */
const FADE = { close: 0.5, open: 0.9 } as const

/**
 * A dark curtain over the picture, for the moments when the camera jumps to another part of the forest: making that
 * part takes a moment in which nothing moves. While it is there it also takes every click and tap.
 */
export class Veil {
  readonly root = el('div', { class: 'veil', 'aria-hidden': 'true', hidden: '' })
  private fading: Animation | null = null

  /** The picture goes dark. Done when nothing of it is left to see. */
  close(): Promise<void> {
    show(this.root, true)
    return this.fade(1, FADE.close)
  }

  /** The picture comes back. */
  async open(): Promise<void> {
    if (this.root.hidden) return
    const mine = this.fade(0, FADE.open)
    const { fading } = this
    await mine
    // It may have been closed again meanwhile.
    if (this.fading === fading) show(this.root, false)
  }

  /**
   * From as dark as it is now, so that a curtain that turns back halfway does not jump. Not a timer: while the forest
   * is made, time passes without a picture, and the curtain would be gone before anybody saw it move.
   */
  private fade(to: number, seconds: number): Promise<void> {
    const from = Number(getComputedStyle(this.root).opacity)
    this.fading?.cancel()
    this.fading = this.root.animate({ opacity: [from, to] }, { duration: seconds * 1000, easing: 'ease-in-out', fill: 'forwards' })
    const done = (): void => undefined
    // An animation that was cut short is as good as finished for whoever waited for it.
    return this.fading.finished.then(done, done)
  }
}
