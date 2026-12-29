import { unpackSurfaces, type SurfaceOrder, type SurfacePixels } from './surfacePixels'

/** What a worker says in the end: the pixels, or why there are none. */
export type SurfaceAnswer = { readonly pixels: SurfacePixels } | { readonly trouble: string }
/** What is needed of a worker. */
export type SurfaceHand = Pick<Worker, 'postMessage' | 'terminate'> & {
  onmessage: ((event: MessageEvent<SurfaceAnswer>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

const hire = (): SurfaceHand | null => (typeof Worker === 'undefined' ? null : new Worker(new URL('./surfaceWorker.ts', import.meta.url), { type: 'module' }))

/**
 * Where the surfaces are loaded and unpacked, on another core and once for each bench. While the forest grows the page stands still for
 * seconds, and all of this is done meanwhile. But a worker only begins while the page is free: so the bench is set up long before the order.
 */
export class SurfaceBench {
  private readonly hand: SurfaceHand | null
  private readonly work: Promise<SurfacePixels>

  /** `open` gives null where there are no workers, as in the tests. */
  constructor(open: () => SurfaceHand | null = hire) {
    const hand = open()
    this.hand = hand
    this.work = new Promise((resolve, reject) => {
      if (!hand) return
      hand.onmessage = ({ data }) => { if ('pixels' in data) resolve(data.pixels); else reject(new Error(data.trouble)) }
      hand.onerror = ({ message }) => reject(new Error(message || 'the worker did not start'))
    })
    // Browsers would complain that nobody listens yet.
    this.work.catch(() => undefined)
  }

  /** If the worker cannot do it, the page does. It stands still for longer then, or tells better what is wrong. */
  async unpack(order: SurfaceOrder, here = unpackSurfaces): Promise<SurfacePixels> {
    const { hand } = this
    if (!hand) return here(order)
    try {
      hand.postMessage(order)
      return await this.work
    } catch (error) {
      console.warn('The surfaces are unpacked by the page itself:', error)
      return await here(order)
    } finally {
      hand.terminate()
    }
  }
}
