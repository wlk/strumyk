import type { TrackKind } from '../world/animalTracks'

type Point = readonly [outward: number, ahead: number]
/**
 * A part of a foot: round at both ends, and as wide as it has to be between them. Metres from the middle of the print. `deep`: how far
 * it goes in, compared with the rest of the foot.
 */
interface Part { readonly from: Point; readonly to: Point; readonly radius: readonly [number, number]; readonly deep: number }

/**
 * The outward half of the foot of a grown animal, as wide as mud makes it: the other half is its mirror image. `longer`: how much
 * further the outer half reaches ahead than the inner one, which is how trackers tell left from right.
 */
interface Foot { readonly parts: readonly Part[]; readonly longer: number }

export const FEET: Readonly<Record<TrackKind, Foot>> = {
  boar: {
    longer: 0.004,
    parts: [
      { from: [0.0165, -0.013], to: [0.0125, 0.021], radius: [0.013, 0.0085], deep: 1 },
      // The dew claws: further apart than the hoof is wide. No other animal here leaves them at every step.
      { from: [0.029, -0.042], to: [0.041, -0.051], radius: [0.0065, 0.0045], deep: 0.6 },
    ],
  },
  deer: { longer: 0.003, parts: [{ from: [0.0105, -0.012], to: [0.008, 0.0195], radius: [0.0085, 0.004], deep: 1 }] },
  fox: {
    longer: 0,
    parts: [
      // Two toes ahead, one at each side, the pad, and claws.
      { from: [0.0072, 0.011], to: [0.0068, 0.018], radius: [0.0055, 0.0045], deep: 1 },
      { from: [0.0155, -0.002], to: [0.0148, 0.005], radius: [0.005, 0.0042], deep: 1 },
      { from: [0.001, -0.0125], to: [0.0062, -0.0195], radius: [0.0055, 0.005], deep: 0.9 },
      { from: [0.0064, 0.0265], to: [0.0061, 0.03], radius: [0.0016, 0.0011], deep: 0.8 },
      { from: [0.0162, 0.0125], to: [0.0158, 0.0155], radius: [0.0015, 0.001], deep: 0.8 },
    ],
  },
}

/** Mud that was pressed out of the way stands around a foot. This far away from it the ground is as it was, metres. */
export const RIM = 0.03

/** How far from the middle of its print a grown animal changes the ground, metres. */
export const reachOf = (kind: TrackKind): number =>
  Math.max(...FEET[kind].parts.flatMap(({ from, to, radius }) => [[from, radius[0]], [to, radius[1]]] as const).map(([[a, b], r]) => Math.hypot(a, Math.abs(b) + FEET[kind].longer) + r)) + RIM
