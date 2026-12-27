import { clamp, clamp01, lerp } from '../../core/math'
import type { Sole } from '../../player/soles'

/** Half the length and half the width of what goes through the leaves, metres: an oval, seen from above. */
export interface Print { readonly long: number; readonly wide: number }
export const BOOT_SOLE: Print = { long: 0.15, wide: 0.055 }
/** A boot that went further than this in one picture did not walk there, metres. */
export const JUMP = 0.9
/** Leaves hang together, so a boot also moves those beside it, the more the faster it is: metres, and more for each m/s. */
const AROUND = { least: 0.05, perSpeed: 0.025, most: 0.15 } as const
/** Slower than this a boot only presses: m/s along the ground, and down. */
const GENTLE = { along: 0.35, down: 0.25 } as const
/** A boot that sinks at least this much for each metre of its way steps on leaves; a flatter one sweeps them along. */
const TREADS = 0.3
/** What a leaf gets of the speed with which a boot runs into it. Every leaf has its own share between the two. */
const SWEPT = { along: [0.25, 0.85], aside: [0.08, 0.42], up: [0.14, 0.5], lifted: 1.2, least: 0.45 } as const
/** The same for a boot that comes down beside it. */
const SQUEEZED = { aside: [0.6, 1.6], up: [0.6, 1.8] } as const
/** Things fall much faster than a boot comes down, but leaves only get out of their way so fast, m/s. */
const MOST = { along: 9, down: 2.6 } as const
/** A few leaves fly much higher than the others. */
const FLIERS = { share: 0.1, higher: 1.5 } as const
/** At the rim of what a boot moves there is only this much of its force. */
const RIM = 0.35
/** Wet leaves stick to each other. */
const STICKY = 0.28

/** Different numbers from one, all 0..1. */
const another = (roll: number, n: number): number => (roll * (61 + n * 38)) % 1
const share = ([least, most]: readonly [number, number], roll: number): number => lerp(least, most, roll)

/**
 * The way of a boot, or of a thing, during one picture, and what it does to a leaf on it. Results are fields, because
 * thousands of leaves are asked for in every picture.
 */
export class Sweep {
  /** Where the leaf meets it: whether right below, how low the boot comes there, and how far out the leaf is, 0..1. */
  isBelow = false
  bottom = 0
  private out = 0
  /** Unit vector away from the boot. */
  private asideX = 0
  private asideZ = 0
  /** The speed that the leaf gets, m/s. */
  x = 0
  y = 0
  z = 0
  /** Whether the boot is fast enough to move leaves, and whether it steps on those below it. */
  pushes = false
  treads = true
  /** Everything that it can touch, metres. */
  readonly box = { x0: 0, x1: 0, z0: 0, z1: 0 }

  private readonly from = { x: 0, y: 0, z: 0 }
  private rise = 0
  /** Direction of the toes and of the right side. */
  private toesX = 0
  private toesZ = -1
  /** Way during the picture along both, and half the size of what the boot moves. */
  private wayU = 0
  private wayV = 0
  private long = 1
  private wide = 1
  private print = BOOT_SOLE
  /** Metres per second. */
  private speedX = 0
  private speedZ = 0
  private speed = 0
  private climbs = 0

  /** It went from one place to the other in `dt` seconds. */
  begin(from: Sole, to: Sole, dt: number, print: Print): void {
    this.print = print
    this.from.x = from.x
    this.from.y = from.y
    this.from.z = from.z
    const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z]
    this.rise = dy
    this.toesX = -Math.sin(to.yaw)
    this.toesZ = -Math.cos(to.yaw)
    this.wayU = dx * this.toesX + dz * this.toesZ
    this.wayV = -dx * this.toesZ + dz * this.toesX
    const fast = Math.max(1, Math.hypot(dx, dz) / dt / MOST.along)
    this.speedX = dx / dt / fast
    this.speedZ = dz / dt / fast
    this.speed = Math.hypot(this.speedX, this.speedZ)
    this.climbs = Math.max(-MOST.down, dy / dt)
    this.pushes = this.speed > GENTLE.along || this.climbs < -GENTLE.down
    this.treads = this.speed < GENTLE.along || -this.climbs > TREADS * this.speed
    const around = Math.min(AROUND.most, AROUND.least + AROUND.perSpeed * Math.hypot(this.speed, this.climbs))
    this.long = print.long + around
    this.wide = print.wide + around
    this.box.x0 = Math.min(from.x, to.x) - this.long
    this.box.x1 = Math.max(from.x, to.x) + this.long
    this.box.z0 = Math.min(from.z, to.z) - this.long
    this.box.z1 = Math.max(from.z, to.z) + this.long
  }

  /** Whether the boot reaches a leaf at this place, and where. */
  meets(x: number, z: number): boolean {
    const { from, toesX, toesZ, wayU, wayV, long, wide } = this
    const [rx, rz] = [x - from.x, z - from.z]
    const u = rx * toesX + rz * toesZ
    const v = -rx * toesZ + rz * toesX
    // In a space where the oval around the boot is a circle of radius 1.
    const [pu, pv, mu, mv] = [u / long, v / wide, wayU / long, wayV / wide]
    const mm = mu * mu + mv * mv
    const pm = pu * mu + pv * mv
    const pp = pu * pu + pv * pv
    const nearest = mm > 1e-9 ? clamp01(pm / mm) : 1
    const out = pp - 2 * nearest * pm + nearest * nearest * mm
    if (out >= 1) return false
    const half = mm > 1e-9 ? Math.sqrt(Math.max(0, pm * pm - mm * (pp - 1))) / mm : 1
    this.bottom = from.y + this.rise * (this.rise < 0 ? Math.min(1, nearest + half) : Math.max(0, nearest - half))
    this.out = Math.sqrt(out)
    this.measure(u - nearest * wayU, v - nearest * wayV)
    return true
  }

  /** The way out from the middle line of the oval. */
  private measure(u: number, v: number): void {
    const { long, wide } = this.print
    this.isBelow = (u / long) ** 2 + (v / wide) ** 2 < 1
    const middle = Math.max(0, long - wide)
    const past = u - clamp(u, -middle, middle)
    const l = Math.hypot(past, v)
    const [outU, outV] = l > 1e-4 ? [past / l, v / l] : [0, 1]
    this.asideX = outU * this.toesX - outV * this.toesZ
    this.asideZ = outU * this.toesZ + outV * this.toesX
  }

  /** The speed that the boot gives to the leaf it has just met. The same leaf always gets the same share of it. */
  push(roll: number, wetness: number): void {
    const { speed, climbs, asideX, asideZ } = this
    const force = lerp(1, RIM, this.out * this.out) * (1 - STICKY * wetness)
    const sinks = Math.max(0, -climbs)
    const [a, b, c] = [another(roll, 1), another(roll, 2), another(roll, 3)]
    const along = share(SWEPT.along, a)
    const aside = speed * share(SWEPT.aside, b) + sinks * share(SQUEEZED.aside, b)
    const up = speed > GENTLE.along ? SWEPT.least + speed * share(SWEPT.up, c) + Math.max(0, climbs) * SWEPT.lifted : 0
    const higher = another(roll, 4) < FLIERS.share ? FLIERS.higher : 1
    this.x = (this.speedX * along + asideX * aside) * force
    this.z = (this.speedZ * along + asideZ * aside) * force
    this.y = (up + sinks * share(SQUEEZED.up, c)) * force * higher
  }

  /** Sideways off a boot that stands there. */
  shed(speed: number): void {
    this.x = this.asideX * speed
    this.y = 0
    this.z = this.asideZ * speed
  }
}
