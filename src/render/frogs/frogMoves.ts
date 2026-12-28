import { ease, smoothstep } from '../../core/math'
import type { Frog, FrogDoing } from '../../sim/frogs/frog'
import { SWIM } from '../../sim/frogs/habits'
import type { FrogFigure } from './frogFigure'
import { STANCES } from './frogPoses'

/** How fast the body follows, per second: in a leap, in a stroke, when it folds its legs on land, and while it hangs in the water. */
const FOLLOW = { quick: 42, stroke: 30, folds: 14, calm: 8 } as const
/** Parts of a stroke: until then the legs are spread, then closed; so long it glides, and draws them in for the rest. */
const STROKE = { spread: 0.14, closed: 0.34, glides: 0.6 } as const
/** Seconds of one stroke on the way down and on the way up. */
const DIVING = 0.62
const RISING = 1.15
/** The legs push while the frog gets faster: so much later than the swimming itself begins, in strokes. */
const PUSHES_AT = 0.2
/** In a leap onto land it draws in its legs between these parts of the way. */
const LANDS = [0.4, 0.8] as const
/** The throat, in parts of its full size: at rest, how many times per second it swells and how far, and how far more when it calls: a moor frog and one with sacs. */
const THROAT = { rests: 0.82, rate: 2.3, breathes: 0.18, calls: 0.65, helps: 0.3 } as const
/** Notes in a call per second, for whatever swells with them. */
const NOTES = 5
const LOOKS_AROUND = 0.22

const stroke = (figure: FrogFigure, strokes: number, much: number): void => {
  const q = strokes - Math.floor(strokes)
  const { drawn, spread, closed } = STANCES
  if (q < STROKE.spread) figure.toward(drawn, spread, q / STROKE.spread, much)
  else if (q < STROKE.closed) figure.toward(spread, closed, (q - STROKE.spread) / (STROKE.closed - STROKE.spread), much)
  else figure.toward(closed, drawn, smoothstep(STROKE.glides, 1, q), much)
}
/** The first moment after a leap or a push: legs still stretched out behind it. */
const GLIDE_FIRST = STROKE.closed

/** What the body does while the frog does something. */
const MOVES: Readonly<Record<FrogDoing, (figure: FrogFigure, frog: Frog, dt: number) => void>> = {
  // Some sit upright, some are pressed to the ground.
  sits: (figure, { self }, dt) => figure.toward(STANCES.sit, STANCES.crouch, self.seed, ease(FOLLOW.folds, dt)),
  leaps: (figure, _frog, dt) => figure.toward(STANCES.leap, STANCES.leap, 0, ease(FOLLOW.quick, dt)),
  dives: (figure, { since }, dt) => stroke(figure, GLIDE_FIRST + since / DIVING, ease(FOLLOW.stroke, dt)),
  hides: () => {},
  rises: (figure, { since, share }, dt) => (share > 0.7 ? figure.toward(STANCES.float, STANCES.float, 0, ease(FOLLOW.calm, dt)) : stroke(figure, since / RISING, ease(FOLLOW.stroke, dt))),
  floats: (figure, _frog, dt) => figure.toward(STANCES.float, STANCES.float, 0, ease(FOLLOW.calm, dt)),
  swims: (figure, { since }, dt) => stroke(figure, since / SWIM.stroke + 1 - PUSHES_AT, ease(FOLLOW.stroke, dt)),
  climbs: (figure, { share }, dt) => figure.toward(STANCES.leap, STANCES.land, smoothstep(...LANDS, share), ease(FOLLOW.quick, dt)),
}

/** `time`: seconds of its own clock. */
export const moveFrog = (figure: FrogFigure, frog: Frog, time: number, dt: number): void => {
  MOVES[frog.doing](figure, frog, dt)
  const { calling, look, self: { seed }, doing } = frog
  // The throat pumps for a while, then it rests.
  const pumps = smoothstep(-0.2, 0.5, Math.sin(time * 0.55 + seed * 20))
  const note = 0.5 - 0.5 * Math.cos(2 * Math.PI * NOTES * time)
  const swells = smoothstep(0, 0.12, calling) * (0.7 + 0.3 * note)
  const isGreen = look === 'waterFrog'
  figure.throat = THROAT.rests + THROAT.breathes * pumps * (0.5 - 0.5 * Math.cos(2 * Math.PI * THROAT.rate * time)) + (isGreen ? THROAT.helps : THROAT.calls) * swells
  figure.sacs = isGreen ? swells : 0
  figure.headTurn = doing === 'sits' ? LOOKS_AROUND * Math.sin(time * 0.23 + seed * 40) * smoothstep(0.3, 0.6, Math.sin(time * 0.11 + seed * 9)) : 0
  figure.settle()
}
