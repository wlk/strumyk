import type { Garment, Numbers } from './patterns'

export type Order = Garment
export interface Delivery { readonly garment: Garment; readonly numbers: Numbers }
/** What is needed of a worker. */
export type Bench = Pick<Worker, 'postMessage' | 'terminate'> & {
  onmessage: ((event: MessageEvent<Delivery>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

/**
 * Has clothes made on another core while the walk goes on: a jacket takes longer than several pictures, and whoever changes the
 * season would see the forest stop. The worker is started with the first order.
 */
export class Tailor {
  private bench: Bench | null = null
  private isClosed = false
  private readonly orders = new Map<Garment, (numbers: Numbers) => void>()

  /** `open` gives null where there are no workers, as in the tests. */
  constructor(private readonly open: () => Bench | null) {}

  /** True if the garment will come. False if nobody works here: whoever wants it has to make it themselves. */
  order(garment: Garment, deliver: (numbers: Numbers) => void): boolean {
    const bench = this.openBench()
    if (!bench) return false
    if (!this.orders.has(garment)) bench.postMessage(garment satisfies Order)
    this.orders.set(garment, deliver)
    return true
  }

  private openBench(): Bench | null {
    if (this.bench || this.isClosed) return this.bench
    this.bench = this.open()
    this.isClosed = !this.bench
    if (!this.bench) return null
    this.bench.onmessage = ({ data: { garment, numbers } }) => {
      this.orders.get(garment)?.(numbers)
      this.orders.delete(garment)
    }
    // For instance when a new version of the game was published during a walk, and the file of the worker is gone.
    this.bench.onerror = ({ message }) => {
      console.error(`Clothes are made in the walk itself from now on: ${message || 'the worker did not start'}`)
      this.bench?.terminate()
      this.bench = null
      this.isClosed = true
      this.orders.clear()
    }
    return this.bench
  }
}
