import { DROP } from '../spatter'

const G = -DROP.gravity
/** Frogs take off at about this angle, radians. */
const TAKE_OFF = 0.72
/** What is too high for a leap is reached as well as it can be: it always comes down by this share of its length at least. */
const LEAST_DROP = 0.15

/** The flight of a frog. `up` and `ahead` are the speed with which it leaves the ground, m/s. */
export interface Leap { readonly seconds: number; readonly up: number; readonly ahead: number }

/** A leap over so many metres that ends `rise` metres higher than it began. */
export const leapOver = (metres: number, rise: number, angle = TAKE_OFF): Leap => {
  const steep = Math.tan(angle)
  const ahead = metres * Math.sqrt(G / (2 * Math.max(metres * LEAST_DROP, metres * steep - rise)))
  return { seconds: metres / ahead, up: ahead * steep, ahead }
}

/** Metres above the place where it began. */
export const heightIn = ({ up }: Leap, seconds: number): number => up * seconds - (G * seconds * seconds) / 2
/** How far the nose points up on its way, radians. */
export const pitchIn = ({ up, ahead }: Leap, seconds: number): number => Math.atan2(up - G * seconds, ahead)
