import { clamp, length, lerp, levelLength, smoothstep, vec3, type Vec3 } from '../core/math'
import { between, type Random } from '../core/random'

/** How drops fall: m/s², and the share of their speed that the air takes per second. The picture moves them by the same numbers. */
export const DROP = { gravity: -9.8, drag: 0.12 } as const

/** Something that goes into the water. */
export interface Plunge {
  /** Where it breaks the surface. */
  readonly position: Vec3
  /** Its speed at that moment, m/s. */
  readonly velocity: Vec3
  /** About its radius, metres. */
  readonly size: number
  /** Water below it, metres. */
  readonly depth: number
}

/** A drop as it leaves the water: metres and m/s. */
export interface Launch {
  readonly x: number; readonly y: number; readonly z: number
  readonly vx: number; readonly vy: number; readonly vz: number
  readonly radius: number
  /** Seconds after the splash. */
  readonly delay: number
}

/** A drop and the place where it comes down. */
export interface Drop extends Launch {
  /** Seconds in the air. */
  readonly flight: number
  readonly landing: Vec3
  /** Back in the stream: it leaves rings, not a mark. */
  readonly inWater: boolean
}

/** The highest of ground and water at one place. */
export interface Floor { readonly height: number; readonly water: boolean }
export type FloorAt = (x: number, z: number) => Floor

/** How big a splash is, 0..1: a heavy rock at full speed is 1. Speed in m/s, size in metres. */
export const splashStrength = (speed: number, size: number): number => Math.min(1, speed * size * 1.4)

/** Less water than this has nothing to throw, more gives a full splash: metres. */
const THIN = { from: 0.003, to: 0.03 } as const
/** Depth in sizes of the thing: below, the water is pressed out to the sides, above, it rises around a hollow. */
const DEEP = { from: 0.2, to: 1.2 } as const
/** Water that is pressed out from under a thing has nowhere else to go: so much faster than out of deep water. */
const SQUEEZED = 0.5
/** Big things take more water along: share of their speed that the fastest drops get, per metre of size. */
const REACH = { least: 0.45, perMetre: 4, most: 1.2 } as const
/** And they throw more of it: drops of a thing of no size at all, and more per metre. */
const PLENTY = { least: 0.7, perMetre: 2.5, most: 1.4 } as const
/** A flat throw sends more water ahead, faster and lower. */
const AHEAD = { more: 0.75, faster: 0.6, flatter: 0.35 } as const
/**
 * The wall of water that rises around the thing and breaks into drops. More are slow than fast, and the fast ones fly far;
 * `slowest` and `faster` are shares of the speed of the thing, `fastest` is m/s. Fine drops are the fast ones: radii in metres.
 */
const CROWN = { fewest: 8, more: 70, slowest: 0.2, faster: 0.55, fastest: 6.5, coarse: 0.0036, fine: 0.0014, rim: [0.6, 1.1], wait: 0.04 } as const
/** Angles above the water, radians: out of shallow and out of deep water. */
const FLAT = [0.35, 0.85] as const
const STEEP = [0.9, 1.35] as const
/**
 * Lumps of water that a strong splash heaves over the edge of the hollow. They do not get far, but wet a lot.
 * Out of shallow water they come as a sheet instead: `squeezed` times faster, and as flat as `low`, radians.
 * Radii in metres, for a thing of no size; `grows` is how much bigger they are per metre of the thing.
 */
const GOBS = {
  from: 0.3, most: 18, pace: [0.12, 0.3], squeezed: 1, fastest: 4, tilt: [0.5, 1], low: [0.25, 0.7], radius: [0.006, 0.011], grows: 6, biggest: 0.026,
  wait: [0.02, 0.08],
} as const
/**
 * The hollow behind the thing closes and a column of water shoots up from the middle. `depth` is in sizes of the
 * thing: none below the first, the full height from the second on. `share` is the part of the height of fall that
 * the tip reaches, `wait` the seconds until the hollow has closed.
 */
const JET = {
  least: 0.15, depth: [0.4, 1.2], share: 0.75, skim: 0.5, highest: 2.2, fewest: 3, more: 12, lean: 0.16, carried: 0.08, width: 0.25,
  wait: 0.09, waitPerMetre: 0.9, spread: 0.12, radius: [0.003, 0.0065],
} as const
const G = -DROP.gravity
/** Just clear of the surface, metres. */
const LIFT = 0.01

/** What a plunge does to the water: the same for all of its drops. */
interface Splash extends Plunge {
  /** How fast the thing comes, and how much of that goes along the water, 0..1. */
  readonly speed: number
  readonly skim: number
  readonly heading: number
  readonly power: number
  /** 0..1: how much water there is to splash with, and how deep it is for a thing of this size. */
  readonly water: number
  readonly deep: number
  /** How far and how many, compared with an ordinary stone. */
  readonly reach: number
  readonly plenty: number
}
const splashOf = (plunge: Plunge): Splash => {
  const { velocity, size, depth } = plunge
  const speed = length(velocity)
  const water = smoothstep(THIN.from, THIN.to, depth)
  return {
    ...plunge, speed, skim: speed > 0 ? levelLength(velocity) / speed : 0, heading: Math.atan2(velocity.z, velocity.x), power: splashStrength(speed, size),
    water, deep: smoothstep(DEEP.from, DEEP.to, depth / size), reach: clamp(REACH.least + size * REACH.perMetre, REACH.least, REACH.most),
    plenty: clamp(PLENTY.least + size * PLENTY.perMetre, PLENTY.least, PLENTY.most) * water,
  }
}

/** Where a drop leaves the water: `from` metres from the middle, and at this pace, m/s, at an angle above the water. */
interface Start { readonly angle: number; readonly from: number; readonly pace: number; readonly tilt: number; readonly radius: number; readonly delay: number }
const leave = ({ position }: Plunge, { angle, from, pace, tilt, radius, delay }: Start): Launch => ({
  x: position.x + Math.cos(angle) * from, y: position.y + LIFT, z: position.z + Math.sin(angle) * from,
  vx: Math.cos(angle) * Math.cos(tilt) * pace, vy: Math.sin(tilt) * pace, vz: Math.sin(angle) * Math.cos(tilt) * pace, radius, delay,
})
/** Any direction after a fall, mostly forward after a throw. */
const directionOf = ({ skim, heading }: Splash, random: Random): number => {
  for (;;) {
    const angle = random() * Math.PI * 2
    if (random() * (1 + AHEAD.more * skim) <= 1 + AHEAD.more * skim * Math.cos(angle - heading)) return angle
  }
}

const crownOf = (splash: Splash, random: Random): readonly Launch[] => {
  const { size, speed, skim, heading, power, deep, reach, plenty } = splash
  return Array.from({ length: Math.round((CROWN.fewest + CROWN.more * power) * plenty) }, () => {
    const angle = directionOf(splash, random)
    const along = Math.cos(angle - heading) * skim
    const quick = random() ** 1.5
    const pace = Math.min(CROWN.fastest, speed * (CROWN.slowest + CROWN.faster * quick) * reach * (1 + SQUEEZED * (1 - deep)) * (1 + AHEAD.faster * along))
    const tilt = lerp(between(random, ...FLAT), between(random, ...STEEP), deep) * (1 - AHEAD.flatter * Math.max(0, along))
    return leave(splash, {
      angle, pace, tilt, from: size * between(random, ...CROWN.rim), radius: lerp(CROWN.coarse, CROWN.fine, quick) * between(random, 0.8, 1.25), delay: random() * CROWN.wait,
    })
  })
}

const gobsOf = (splash: Splash, random: Random): readonly Launch[] => {
  const { size, speed, power, deep, reach, plenty } = splash
  return Array.from({ length: Math.round(GOBS.most * smoothstep(GOBS.from, 1, power) * plenty) }, () => {
    const pace = Math.min(GOBS.fastest, speed * between(random, ...GOBS.pace) * reach * (1 + GOBS.squeezed * (1 - deep)))
    const radius = Math.min(GOBS.biggest, between(random, ...GOBS.radius) * (1 + size * GOBS.grows))
    const tilt = lerp(between(random, ...GOBS.low), between(random, ...GOBS.tilt), deep)
    return leave(splash, { angle: directionOf(splash, random), pace, tilt, from: size * between(random, ...CROWN.rim), radius, delay: between(random, ...GOBS.wait) })
  })
}

const jetOf = ({ position, velocity, size, depth, speed, skim, power, water, reach }: Splash, random: Random): readonly Launch[] => {
  const hollow = smoothstep(...JET.depth, depth / size)
  if (power < JET.least || hollow === 0) return []
  const down = speed * (1 - JET.skim * skim)
  const top = Math.sqrt(2 * G * Math.min(JET.highest, (JET.share * reach * hollow * down * down) / (2 * G) + size))
  const wait = JET.wait + size * JET.waitPerMetre
  return Array.from({ length: Math.round((JET.fewest + JET.more * power) * water) }, (_, n) => {
    // The first drop is the tip of the column, the others follow below it and a little later.
    const up = top * (n === 0 ? 1 : between(random, 0.5, 0.97))
    const [angle, lean] = [random() * Math.PI * 2, up * random() * JET.lean]
    const from = size * JET.width * random()
    return {
      x: position.x + Math.cos(angle) * from, y: position.y + LIFT, z: position.z + Math.sin(angle) * from,
      vx: Math.cos(angle) * lean + velocity.x * JET.carried, vy: up, vz: Math.sin(angle) * lean + velocity.z * JET.carried,
      radius: between(random, ...JET.radius), delay: wait + (1 - up / top) * JET.spread,
    }
  })
}

/** The drops of one splash. Pure: the same numbers come out for the same random sequence. */
export const spatter = (plunge: Plunge, random: Random): readonly Launch[] => {
  const splash = splashOf(plunge)
  return [...crownOf(splash, random), ...gobsOf(splash, random), ...jetOf(splash, random)]
}

/** Seconds per step of a flight, and how many steps pass between two looks at the ground. */
const TICK = 1 / 60
const LOOK_EVERY = 4
/** No drop of a splash is in the air longer than this, seconds. */
const LONGEST = 4

/** Follows a drop until it meets the ground or the water. One that never does is given up and counts as lost in the stream. */
export const fall = (launch: Launch, floorAt: FloorAt): Drop => {
  const slow = Math.exp(-DROP.drag * TICK)
  let { x, y, z, vx, vy, vz } = launch
  const move = (): void => {
    vx *= slow; vy = vy * slow + DROP.gravity * TICK; vz *= slow
    x += vx * TICK; y += vy * TICK; z += vz * TICK
  }
  let [fromX, fromY, fromZ, fromVx, fromVy, fromVz, fromTick] = [x, y, z, vx, vy, vz, 0]
  for (let tick = 1; tick <= LONGEST / TICK; tick++) {
    move()
    if (tick % LOOK_EVERY !== 0) continue
    if (y > floorAt(x, z).height) {
      ;[fromX, fromY, fromZ, fromVx, fromVy, fromVz, fromTick] = [x, y, z, vx, vy, vz, tick]
      continue
    }
    // It came down since the last look: go through those steps once more, one at a time.
    ;[x, y, z, vx, vy, vz] = [fromX, fromY, fromZ, fromVx, fromVy, fromVz]
    for (let t = fromTick + 1; t <= tick; t++) {
      move()
      const floor = floorAt(x, z)
      if (y <= floor.height) return { ...launch, flight: t * TICK, landing: vec3(x, floor.height, z), inWater: floor.water }
    }
  }
  return { ...launch, flight: LONGEST, landing: vec3(x, y, z), inWater: true }
}
