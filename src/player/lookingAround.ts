import { clamp, turnBetween } from '../core/math'

/**
 * Whoever sits looks around with the head first. The chest goes along by this share of the way, and the hips stay on the seat. Neither gets
 * further than people do, and both take their time: radians, and radians per second.
 */
const TURNS = { chest: 0.5, chestMost: 0.7, headMost: 1.9, rate: 7 } as const

/** Where chest and head point, radians. */
export interface Turned { readonly chest: number; readonly head: number }

/** How far to the left of the hips somebody looks, radians: from one shoulder to the other a body turns past the front, wherever the camera goes. */
export class Aside {
  private turned: number | null = null

  get now(): number { return this.turned ?? 0 }
  forget(): void { this.turned = null }
  toward(hips: number, yaw: number, dt: number): number {
    const looks = turnBetween(hips, yaw)
    this.turned = this.turned === null ? looks : this.turned + clamp(looks - this.turned, -TURNS.rate * dt, TURNS.rate * dt)
    return this.turned
  }
}

/** How somebody turns to what they look at whose hips do not: on a seat, and for a moment after that. */
export class LookingAround {
  private readonly aside = new Aside()
  private chest: number | null = null

  /** `hips`: their direction on a seat, or null without one. `usual`: that of the chest of somebody who stands. Null for whoever turns as usual. */
  update(hips: number | null, yaw: number, usual: number, dt: number): Turned | null {
    const most = TURNS.rate * dt
    if (hips === null) return this.back(yaw, usual, most)
    const aside = this.aside.toward(hips, yaw, dt)
    const chest = hips + clamp(aside * TURNS.chest, -TURNS.chestMost, TURNS.chestMost)
    this.chest = toward(this.chest ?? usual, chest, most)
    return { chest: this.chest, head: hips + clamp(aside, -TURNS.headMost, TURNS.headMost) }
  }

  private back(yaw: number, usual: number, most: number): Turned | null {
    this.aside.forget()
    if (this.chest === null) return null
    const chest = toward(this.chest, usual, most)
    this.chest = turnBetween(chest, usual) === 0 ? null : chest
    return { chest, head: yaw }
  }
}

/** The shorter way round. */
const toward = (now: number, wanted: number, most: number): number => {
  const off = turnBetween(now, wanted)
  return Math.abs(off) <= most ? wanted : now + Math.sign(off) * most
}
