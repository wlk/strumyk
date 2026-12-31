import { clamp } from '../../core/math'
import type { Floor, Lie } from './footing'

/**
 * How far the ground below a foot may be from the slope on which the body is carried, in parts of the leg. Between the `easy` ones a foot goes where
 * its step leads. Beyond them it looks for better ground nearby. Where there is none it is held at the `most`: over a hole it hangs in the air. It
 * used to go down as deep as the hole was, and the whole body went after it and stayed there, folded up, for as long as the animal rested.
 * `strained`: a foot that has got so far off while the body went on is lifted before its time. `cleared`: what is no higher than that is stepped over.
 */
const OFF = { easy: { below: 0.12, above: 0.24 }, most: { below: 0.36, above: 0.42 }, strained: { below: 0.5, above: 0.55, aside: 0.5 }, cleared: 0.7 } as const
/** Under the body, this part of its way to the side further in, is the first place where a foot looks for better ground. */
const INWARD = 0.8
/** Where it looks: so far ahead, in parts of the leg, and so much of its way to the side further in. The first one is where the step leads. */
const NEARBY = [[0, 0], [0, INWARD], [-0.22, 0], [0.22, 0], [-0.22, INWARD], [0.22, INWARD], [-0.42, 0.3], [0.42, 0.3], [0, -0.7]] as const
/** To go so much further, in parts of the leg, is as bad as to stand one part of the leg too low or too high. */
const FURTHER = 3

/** Where a foot can stand near a place, all in units of the body. */
export class Footholds {
  /** How far from the place that was looked at last the best one is, ahead and to the right, and how high a sole is there. */
  ahead = 0
  right = 0
  height = 0

  constructor(private readonly leg: number, private readonly lie: Pick<Lie, 'at'>) {}

  /** Height of a sole there: that of the ground, as far as a leg can follow it. */
  heightAt(floor: Floor, x: number, z: number): number { return this.held(floor(x, z), this.lie.at(x, z)) }

  /** How high a foot in the air has to be there at least, to get over what is on its way. */
  clearanceAt(floor: Floor, x: number, z: number): number { return Math.min(floor(x, z), this.lie.at(x, z) + OFF.cleared * this.leg) }

  private held(ground: number, slope: number): number { return clamp(ground, slope - OFF.most.below * this.leg, slope + OFF.most.above * this.leg) }

  /** Whether a foot that stands there can no longer be reached as a leg should: too deep, too high, or too far from its own side of the body, as in a sharp turn. */
  isStrained({ x, y, z }: { readonly x: number; readonly y: number; readonly z: number }, side: number): boolean {
    const off = (y - this.lie.at(x, z)) / this.leg
    return off < -OFF.strained.below || off > OFF.strained.above || Math.abs(z - side) > OFF.strained.aside * this.leg + INWARD * Math.abs(side)
  }

  /** Looks around a place, and nowhere else if the ground is good there. */
  look(floor: Floor, x: number, z: number): void {
    let least = Infinity
    for (const [ahead, inward] of NEARBY) {
      const dx = ahead * this.leg
      const dz = -inward * z
      const ground = floor(x + dx, z + dz)
      const slope = this.lie.at(x + dx, z + dz)
      const off = (ground - slope) / this.leg
      const wrong = Math.max(0, -off - OFF.easy.below, off - OFF.easy.above)
      const cost = wrong + Math.hypot(dx, dz) / (this.leg * FURTHER)
      if (cost < least) {
        least = cost
        this.ahead = dx
        this.right = dz
        this.height = this.held(ground, slope)
      }
      // The others are further away.
      if (wrong === 0) return
    }
  }
}
