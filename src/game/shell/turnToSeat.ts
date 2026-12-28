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

/** The way of the view in one direction: all of it, what was given of it, how far the player has turned on their own, and the most of that toward the end. Radians. */
interface Way { readonly whole: number; readonly given: number; readonly own: number; readonly most: number }
interface Turn { readonly seat: Seat; readonly begun: number; readonly seconds: number; readonly yaw: Way; readonly pitch: Way; readonly seen: Pick<Looking, 'yaw' | 'pitch'> }

const wayOf = (whole: number): Way => ({ whole, given: 0, own: 0, most: 0 })
const begin = (seat: Seat, now: number, { yaw, pitch }: Looking): Turn => {
  const way = turnBetween(yaw, seat.yaw)
  const turns = Math.abs(way) > TURN.from ? way : 0
  return { seat, begun: now, seconds: TURN.seconds + Math.abs(turns) * TURN.perRadian, yaw: wayOf(turns), pitch: wayOf(pitch < LIFT.below ? LIFT.to - pitch : 0), seen: { yaw, pitch } }
}

/**
 * The same way when the player has turned by `own` since the last picture, and `done` 0..1 of it should be over. Many turn round themselves
 * when they sit down: that counts, or they would end where they began. Nobody is held back who looks the other way, or back again.
 */
const goOn = ({ whole, given, own: before, most: farthest }: Way, own: number, done: number): Way => {
  const ahead = Math.sign(whole)
  const most = Math.max(farthest, (before + own) * ahead)
  return { whole, own: before + own, most, given: given + ahead * Math.max(0, (whole * done - given) * ahead - most) }
}

/** Whoever sits down has the seat behind them. The view turns with the body, softly and once, and goes wherever the player looks meanwhile. */
export class TurnToSeat {
  private turn: Turn | null = null

  /** Once for every picture. `now`: the time in the forest that it shows, seconds. */
  update(seat: Seat | null, now: number, looking: Looking): void {
    if (!seat) { this.turn = null; return }
    const turn = this.turn?.seat === seat ? this.turn : begin(seat, now, looking)
    const done = smoothstep(0, turn.seconds, now - turn.begun)
    const yaw = goOn(turn.yaw, turnBetween(turn.seen.yaw, looking.yaw), done)
    const pitch = goOn(turn.pitch, looking.pitch - turn.seen.pitch, done)
    if (yaw.given !== turn.yaw.given || pitch.given !== turn.pitch.given) looking.look(yaw.given - turn.yaw.given, pitch.given - turn.pitch.given)
    this.turn = { ...turn, yaw, pitch, seen: { yaw: looking.yaw, pitch: looking.pitch } }
  }
}
