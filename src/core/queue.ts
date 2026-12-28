/** What was reported since somebody last asked. It is filled many times a step: it grows in place and changes hands as a whole. */
export class Queue<T> {
  private waiting: T[] = []

  add(item: T): void { this.waiting.push(item) }

  take(): readonly T[] {
    const taken = this.waiting
    this.waiting = []
    return taken
  }
}
