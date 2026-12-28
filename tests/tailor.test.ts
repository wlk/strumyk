import { describe, expect, it, vi } from 'vitest'
import { IN_THE_PHOTOS } from '../src/player/clothing'
import { GARMENTS, JOINTS, sew, type Garment, type Numbers } from '../src/render/patterns'
import { Tailor, type Bench, type Order } from '../src/render/tailor'
import { isReady, Lasting } from '../src/render/wardrobe'

/** A worker that waits until it is told to work. */
const benchOf = () => {
  const orders: Order[] = []
  const bench: Bench = { onmessage: null, onerror: null, postMessage: (order: Order) => { orders.push(order) }, terminate: vi.fn() }
  const deliver = (garment: Garment, numbers: Numbers): void => bench.onmessage?.({ data: { garment, numbers } } as MessageEvent)
  return { bench, orders, deliver, breakDown: () => bench.onerror?.({ message: 'gone' } as ErrorEvent) }
}

describe('clothes that are made beside the walk', () => {
  it('are ordered once, however often somebody asks, and are there when they come', () => {
    const { bench, orders, deliver } = benchOf()
    const open = vi.fn(() => bench)
    const collar = new Lasting('collar', new Tailor(open))
    for (let picture = 0; picture < 5; picture++) expect(collar.order()).toBe(true)
    expect(open).toHaveBeenCalledTimes(1)
    expect(orders).toEqual(['collar'])
    expect(collar.isMade).toBe(false)
    const numbers = sew('collar')
    deliver('collar', numbers)
    expect(collar.isMade).toBe(true)
    expect(collar.whole.getAttribute('position').array).toBe(numbers.position)
  })

  it('start no worker as long as nobody changes', () => {
    const open = vi.fn(() => null)
    expect(new Lasting('collar', new Tailor(open)).isMade).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })

  it('stay the same if they were needed before they came: others wear them already', () => {
    const { bench, deliver } = benchOf()
    const collar = new Lasting('collar', new Tailor(() => bench))
    collar.order()
    const worn = collar.whole
    deliver('collar', sew('collar'))
    expect(collar.whole).toBe(worn)
  })

  it('are made in the walk itself when the worker breaks down, or nobody would ever change again', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { bench, breakDown } = benchOf()
    const collar = new Lasting('collar', new Tailor(() => bench))
    expect(collar.order()).toBe(true)
    breakDown()
    expect(collar.order()).toBe(false)
    expect(collar.isMade).toBe(false)
    expect(collar.whole.getAttribute('position').count).toBeGreaterThan(100)
    expect(bench.terminate).toHaveBeenCalledTimes(1)
    expect(said).toHaveBeenCalledTimes(1)
    said.mockRestore()
  })

  it('are complete in the end where there is no worker, one garment for each call', () => {
    let calls = 1
    while (!isReady(IN_THE_PHOTOS, true, false) && calls < 40) calls++
    expect(calls).toBeGreaterThan(8)
    expect(calls).toBeLessThan(GARMENTS.length + 1)
    expect(isReady(IN_THE_PHOTOS, false, true)).toBe(true)
  })
})

describe('the numbers of a garment', () => {
  it.each(GARMENTS)('fit together: %s', (garment) => {
    const { position, normal, cloth, open, detail, bones, shares, index } = sew(garment)
    const count = position.length / 3
    expect(count).toBeGreaterThan(100)
    expect([normal.length, cloth.length, open.length, bones.length, shares.length]).toEqual([count * 3, count, count, count * 4, count * 4])
    if (detail) expect(detail.length).toBe(count * 4)
    expect(index.reduce((most, i) => Math.max(most, i), 0)).toBeLessThan(count)
    expect(bones.reduce((most, i) => Math.max(most, i), 0)).toBeLessThan(JOINTS.length)
    // Each of them is handed over to the walk as a whole: two views of one buffer could not be.
    const buffers = [position, normal, cloth, open, bones, shares, index, ...(detail ? [detail] : [])].map(({ buffer }) => buffer)
    expect(new Set(buffers).size).toBe(buffers.length)
    for (const values of [position, normal, open, shares]) expect(values.every(Number.isFinite)).toBe(true)
  })
})
