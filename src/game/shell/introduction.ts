import { STEP } from '../../physics/physicsWorld'
import type { PadKind } from '../../player/pad'
import type { MoveIntent } from '../../player/player'

/** Seconds. Somebody who walks on at once still notices that there is something to read. The other one is enough to read all of it once. */
const STAYS = { atLeast: 1.5, atMost: 15 } as const
/** Seconds. The button that began the walk is easily pressed twice. */
const TWICE = 0.5
/** Radians. A thumb that rests on a touch pad turns the view as well, but never this far. */
const LOOKED_AROUND = 0.15

/** The picture of a controller with the names of its buttons: `PadChart`. */
export interface Chart {
  show(kind: PadKind): void
  hide(): void
}

/**
 * Says what the buttons of a controller do when somebody begins to walk with it, once for every kind of controller and visit.
 * Nobody has to close it: it goes with the first thing that the player does in the forest, with whatever device.
 */
export class Introduction {
  /** The controllers that need no more explanation. */
  private readonly given = new Set<PadKind>()
  /** What is on the screen. */
  private shown: PadKind | null = null
  /** Seconds since it came. */
  private age = 0
  /** The player has pressed a button meanwhile. */
  private used = false
  /** Where the player looked when it could go for the first time. */
  private from = { yaw: 0, pitch: 0 }

  constructor(private readonly chart: Chart) {}

  /** May be called again and again. */
  give(kind: PadKind): void {
    if (this.given.has(kind)) return
    this.given.add(kind)
    this.shown = kind
    this.age = 0
    this.used = false
    this.chart.show(kind)
  }

  /** One fixed step in the forest. `inHand`: the controller that the player can use. */
  step({ forward, right, jump, crouch, yaw }: MoveIntent, pitch: number, inHand: PadKind | null): void {
    if (this.shown === null) return
    if (this.shown !== inHand) return this.cover()
    this.age += STEP
    if (jump) this.acted()
    if (this.age < STAYS.atLeast) {
      this.from = { yaw, pitch }
      return
    }
    const turned = Math.hypot(yaw - this.from.yaw, pitch - this.from.pitch)
    if (this.used || forward !== 0 || right !== 0 || crouch || turned > LOOKED_AROUND || this.age > STAYS.atMost) this.end()
  }

  /** The player has used something, such as the thing in the hand or the backpack. */
  acted(): void { if (this.age > TWICE) this.used = true }

  /** Something else is more important now, such as a panel. What nobody could read yet is still to come. */
  cover(): void {
    if (this.shown === null) return
    if (this.age < STAYS.atLeast) this.given.delete(this.shown)
    this.end()
  }

  private end(): void {
    this.shown = null
    this.chart.hide()
  }
}
