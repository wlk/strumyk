import * as THREE from 'three'
import { ease } from '../../core/math'
import type { Animal } from '../../sim/fauna/route'
import type { Puppet } from './puppet'
import { legJoints, TAIL } from './quadruped'

/** Joints that are bent for what somebody does on the spot: trunk and neck, the arms of those that sit up, and the tail. */
const JOINTS = ['root', 'chest', 'neck', 'throat', 'head', ...legJoints('frontRight'), ...legJoints('frontLeft'), ...TAIL] as const
/** Pitch and turn of every joint, and after all of them how far the body is lifted. */
const VALUES = JOINTS.length * 2 + 1
/**
 * How fast one posture becomes the next, per second, for legs of one metre. Small ones are quicker: to the power of `size` of their legs. A head goes
 * up at once when somebody is heard.
 */
const CHANGE = { usual: 5.6, alarmed: 11, size: -0.34 } as const
/** How fast small movements begin and end, per second. */
const STIRS = 7

/** What moves the head quickly while the body stays as it is, or keeps it low on the way. */
export const STIRRING = ['graze', 'feed', 'sniff', 'dig', 'root', 'drink', 'groom', 'sit', 'tracks'] as const
export type Stirring = (typeof STIRRING)[number]

/**
 * How one animal holds itself. What it is told to do at rest may change from one picture to the next, a body cannot: it goes over from one posture to
 * the other as a body with a weight does, slowly at first and slowly at the end. A deer had its head at the ground within a tenth of a second before.
 */
export class Posture {
  private readonly at = new Float32Array(VALUES)
  private readonly speeds = new Float32Array(VALUES)
  private readonly shares: Record<Stirring, number> = { graze: 0, feed: 0, sniff: 0, dig: 0, root: 0, drink: 0, groom: 0, sit: 0, tracks: 0 }
  private readonly euler = new THREE.Euler()
  private readonly size: number
  private isNew = true

  /** `leg`: height of the hips, metres. */
  constructor(leg: number) { this.size = leg ** CHANGE.size }

  /** How much there is of a small movement at the moment, 0..1. */
  of(stirring: Stirring): number { return this.shares[stirring] }

  /** Call it when the posture of the moment is set, and before anything is added to it that moves by itself. */
  settle(puppet: Puppet, action: Animal['action'], tracks: boolean, dt: number): void {
    const soft = ease(STIRS, dt)
    for (const stirring of STIRRING) this.shares[stirring] += ((stirring === action || (tracks && stirring === 'tracks') ? 1 : 0) - this.shares[stirring]) * soft
    const rate = (action === 'watch' ? CHANGE.alarmed : CHANGE.usual) * this.size
    const kept = this.isNew ? 0 : Math.exp(-rate * dt)
    this.isNew = false
    JOINTS.forEach((joint, n) => {
      const { y: turn, z: pitch } = puppet.told(joint, this.euler)
      puppet.bend(joint, this.follow(n * 2, pitch, rate, kept, dt), this.follow(n * 2 + 1, turn, rate, kept, dt))
    })
    puppet.lift = this.follow(VALUES - 1, puppet.lift, rate, kept, dt)
  }

  /** Pulled to `goal` by a spring that never swings beyond it, as `pulled` in `core/math`, but without a new object for every joint of every picture. */
  private follow(n: number, goal: number, rate: number, kept: number, dt: number): number {
    const { at, speeds } = this
    const off = at[n]! - goal
    const drift = speeds[n]! + rate * off
    const left = (off + drift * dt) * kept
    speeds[n] = drift * kept - rate * left
    return (at[n] = goal + left)
  }
}
