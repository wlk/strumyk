import type { Vec3 } from '../../core/math'
import { SEATS, startle } from '../../sim/jackdaws'
import { Clock, every, NOTICE_SECONDS } from './clock'
import type { Stage, System } from './stage'

/** Birds were startled. */
export interface FlushEvent { readonly type: 'flush'; readonly position: Vec3 }

/** The jackdaws on the tower. They stay up as long as anybody is near, and fly up for whoever comes first. */
export class Flock implements System {
  private since: number | null = null
  private readonly isDue = every(NOTICE_SECONDS)

  constructor(private readonly stage: Stage) {}

  /** When they flew up, by the clock of this walk, or null while they sit on the tower. */
  get up(): number | null { return this.since }
  /** They flew up this many seconds ago, or sit on the tower: told by somebody who was here before. */
  wereUp(seconds: number | null): void { this.since = seconds === null ? null : this.stage.get(Clock).time - seconds }

  step(): void {
    if (!this.isDue()) return
    const { stage: { player, companions }, since: before } = this
    const { time: now } = this.stage.get(Clock)
    const scares = [player.feet, ...companions.all.map(({ now: { feet } }) => feet)].map((feet) => startle(before, feet, now))
    this.since = scares.find((time) => time !== null) ?? null
    if (before === null && this.since !== null) this.stage.events.add({ type: 'flush', position: SEATS[0]! })
  }
}
