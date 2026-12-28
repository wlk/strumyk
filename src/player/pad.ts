import { clamp } from '../core/math'
import { leadsAhead, steer, type Steering } from './touchStick'

/** Named after the places on an Xbox controller. The grips are the two levers on the back of a Steam Controller. */
export type PadButton =
  | 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'view' | 'menu' | 'stick' | 'rightStick' | 'up' | 'down' | 'left' | 'right' | 'leftGrip' | 'rightGrip'

/** Away from the middle: 1 at the rim, x to the right, y down, as browsers report it. */
export interface Way { readonly x: number; readonly y: number }
export const NO_WAY: Way = Object.freeze({ x: 0, y: 0 })

/** Everything that fingers do on a controller at one moment, whatever kind it is. */
export interface PadState {
  readonly move: Way
  readonly look: Way
  /** How far a finger has rolled the view since the last time, in radii of its touch pad. */
  readonly swipe: Way
  /** 0..1. When they count as pulled is decided in `PadControls`. */
  readonly triggers: { readonly lt: number; readonly rt: number }
  readonly pressed: ReadonlySet<PadButton>
}
export const NO_PAD: PadState = Object.freeze({ move: NO_WAY, look: NO_WAY, swipe: NO_WAY, triggers: Object.freeze({ lt: 0, rt: 0 }), pressed: new Set<PadButton>() })

/** Shares of the way of a stick. Worn ones do not come back to the middle; walking needs more room for that than looking. */
const REST = { walk: 0.2, look: 0.13 } as const
/** Radians per second with the stick at the rim. The curve leaves room for small corrections near the middle. */
const LOOK = { yaw: 2.8, pitch: 1.9, curve: 2 } as const

export const pullOf = ({ x, y }: Way): number => Math.hypot(x, y)

/** The left stick. Running has a button of its own: unlike a thumb on glass, a stick cannot be pulled beyond its rim. */
export const padSteer = ({ x, y }: Way, wantsRun: boolean): Steering => {
  const steering = steer(x, y, 1, REST.walk)
  const pull = pullOf({ x, y })
  if (wantsRun && pull > REST.walk && leadsAhead(x, y)) return { forward: -y / pull, right: x / pull, slow: false, run: true }
  return steering.run ? { ...steering, run: false } : steering
}

/** The right stick without its rest, and finer near the middle. */
export const eased = (way: Way): Way => {
  const pull = pullOf(way)
  const size = clamp((pull - REST.look) / (1 - REST.look), 0, 1)
  if (size === 0) return NO_WAY
  const share = size ** LOOK.curve / pull
  return { x: way.x * share, y: way.y * share }
}

/** How fast the view turns with the right stick, radians per second. Left and up are positive, as for yaw and pitch. */
export const lookRate = (way: Way): { readonly yaw: number; readonly pitch: number } => {
  const { x, y } = eased(way)
  return { yaw: -x * LOOK.yaw, pitch: -y * LOOK.pitch }
}

/** Which controller it is: the one of Steam, or any that the browser knows by itself. */
export type PadKind = 'standard' | 'steam'

/** A stick or a trigger this far from its rest is held by somebody. Less may be a worn one on the table. Shares of the whole way. */
export const MEANT = 0.5
const isUsed = ({ move, look, swipe, triggers: { lt, rt }, pressed }: PadState): boolean =>
  pressed.size > 0 || pullOf(swipe) > 0 || Math.max(pullOf(move), pullOf(look), lt, rt) > MEANT

/** Seconds. Steam shows its controller a second time, as one of the others, and that one lets go a little later. */
const MIRRORED = 1

/** Which controller the player holds, when there are several: the one that was used last. */
export class InHand {
  private held: PadKind | null = null
  /** Seconds since a Steam Controller was used. */
  private steamRests = 0

  /** Null without any controller. */
  get kind(): PadKind | null { return this.held }

  /** All that are there now, `seconds` after the last time. */
  see(steam: readonly PadState[], standard: readonly PadState[], seconds: number): void {
    const steamUsed = steam.some(isUsed)
    this.steamRests = steamUsed || steam.length === 0 ? 0 : this.steamRests + seconds
    if (steam.length === 0) this.held = standard.length === 0 ? null : 'standard'
    else if (steamUsed || standard.length === 0) this.held = 'steam'
    else if (this.steamRests > MIRRORED && standard.some(isUsed)) this.held = 'standard'
    else this.held ??= 'steam'
  }
}

const further = (a: Way, b: Way): Way => (pullOf(b) > pullOf(a) ? b : a)

/** All controllers together are one. So nothing happens twice when a program such as Steam shows the same one a second time. */
export const mergePads = (pads: readonly PadState[]): PadState => pads.reduce((all, one) => ({
  move: further(all.move, one.move), look: further(all.look, one.look), swipe: further(all.swipe, one.swipe),
  triggers: { lt: Math.max(all.triggers.lt, one.triggers.lt), rt: Math.max(all.triggers.rt, one.triggers.rt) },
  pressed: new Set([...all.pressed, ...one.pressed]),
}), NO_PAD)
