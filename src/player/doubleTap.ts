/** Two presses this close together belong to each other, milliseconds. */
const QUICK = 300

/** A key that is tapped twice and then held. */
export class DoubleTap {
  private last = -Infinity
  private held = false

  /** True from the second quick press until the key is let go. */
  get active(): boolean { return this.held }

  press(time: number): void {
    this.held = time - this.last < QUICK
    this.last = time
  }

  release(): void { this.held = false }
}
