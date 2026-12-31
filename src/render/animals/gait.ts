import * as THREE from 'three'
import { clamp, ease, smoothstep } from '../../core/math'
import { Lie } from './footing'
import { FRONT, HIND, Limb, type Bends } from './limb'
import type { MammalShape, Moment } from './poses'
import type { Puppet } from './puppet'
import { legJoints, LEGS } from './quadruped'
import { vectorOf, type Joint, type Point } from './shells'
import { leaping, ON_HAUNCHES, Stride, type Foot, type Motion } from './stride'

/** The foot follows the swing of its leg by this share: heel first, toes last. Lifted, it hangs down by so many radians. Sideways it turns no further than `over`: on a steep hillside it stands on its edge. */
const FOOT = { roll: 0.5, hang: 0.85, over: 0.6 } as const
/**
 * A leg on the ground is never asked for more than this share of its reach, and the body never sinks below this share of its height.
 * A foot in the air counts for this part of its way after leaving the ground and before landing.
 */
const WITHIN = { reach: 0.985, lowest: 0.5, leaving: 0.25, landing: 0.4 } as const
/**
 * But no foot gets more of the body than this: hips and shoulders come down and go up by so many parts of the leg, and the back is tipped by so many
 * radians. On a forest floor nobody needs more. What is still out of reach then is not reached.
 */
const GIVES = { down: 0.34, up: 0.45, tip: 0.5 } as const
/** Nobody stands on a leg that is folded up further than this, compared to the shortest that it gets. The body goes up instead. */
const FOLDED = 1.3
/** A leg that has to get shorter than this part of its reach is tucked away as one that is lifted, all of it from the second share on: folded any further as it stands, its elbow would point up. */
const TUCKED = { from: 0.64, to: 0.46 } as const
/** The lowest joint of a leg stays at least this part of the folded leg below its top joint: above it the leg would turn over. */
const BELOW = 0.5
/** The body comes down for a foot that is about to be left behind this many seconds before, bit by bit, and looks ahead at these parts of that time. */
const FORESEEN = { seconds: 0.1, at: [0.25, 0.5, 0.75] } as const
/** Most that the back arches and hollows, radians, and how much of a turn of the way it takes on sideways. */
const BACK = { arched: 0.4, hollow: -0.15, bends: 0.8 } as const
/** The tail follows the body late, and its tip follows its root: per second, and radians per radian that the body tips. */
const TAIL = { follow: 11, swing: 0.8 } as const
/**
 * A shoulder blade is not fixed to the ribs: it glides along with its leg, and much of the reach of a front leg comes
 * from there. By this share of the way from the shoulder to the foot, and never further than this part of the leg.
 */
const SHOULDER = { follows: 0.22, most: 0.075 } as const
/**
 * On a slope neck and head take back these shares of what tips the body, so that the eyes stay level. Not while it feeds: there the ground is as
 * steep in front of its mouth as below its feet. `change`: from one to the other, per second.
 */
const LEVEL = { neck: 0.6, head: 0.25, change: 5 } as const
/** The mouth of somebody who feeds is at least so far ahead of its neck, in parts of the leg. */
const MOUTH = 0.4
/** The joints of the body that the gait holds above the feet. */
const CARRIED = ['root', 'chest'] as const
/** How fast legs are given up for sitting and taken back, per second; below this share feet are forgotten. */
const SITTING = { change: 6, gone: 0.02 } as const
/** With the mouth or the nose at the ground, however steep it is. */
const AT_THE_GROUND: ReadonlySet<Moment['action']> = new Set(['graze', 'sniff', 'dig', 'root', 'drink'])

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
  /** The ground below. */
  private readonly lie: Lie
  private feeding = 0
  /** Nobody has asked yet where its feet are. */
  private isNew = true
  private readonly legs: readonly Leg[]
  private readonly rump: THREE.Vector3
  private readonly chestFromRump: THREE.Vector3
  /** Distances along the body: from hips to shoulders, from the rump to the hips, from the chest to the shoulders. */
  private readonly long: number
  private readonly hipsAhead: number
  private readonly shouldersAhead: number
  /** Where the neck begins, and how far ahead of that the mouth is when it feeds. */
  private readonly neck: number
  private readonly mouth: number
  private readonly hang: readonly (readonly [ahead: number, above: number])[]
  private standing = 1
  /** What the stride is told, written anew for every picture. */
  private readonly motion: Motion = { dt: 0, action: 'stand', speed: 0, height: 1, along: 0, aside: 0, rise: 0, turn: 0, floor: () => 0 }
  /** How far the shoulder of the leg that was asked for last has moved toward its foot. */
  private slid = 0
  private readonly bends: Bends = { top: 0, middle: 0, lower: 0 }
  private readonly euler = new THREE.Euler()
  private readonly turned = new THREE.Quaternion()
  private readonly rumpTurn = new THREE.Quaternion()
  private readonly chestTurn = new THREE.Quaternion()
  private readonly above = new THREE.Quaternion()
  /** Turned to its side first, then as the ground lies. */
  private readonly footEuler = new THREE.Euler(0, 0, 0, 'YXZ')
  private readonly footTurn = new THREE.Quaternion()
  private readonly rumpAt = new THREE.Vector3()
  private readonly chestAt = new THREE.Vector3()
  private readonly topAt = new THREE.Vector3()
  private readonly reach = new THREE.Vector3()
  private readonly glide = new THREE.Vector3()
  private readonly ankle = new THREE.Vector3()
  private readonly forward = new THREE.Vector3()

  constructor(joints: readonly Joint[], private readonly shape: MammalShape, seed: number) {
    const at = (name: string): Point => joints.find((joint) => joint.name === name)!.at
    this.rump = vectorOf(at('rump'))
    this.chestFromRump = vectorOf(at('chest')).sub(this.rump)
    this.legs = LEGS.map((leg) => {
      const names = legJoints(leg)
      const points = names.map(at) as [Point, Point, Point, Point]
      const isFront = leg.startsWith('front')
      return {
        names, isFront, top: vectorOf(points[0]).sub(vectorOf(at(isFront ? 'chest' : 'rump'))), limb: new Limb(points, isFront ? FRONT : HIND),
        sole: points[3][1], side: (points[3][2] ?? 0) - (points[0][2] ?? 0),
      }
    })
    const [shoulders, hips] = [at(legJoints('frontRight')[0])[0], at(legJoints('hindRight')[0])[0]]
    this.long = shoulders - hips
    this.hipsAhead = hips - this.rump.x
    this.shouldersAhead = shoulders - at('chest')[0]
    const [frontSole, hindSole] = [at(legJoints('frontRight')[3]), at(legJoints('hindRight')[3])]
    this.lie = new Lie(frontSole[0], hindSole[0], frontSole[2] ?? 0, shape.leg, Math.min(...this.legs.map(({ limb }) => limb.reach - limb.folded)))
    this.stride = new Stride({
      leg: shape.leg, stride: shape.stride, seed, leap: shape.leap > 0 ? leaping(...shape.bound) : null,
      homes: LEGS.map((leg) => { const [x, , z = 0] = at(legJoints(leg)[3]); return [x, z] as const }),
      tops: LEGS.map((leg, n) => {
        const [top, , , low] = legJoints(leg).map(at)
        return { ahead: top![0] - low![0], high: top![1] - low![1], reach: this.legs[n]!.limb.reach, glides: this.legs[n]!.isFront ? SHOULDER.follows : 0 }
      }),
    }, this.lie)
    const [neck, throat, head] = [at('neck'), at('throat'), at('head')]
    const lowered = shape.feed[0] + shape.feed[1]
    const aheadOf = (from: Point, to: Point, pitch: number): number => (to[0] - from[0]) * Math.cos(pitch) - (to[1] - from[1]) * Math.sin(pitch)
    this.neck = neck[0]
    this.mouth = Math.max(MOUTH * shape.leg, aheadOf(neck, throat, lowered) + aheadOf(throat, head, lowered + shape.feed[2]))
    // Seen from the rump, on which the body tips.
    this.hang = LEGS.map((leg) => { const [x, y] = at(legJoints(leg)[0]); return [x - this.rump.x, y - this.rump.y] as const })
  }

  /** Moves the feet on, and holds the body as its gait asks for. Call it when the pose of somebody at rest is set. */
  carry(puppet: Puppet, moment: Moment): void {
    const { dt, action, speed, step, size, floor } = moment
    const { stride, shape, motion, lie } = this
    motion.dt = dt
    motion.action = action
    motion.speed = speed
    motion.height = shape.leg * size[1]
    motion.along = step.along / size[0]
    motion.aside = step.aside / size[2]
    motion.rise = step.rise / size[1]
    motion.turn = step.turn
    motion.floor = floor
    const isElsewhere = this.isNew || stride.isElsewhere(motion)
    this.isNew = false
    if (isElsewhere) lie.forget()
    lie.feel(floor, dt, this.standing)
    // Tipped, the back is shorter from above, and what hangs below it goes forward or back. The feet belong straight below it again: legs are plumb.
    const [sin, cos] = [Math.sin(lie.pitch), Math.cos(lie.pitch)]
    for (let n = 0; n < this.hang.length; n++) stride.shifts[n] = this.hang[n]![0] * (cos - 1) - this.hang[n]![1] * sin
    if (isElsewhere) {
      stride.stand(floor)
      motion.along = motion.aside = motion.rise = motion.turn = 0
    }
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
    if (go >= 1e-3) {
      puppet.lift += (hips - pitch * this.hipsAhead - puppet.lift) * go
      puppet.mix('root', go, pitch)
      // Into a bend the front of the body goes first.
      puppet.mix('chest', go, -arch, stride.bend * BACK.bends)
    }
    this.feeding += ((moment.tracks || AT_THE_GROUND.has(action) ? 1 : 0) - this.feeding) * ease(LEVEL.change, dt)
    puppet.lift += lie.lift(this.rump.x) + (this.rump.y + puppet.lift) * (lie.slant - 1) * (1 - this.standing)
    puppet.add('root', lie.pitch, lie.roll)
  }

  /** Neck and head on a slope. Call it when they have been told what to do. */
  level(puppet: Puppet): void {
    const { lie, feeding, neck, mouth } = this
    const raised = 1 - feeding
    // Down to the grass and no further: the back is not as steep as the ground, and is carried lower.
    const toGround = Math.atan(lie.ahead) - lie.pitch - lie.over(neck, 0) / mouth
    puppet.add('neck', -lie.pitch * LEVEL.neck * raised + toGround * feeding, -lie.roll * LEVEL.neck * raised)
    puppet.add('head', -lie.pitch * LEVEL.head * raised, -lie.roll * LEVEL.head * raised)
  }

  /** Puts the feet where the stride has them. Call it when rump and chest have been told their bends: the legs hang on them. */
  plant(puppet: Puppet, { dt, action, floor }: Moment): void {
    this.standing += ((ON_HAUNCHES.has(action) ? 0 : 1) - this.standing) * ease(SITTING.change, dt)
    if (this.standing < SITTING.gone) {
      this.stride.stand(floor)
      return
    }
    this.frames(puppet)
    this.holdOverFeet(puppet)
    this.frames(puppet)
    for (let n = 0; n < this.legs.length; n++) this.place(puppet, this.legs[n]!, n)
    // Feet and body move smoothly by themselves while it goes: followed softly, the legs would come after their own feet.
    puppet.snap = this.go
    for (const joint of CARRIED) puppet.keepUp(joint, this.go)
    const busy = action === 'dig' ? 1 : this.go
    for (const { names, isFront } of this.legs) for (const joint of names) puppet.keepUp(joint, isFront ? busy : this.go)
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
    // Along the ribs, which are not level on a slope.
    return isFront ? at.add(this.glide.set(this.slid, 0, 0).applyQuaternion(this.chestTurn)) : at
  }

  /** From the sole of a foot to its lowest joint, and into `footTurn` how it is turned: flat on the ground, however steep that is, but heel first and toes last. */
  private ankleOf({ sole }: Leg, top: THREE.Vector3, x: number, y: number, lifted: number, heading: number): THREE.Vector3 {
    const { lie, footEuler, footTurn } = this
    const tilt = FOOT.roll * Math.atan2(x - top.x, top.y - y) + Math.atan(lie.ahead)
    footTurn.setFromEuler(footEuler.set(-Math.atan(lie.right) * (1 - lifted), heading, tilt * (1 - lifted) - FOOT.hang * lifted))
    return this.ankle.set(0, sole, 0).applyQuaternion(footTurn)
  }

  /** How far the top of a leg is above where it can still reach a place on the ground. */
  private tooHigh(leg: Leg, top: THREE.Vector3, x: number, y: number, z: number): number {
    const most = leg.limb.reach * WITHIN.reach
    const ankle = this.ankleOf(leg, top, x, y, 0, 0)
    return top.y - y - ankle.y - Math.sqrt(Math.max(most * most - (x + ankle.x - top.x) ** 2 - (z + ankle.z - top.z - leg.side) ** 2, (most * WITHIN.lowest) ** 2))
  }

  /** How far the top of a leg is below where the leg has room between it and the foot. */
  private tooLow(leg: Leg, top: THREE.Vector3, x: number, y: number, z: number): number {
    const least = leg.limb.folded * FOLDED
    const ankle = this.ankleOf(leg, top, x, y, 0, 0)
    return y + ankle.y + Math.sqrt(Math.max(least * least - (x + ankle.x - top.x) ** 2 - (z + ankle.z - top.z - leg.side) ** 2, 0)) - top.y
  }

  /** How far the top of a leg has to come down for a foot on the ground, now or in a moment. */
  private willNeed(leg: Leg, top: THREE.Vector3, { x, y, z }: Foot, n: number): number {
    let needs = this.tooHigh(leg, top, x, y, z)
    for (const part of FORESEEN.at) {
      const back = this.stride.willTrail(n, FORESEEN.seconds * part)
      needs = Math.max(needs, (1 - part) * this.tooHigh(leg, top, x - back, y - back * this.lie.ahead, z))
    }
    return needs
  }

  /** No leg is longer than it is, or shorter than it folds: hips and shoulders come down until every foot on the ground is within reach, and go up until every leg has room. */
  private holdOverFeet(puppet: Puppet): void {
    let [hips, shoulders, hipsUp, shouldersUp] = [0, 0, 0, 0]
    for (let n = 0; n < this.legs.length; n++) {
      const [leg, foot] = [this.legs[n]!, this.stride.feet[n]!]
      const top = this.topOf(leg, n)
      // In the air a foot may be out of reach. But the body rises only gradually from the place it left, and is there in time for the place where it lands.
      const landing = Math.max(0, (foot.air - 1) / WITHIN.landing + 1)
      const needs = foot.air === 0 ? this.willNeed(leg, top, foot, n) : Math.max(
        this.tooHigh(leg, top, foot.fromX, foot.fromY, foot.fromZ) * Math.max(0, 1 - foot.air / WITHIN.leaving), this.tooHigh(leg, top, foot.toX, foot.toY, foot.toZ) * landing,
      )
      const room = foot.air === 0 ? this.tooLow(leg, top, foot.x, foot.y, foot.z) : this.tooLow(leg, top, foot.toX, foot.toY, foot.toZ) * landing
      if (leg.isFront) [shoulders, shouldersUp] = [Math.max(shoulders, needs), Math.max(shouldersUp, room)]
      else [hips, hipsUp] = [Math.max(hips, needs), Math.max(hipsUp, room)]
    }
    if (hips === 0 && shoulders === 0 && hipsUp === 0 && shouldersUp === 0) return
    const { leg } = this.shape
    // Somebody who sits down gives up its feet bit by bit.
    hips = clamp(hips - hipsUp, -GIVES.up * leg, GIVES.down * leg) * this.standing
    shoulders = clamp(shoulders - shouldersUp, -GIVES.up * leg, GIVES.down * leg) * this.standing
    const tip = clamp((hips - shoulders) / this.long, -GIVES.tip, GIVES.tip)
    this.front += tip
    const { x: roll, y: turn, z: pitch } = puppet.told('root', this.euler)
    puppet.bend('root', pitch + tip, turn, roll)
    puppet.lift -= hips + tip * this.hipsAhead
  }

  /** Bends one leg until its foot is where the stride has it. */
  private place(puppet: Puppet, leg: Leg, n: number): void {
    const { bends, reach, standing, turned, forward } = this
    const { names, limb, side, isFront } = leg
    const foot = this.stride.feet[n]!
    const turn = isFront ? this.chestTurn : this.rumpTurn
    const top = this.topOf(leg, n)
    if (isFront) puppet.slide(names[0], this.slid * standing)
    const lifted = foot.air > 0 ? Math.sin(Math.PI * foot.air) : 0
    // Toes point where the part of the body looks that carries the leg.
    forward.set(1, 0, 0).applyQuaternion(turn)
    const ankle = this.ankleOf(leg, top, foot.x, foot.y, lifted, Math.atan2(-forward.z, forward.x))
    // From the top joint to the lowest one, as that part of the body sees it.
    reach.set(foot.x, foot.y, foot.z).add(ankle).sub(top).applyQuaternion(turned.copy(turn).invert())
    reach.y = Math.min(reach.y, -limb.folded * BELOW)
    const down = -Math.sqrt(Math.max(reach.y * reach.y + reach.z * reach.z - side * side, 1e-8))
    const roll = Math.atan2(reach.z, reach.y) - Math.atan2(side, down)
    limb.solve(reach.x, down, Math.max(lifted, smoothstep(TUCKED.from, TUCKED.to, Math.hypot(reach.x, down) / limb.reach)), bends)
    puppet.mix(names[0], standing, bends.top, 0, Math.atan2(Math.sin(roll), Math.cos(roll)))
    puppet.mix(names[1], standing, bends.middle)
    puppet.mix(names[2], standing, bends.lower)
    // The last joint makes up for all that is above it: the sole lies as the ground does.
    const { euler } = this
    this.above.copy(turn).multiply(turned.setFromEuler(euler.set(roll, 0, bends.top + bends.middle + bends.lower))).invert().multiply(this.footTurn)
    euler.setFromQuaternion(this.above)
    puppet.mix(names[3], standing, euler.z, euler.y, clamp(euler.x, -FOOT.over, FOOT.over))
  }
}
