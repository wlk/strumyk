import { lerp, smoothstep, turnBetween } from '../../core/math'
import type { FlightPose } from '../flyover/flight'
import type { Gaze } from '../ownPosture'
import { cameraOn, wayTo, type Perch } from './spot'

/** From this far above the eyes the camera sees the whole figure from outside, metres. Until then it sees what everybody sees of themselves: a body without a head. */
const OUTSIDE = 0.36
/** So whoever looks down at their lap is made to look up to this angle first, radians: the one takes the place of the other outside of the picture. */
const LAP = -0.35
/** From this share of the way on the view turns down to them. */
const TURNS_DOWN = 0.1

/** The camera on its way between the eyes of somebody and its place above them, `share` 0..1. `turned`: how far it has swung around them. */
export const cameraBetween = ({ eye, yaw, pitch }: Gaze, spot: Perch, turned: number, share: number): FlightPose => {
  const at = wayTo(eye, cameraOn(spot, turned), share)
  const lifted = lerp(pitch, Math.max(pitch, LAP), smoothstep(0, OUTSIDE, at.y - eye.y))
  return {
    ...at,
    yaw: yaw + turnBetween(yaw, spot.yaw + turned) * smoothstep(0, 1, share),
    pitch: lerp(lifted, -spot.tilt, smoothstep(TURNS_DOWN, 1, share)),
  }
}

/** The camera has left the head: whoever sits there is seen from outside. */
export const isOutside = (camera: { readonly y: number }, eye: { readonly y: number }): boolean => camera.y - eye.y > OUTSIDE

/** Radians per second, on average between two turning points. */
const DRIFT = 0.028
const eased = (share: number): number => (1 - Math.cos(Math.PI * share)) / 2

/** How far the camera has swung around the player after so many seconds up there: slowly to one side, and then from side to side. */
export const drift = ({ left, right }: Perch['room'], seconds: number): number => {
  // First to where there is more room.
  const [first, other] = right >= left ? [right, -left] : [-left, right]
  const [out, across] = [Math.abs(first) / DRIFT, (left + right) / DRIFT]
  if (across === 0) return 0
  if (seconds < out) return first * eased(seconds / out)
  const since = (seconds - out) % (2 * across)
  return lerp(first, other, eased(since / across))
}
