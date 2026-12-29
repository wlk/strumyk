import type { SurfaceAnswer } from './surfaceBench'
import { tryDrawing, unpackSurfaces, type SurfaceOrder } from './surfacePixels'

const answer = (message: SurfaceAnswer, transfer: ArrayBuffer[] = []): void => self.postMessage(message, { transfer })

// If it does not work here, the order will tell.
const isReady = tryDrawing().catch(() => undefined)

/** Runs beside the game: unpacks all surfaces once, and hands their pixels over without copying them. */
self.addEventListener('message', ({ data }: MessageEvent<SurfaceOrder>) => {
  isReady.then(() => unpackSurfaces(data)).then(
    (pixels) => answer({ pixels }, [pixels.albedo.buffer, pixels.relief.buffer]),
    (error: unknown) => answer({ trouble: String(error) }),
  )
})
