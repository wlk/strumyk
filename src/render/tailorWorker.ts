import { sew } from './patterns'
import type { Delivery, Order } from './tailor'

/** Runs beside the game: makes what it is asked for, one after the other, and hands the numbers over without copying them. */
self.addEventListener('message', ({ data: garment }: MessageEvent<Order>) => {
  const numbers = sew(garment)
  const delivery: Delivery = { garment, numbers }
  self.postMessage(delivery, { transfer: Object.values(numbers).flatMap((values) => (values ? [values.buffer as ArrayBuffer] : [])) })
})
