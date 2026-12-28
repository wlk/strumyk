import { smoothstep, turnBetween } from '../../core/math'
import type { Seat } from '../../player/sitting'

/** Whatever the player looks around with. */
export interface Looking {
  readonly yaw: number
  readonly pitch: number
  /** Turn by this, radians. */
  look(dYaw: number, dPitch: number): void
}

/** Whoever has to turn further than `from`, radians, takes the view along: in so many seconds, and more of them for a longer way. */
const TURN = { from: 1.2, seconds: 0.5, perRadian: 0.28 } as const
/** They have looked down at the seat. Now they see what is ahead of them: a view that is lower than the first angle comes up to the second one, radians. */
const LIFT = { below: -0.3, to: -0.12 } as const

interface Turn { readonly seat: Seat; readonly begun: number; readonly seconds: number; readonly yaw: number; readonly pitch: number; readonly done: number }

const begin = (seat: Seat, now: number, { yaw, pitch }: Looking): Turn => {
  const way = turnBetween(yaw, seat.yaw)
  const turns = Math.abs(way) > TURN.from ? way : 0
  return { seat, begun: now, seconds: TURN.seconds + Math.abs(turns) * TURN.perRadian, yaw: turns, pitch: pitch < LIFT.below ? LIFT.to - pitch : 0, done: 0 }
}

/** Whoever sits down has the seat behind them. The view turns with the body, softly and once, and goes wherever the player looks meanwhile. */
export class TurnToSeat {
  private turn: Turn | null = null

  /** Once for every picture. `now`: the time in the forest that it shows, seconds. */
  update(seat: Seat | null, now: number, looking: Looking): void {
    if (!seat) { this.turn = null; return }
    const turn = this.turn?.seat === seat ? this.turn : begin(seat, now, looking)
    const done = smoothstep(0, turn.seconds, now - turn.begun)
    if (done > turn.done) looking.look(turn.yaw * (done - turn.done), turn.pitch * (done - turn.done))
    this.turn = { ...turn, done }
  }
}
