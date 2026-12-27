import * as THREE from 'three'
import { clamp, ease } from '../../core/math'
import { FRONT, HIND, Limb, type Bends } from './limb'
import type { MammalShape, Moment } from './poses'
import type { Puppet } from './puppet'
import { legJoints, LEGS } from './quadruped'
import type { Joint, Point } from './shells'
import { leaping, Stride, type Motion } from './stride'

/** The foot follows the swing of its leg by this share: heel first, toes last. Lifted, it hangs down by so many radians. */
const FOOT = { roll: 0.5, hang: 0.85 } as const
/**
 * A leg on the ground is never asked for more than this share of its reach, and the body never sinks below this share of its height.
 * A foot in the air counts for this part of its way after leaving the ground and before landing.
 */
const WITHIN = { reach: 0.985, lowest: 0.5, leaving: 0.25, landing: 0.4 } as const
/** Most that the back arches and hollows, radians, and how much of a turn of the way it takes on sideways. */
const BACK = { arched: 0.4, hollow: -0.15, bends: 0.8 } as const
/** The tail follows the body late, and its tip follows its root: per second, and radians per radian that the body tips. */
const TAIL = { follow: 11, swing: 0.8 } as const
/**
 * A shoulder blade is not fixed to the ribs: it glides along with its leg, and much of the reach of a front leg comes
 * from there. By this share of the way from the shoulder to the foot, and never further than this part of the leg.
 */
const SHOULDER = { follows: 0.22, most: 0.075 } as const
/** The joints of the body that the gait holds above the feet. */
const CARRIED = ['root', 'chest'] as const
/** How fast legs are given up for sitting and taken back, per second; below this share feet are forgotten. */
const SITTING = { change: 6, gone: 0.02 } as const

interface Leg {
  readonly names: readonly [string, string, string, string]
  readonly isFront: boolean
  /** Its top joint, seen from the joint of the body that carries it. */
  readonly top: THREE.Vector3
  readonly limb: Limb
  /** How high its lowest joint is above the sole. */
  readonly sole: number
  /** How far its lowest joint is to the right of its top joint. */
  readonly side: number
}

const vector = ([x, y, z = 0]: Point): THREE.Vector3 => new THREE.Vector3(x, y, z)

/**
 * Carries a body on four legs: the stride says where the feet are, and here hips and shoulders are held above them and
 * every leg is bent until its foot is there. So feet stand still on the ground, whatever the body does.
 */
export class Gait {
  /** How much the body is carried by its gait, and how far from walking to leaping, 0..1. */
  go = 0
  haste = 0
  /** How far the front of the body is tipped up, radians. Known after `plant`. */
  front = 0
  /** How far the way turns to the left during half a step, radians. */
  bend = 0
  /** Bends of the middle and the tip of the tail, radians. */
  readonly tail: [number, number] = [0, 0]
  private readonly stride: Stride
  private readonly legs: readonly Leg[]
  private readonly rump: THREE.Vector3
  private readonly chestFromRump: THREE.Vector3
  /** Distances along the body: from hips to shoulders, from the rump to the hips, from the chest to the shoulders. */
  private readonly long: number
  private readonly hipsAhead: number
  private readonly shouldersAhead: number
  private standing = 1
  /** What the stride is told, written anew for every picture. */
  private readonly motion: Motion = { dt: 0, action: 'stand', speed: 0, height: 1, along: 0, aside: 0, turn: 0 }
  /** How far the shoulder of the leg that was asked for last has moved toward its foot. */
  private slid = 0
  private readonly bends: Bends = { top: 0, middle: 0, lower: 0 }
  private readonly euler = new THREE.Euler()
  private readonly turned = new THREE.Quaternion()
  private readonly rumpTurn = new THREE.Quaternion()
  private readonly chestTurn = new THREE.Quaternion()
  private readonly back = new THREE.Quaternion()
  private readonly rumpAt = new THREE.Vector3()
  private readonly chestAt = new THREE.Vector3()
  private readonly topAt = new THREE.Vector3()
  private readonly reach = new THREE.Vector3()

  constructor(joints: readonly Joint[], private readonly shape: MammalShape, seed: number) {
    const at = (name: string): Point => joints.find((joint) => joint.name === name)!.at
    this.rump = vector(at('rump'))
    this.chestFromRump = vector(at('chest')).sub(this.rump)
    this.legs = LEGS.map((leg) => {
      const names = legJoints(leg)
      const points = names.map(at) as [Point, Point, Point, Point]
      const isFront = leg.startsWith('front')
      return {
        names, isFront, top: vector(points[0]).sub(vector(at(isFront ? 'chest' : 'rump'))), limb: new Limb(points, isFront ? FRONT : HIND),
        sole: points[3][1], side: (points[3][2] ?? 0) - (points[0][2] ?? 0),
      }
    })
    const [shoulders, hips] = [at(legJoints('frontRight')[0])[0], at(legJoints('hindRight')[0])[0]]
    this.long = shoulders - hips
    this.hipsAhead = hips - this.rump.x
    this.shouldersAhead = shoulders - at('chest')[0]
    this.stride = new Stride({
      leg: shape.leg, stride: shape.stride, seed, leap: shape.leap > 0 ? leaping(...shape.bound) : null,
      homes: LEGS.map((leg) => { const [x, , z = 0] = at(legJoints(leg)[3]); return [x, z] as const }),
      tops: LEGS.map((leg, n) => {
        const [top, , , low] = legJoints(leg).map(at)
        return [top![0] - low![0], top![1] - low![1], this.legs[n]!.limb.reach + (this.legs[n]!.isFront ? SHOULDER.most * shape.leg : 0)] as const
      }),
    })
  }

  /** Moves the feet on, and holds the body as its gait asks for. Call it when the pose of somebody at rest is set. */
  carry(puppet: Puppet, { dt, action, speed, step, size }: Moment): void {
    const { stride, shape, motion } = this
    motion.dt = dt
    motion.action = action
    motion.speed = speed
    motion.height = shape.leg * size[1]
    motion.along = step.along / size[0]
    motion.aside = step.aside / size[2]
    motion.turn = step.turn
    stride.advance(motion)
    const { go, haste } = stride
    this.go = go
    this.haste = haste
    this.bend = stride.bend
    // Only who leaps leaves the ground with its whole body, and nobody leaps off a trunk.
    const leap = action === 'climb' ? 0 : Math.max(0, haste * 2 - 1)
    const rise = shape.leap * shape.leg * stride.flight * leap
    const arch = clamp(shape.spine * stride.gather, BACK.hollow, BACK.arched) * leap
    const [hips, shoulders] = [stride.hip + rise, stride.shoulder + rise]
    // An arched back would push the shoulders down: the whole body tips up by as much.
    const pitch = (shoulders - hips + arch * this.shouldersAhead) / this.long
    this.front = pitch - arch
    this.tail[0] += (-(pitch - arch * 0.5) * TAIL.swing - this.tail[0]) * ease(TAIL.follow, dt)
    this.tail[1] += (this.tail[0] - this.tail[1]) * ease(TAIL.follow, dt)
    if (go < 1e-3) return
    puppet.lift += (hips - pitch * this.hipsAhead - puppet.lift) * go
    puppet.mix('root', go, pitch)
    // Into a bend the front of the body goes first.
    puppet.mix('chest', go, -arch, stride.bend * BACK.bends)
  }

  /** Puts the feet where the stride has them. Call it when rump and chest have been told their bends: the legs hang on them. */
  plant(puppet: Puppet, { dt, action }: Moment): void {
    this.standing += ((action === 'sit' ? 0 : 1) - this.standing) * ease(SITTING.change, dt)
    if (this.standing < SITTING.gone) {
      this.stride.stand()
      return
    }
    this.frames(puppet)
    this.lowerOntoFeet(puppet)
    this.frames(puppet)
    for (let n = 0; n < this.legs.length; n++) this.place(puppet, this.legs[n]!, n)
    // Feet and body move smoothly by themselves while it goes: followed softly, the legs would come after their own feet.
    puppet.snap = this.go
    for (const joint of CARRIED) puppet.keepUp(joint, this.go)
    for (const { names } of this.legs) for (const joint of names) puppet.keepUp(joint, this.go)
  }

  /** Where rump and chest are and how they are turned, as the joints were told. */
  private frames(puppet: Puppet): void {
    const { turned, rumpTurn, chestTurn, euler } = this
    rumpTurn.setFromEuler(puppet.told('root', euler)).multiply(turned.setFromEuler(puppet.told('rump', euler)))
    chestTurn.copy(rumpTurn).multiply(turned.setFromEuler(puppet.told('chest', euler)))
    this.rumpAt.set(this.rump.x, this.rump.y + puppet.lift, this.rump.z)
    this.chestAt.copy(this.chestFromRump).applyQuaternion(rumpTurn).add(this.rumpAt)
  }

  /** Where the top joint of a leg is, the shoulder already moved toward its foot. */
  private topOf({ top, isFront }: Leg, n: number): THREE.Vector3 {
    const at = this.topAt.copy(top).applyQuaternion(isFront ? this.chestTurn : this.rumpTurn).add(isFront ? this.chestAt : this.rumpAt)
    const most = SHOULDER.most * this.shape.leg
    this.slid = isFront ? clamp((this.stride.feet[n]!.x - at.x) * SHOULDER.follows, -most, most) : 0
    at.x += this.slid
    return at
  }

  /** How far the top of a leg is above where it can still reach a place on the ground. */
  private tooHigh({ limb, sole, side }: Leg, top: THREE.Vector3, x: number, z: number): number {
    const most = limb.reach * WITHIN.reach
    return top.y - sole - Math.sqrt(Math.max(most * most - (x - top.x) ** 2 - (z - top.z - side) ** 2, (most * WITHIN.lowest) ** 2))
  }

  /** No leg is longer than it is: hips and shoulders come down until every foot on the ground is within reach. */
  private lowerOntoFeet(puppet: Puppet): void {
    let [hips, shoulders] = [0, 0]
    for (let n = 0; n < this.legs.length; n++) {
      const [leg, foot] = [this.legs[n]!, this.stride.feet[n]!]
      const top = this.topOf(leg, n)
      // In the air a foot may be out of reach. But the body rises only gradually from the place it left, and is down in time for the place where it lands.
      const needs = foot.air === 0 ? this.tooHigh(leg, top, foot.x, foot.z) : Math.max(
        this.tooHigh(leg, top, foot.fromX, foot.fromZ) * Math.max(0, 1 - foot.air / WITHIN.leaving),
        this.tooHigh(leg, top, foot.toX, foot.toZ) * Math.max(0, (foot.air - 1) / WITHIN.landing + 1),
      )
      if (leg.isFront) shoulders = Math.max(shoulders, needs)
      else hips = Math.max(hips, needs)
    }
    if (hips === 0 && shoulders === 0) return
    const tip = -(shoulders - hips) / this.long
    this.front += tip
    const { x: roll, y: turn, z: pitch } = puppet.told('root', this.euler)
    puppet.bend('root', pitch + tip, turn, roll)
    puppet.lift -= hips + tip * this.hipsAhead
  }

  /** Bends one leg until its foot is where the stride has it. */
  private place(puppet: Puppet, leg: Leg, n: number): void {
    const { bends, reach, back, standing } = this
    const { names, limb, sole, side, isFront } = leg
    const foot = this.stride.feet[n]!
    const turn = isFront ? this.chestTurn : this.rumpTurn
    const top = this.topOf(leg, n)
    if (isFront) puppet.slide(names[0], this.slid * standing)
    const lifted = foot.air > 0 ? Math.sin(Math.PI * foot.air) : 0
    const tilt = FOOT.roll * Math.atan2(foot.x - top.x, top.y) * (1 - lifted) - FOOT.hang * lifted
    // From the top joint to the lowest one, as the part of the body sees it that carries the leg.
    reach.set(foot.x - sole * Math.sin(tilt), foot.y + sole * Math.cos(tilt), foot.z).sub(top).applyQuaternion(back.copy(turn).invert())
    const down = -Math.sqrt(Math.max(reach.y * reach.y + reach.z * reach.z - side * side, 1e-8))
    const roll = Math.atan2(reach.z, reach.y) - Math.atan2(side, down)
    limb.solve(reach.x, down, lifted, bends)
    // How far the part of the body is tipped up that carries the leg: the sole has to lie flat whatever is above it.
    const tipped = Math.asin(clamp(reach.set(1, 0, 0).applyQuaternion(turn).y, -1, 1))
    puppet.mix(names[0], standing, bends.top, 0, Math.atan2(Math.sin(roll), Math.cos(roll)))
    puppet.mix(names[1], standing, bends.middle)
    puppet.mix(names[2], standing, bends.lower)
    puppet.mix(names[3], standing, tilt - tipped - bends.top - bends.middle - bends.lower)
  }
}
