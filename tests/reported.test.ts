import { describe, expect, it } from 'vitest'
import { Once, Queue } from '../src/core/queue'

describe('what waits until somebody asks', () => {
  it('is handed over as a whole, and then the queue is empty', () => {
    const queue = new Queue<number>()
    for (const n of [3, 1, 3]) queue.add(n)
    expect(queue.take()).toEqual([3, 1, 3])
    expect(queue.take()).toEqual([])
  })

  it('or only once each', () => {
    const touched = new Once<number>()
    for (const n of [3, 1, 3]) touched.add(n)
    expect(touched.take()).toEqual([3, 1])
    expect(touched.take()).toEqual([])
    touched.add(3)
    expect(touched.take()).toEqual([3])
  })
})
