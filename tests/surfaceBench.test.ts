import { afterEach, describe, expect, it, vi } from 'vitest'
import { SurfaceBench, type SurfaceAnswer, type SurfaceHand } from '../src/render/surfaceBench'
import type { SurfaceOrder, SurfacePixels } from '../src/render/surfacePixels'

const ORDER: SurfaceOrder = { sizes: { textureSize: 8, reliefSize: 4 }, folder: 'https://forest.test/textures/' }
const made = (n: number): SurfacePixels => ({ albedo: new Uint8Array([n]), relief: new Uint8Array([n]) })
const byThePage = (n: number) => vi.fn(() => Promise.resolve(made(n)))

/** A worker that waits until it is told how its work ends. */
const handOf = () => {
  const orders: SurfaceOrder[] = []
  const hand: SurfaceHand = { onmessage: null, onerror: null, postMessage: (order: SurfaceOrder) => { orders.push(order) }, terminate: vi.fn() }
  return {
    hand, orders,
    answer: (data: SurfaceAnswer): void => hand.onmessage?.({ data } as MessageEvent),
    breakDown: (message = ''): void => hand.onerror?.({ message } as ErrorEvent),
  }
}

afterEach(() => { vi.restoreAllMocks() })

describe('the pictures of all surfaces', () => {
  it('are unpacked by a worker, which is gone as soon as they are there', async () => {
    const { hand, orders, answer } = handOf()
    const here = byThePage(0)
    const pixels = new SurfaceBench(() => hand).unpack(ORDER, here)
    expect(orders).toEqual([ORDER])
    expect(hand.terminate).not.toHaveBeenCalled()
    const delivery = made(7)
    answer({ pixels: delivery })
    await expect(pixels).resolves.toBe(delivery)
    expect(hand.terminate).toHaveBeenCalledTimes(1)
    expect(here).not.toHaveBeenCalled()
  })

  it('can wait for the order: the worker is there long before anybody knows the size', () => {
    const { hand, orders } = handOf()
    const open = vi.fn(() => hand)
    const bench = new SurfaceBench(open)
    expect(open).toHaveBeenCalledTimes(1)
    expect(orders).toEqual([])
    void bench.unpack(ORDER, byThePage(0))
    expect(orders).toEqual([ORDER])
  })

  it('are unpacked by the page itself where there is no worker', async () => {
    const here = byThePage(1)
    await expect(new SurfaceBench(() => null).unpack(ORDER, here)).resolves.toEqual(made(1))
    expect(here).toHaveBeenCalledWith(ORDER)
  })

  it.each([
    ['breaks down', ({ breakDown }: ReturnType<typeof handOf>) => breakDown()],
    ['cannot read the pictures', ({ answer }: ReturnType<typeof handOf>) => answer({ trouble: 'no picture' })],
  ])('come from the page itself if the worker %s', async (_, end) => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const worker = handOf()
    const pixels = new SurfaceBench(() => worker.hand).unpack(ORDER, byThePage(2))
    end(worker)
    await expect(pixels).resolves.toEqual(made(2))
    expect(worker.hand.terminate).toHaveBeenCalledTimes(1)
    expect(said).toHaveBeenCalledTimes(1)
  })

  it('come from the page itself if the worker broke down before the order: nobody would answer it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const worker = handOf()
    const bench = new SurfaceBench(() => worker.hand)
    worker.breakDown('no such file')
    await expect(bench.unpack(ORDER, byThePage(3))).resolves.toEqual(made(3))
  })

  it('fail with the reason if the page cannot have them either', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const worker = handOf()
    const pixels = new SurfaceBench(() => worker.hand).unpack(ORDER, () => Promise.reject(new Error('Texture mud.avif could not be loaded (404)')))
    worker.answer({ trouble: 'the same' })
    await expect(pixels).rejects.toThrow('mud.avif could not be loaded (404)')
  })
})
