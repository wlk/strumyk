/** Who listens, and where to. */
export interface Listener { readonly x: number; readonly z: number; /** Looks along -z turned left by this angle, radians. */ readonly yaw: number }

/** Where a sound comes from: metres, and radians from +x to +z. */
export interface Origin {
  readonly distance: number
  readonly angle: number
  /** How loud it is close by. */
  readonly loudness: number
  /** It moves past, and is on the other side when it ends. */
  readonly passes?: boolean
}

/** From here on a sound gets softer, metres. */
const FULL = 7
/** Air and leaves take the high notes away: hertz that are left, times metres. */
const DULL = 190_000
const HIGHEST = 11_000
/** How far to one side a sound may be, 0..1: with headphones, nothing comes from one ear only. */
const WIDTH = 0.8

/** Plays finished samples as if they came from somewhere in the forest. Returns when they are over, seconds of the audio clock. */
export const playFrom = (context: BaseAudioContext, buffer: AudioBuffer, { distance, angle, loudness, passes }: Origin, yaw: number, destination: AudioNode): number => {
  const [source, filter, gain, side] = [context.createBufferSource(), context.createBiquadFilter(), context.createGain(), context.createStereoPanner()]
  source.buffer = buffer
  filter.type = 'lowpass'
  filter.frequency.value = Math.min(HIGHEST, DULL / Math.max(1, distance))
  filter.Q.value = 0.4
  gain.gain.value = loudness / Math.max(1, distance / FULL)
  // The right hand of somebody who looks along (-sin yaw, -cos yaw) points to (cos yaw, -sin yaw).
  const pan = WIDTH * (Math.cos(angle) * Math.cos(yaw) - Math.sin(angle) * Math.sin(yaw))
  const ends = context.currentTime + buffer.duration
  side.pan.value = pan
  if (passes) {
    side.pan.setValueAtTime(pan, context.currentTime)
    side.pan.linearRampToValueAtTime(-pan, ends)
  }
  source.connect(filter).connect(gain).connect(side).connect(destination)
  source.start()
  return ends
}
