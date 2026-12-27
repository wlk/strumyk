import { smoothstep } from '../../core/math'
import { between, type Random } from '../../core/random'

type Range = readonly [least: number, most: number]
interface Kind {
  /** Share of the leaves that fall like this. */
  readonly share: number
  /** How fast they sink, m/s. */
  readonly sink: Range
  /** How fast they swing, turn over or circle, radians per second. */
  readonly beat: Range
  /** How far they swing out or how wide they circle, metres. Those that turn over slide this fast instead, m/s. */
  readonly size: Range
}

/** The ways in which flat things come down in still air. */
const KINDS = {
  /** From side to side like a cradle. */
  swings: { share: 0.45, sink: [0.65, 1], beat: [3.2, 4.8], size: [0.2, 0.42] },
  /** Over and over about the long axis, and off to one side. */
  tumbles: { share: 0.3, sink: [0.95, 1.35], beat: [6.5, 12], size: [0.3, 0.75] },
  /** Down a spiral, tipped toward its middle. */
  circles: { share: 0.25, sink: [0.75, 1.1], beat: [2.8, 4.8], size: [0.12, 0.32] },
} as const satisfies Record<string, Kind>
type KindName = keyof typeof KINDS
const NAMES = Object.keys(KINDS) as readonly KindName[]

/** The slope of a leaf at the ends of its swing and on its circle, rise per run. */
const SLOPE = { swings: 1.15, circles: 0.75 } as const
/** The ends of a swing are this much higher than its middle, as a share of how far it goes. */
const CRADLE = 0.3
/** A leaf that swings also turns slowly, radians per second, and rocks a little lengthwise, radians. */
const IDLE = { turn: 0.5, rock: 0.22 } as const
/** Seconds until a leaf that has let go moves in its own way. */
const BEGINS = 1.1

/** How one leaf falls. No two are alike. */
export interface Manner {
  readonly kind: KindName
  readonly sink: number
  readonly beat: number
  readonly size: number
  readonly phase: number
  /** Where it swings or slides to, radians. */
  readonly heading: number
}

const kindFor = (roll: number): KindName => {
  let left = roll
  return NAMES.find((name) => (left -= KINDS[name].share) < 0) ?? NAMES[0]!
}

export const chooseManner = (random: Random): Manner => {
  const kind = kindFor(random())
  const { sink, beat, size }: Kind = KINDS[kind]
  const way = random() < 0.5 ? -1 : 1
  return { kind, sink: between(random, ...sink), beat: way * between(random, ...beat), size: between(random, ...size), phase: random() * Math.PI * 2, heading: random() * Math.PI * 2 }
}

/** How fast a leaf slides to one side, m/s. */
export const slideOf = ({ kind, size }: Manner): number => (kind === 'tumbles' ? size : 0)

/** Where a leaf is beside the straight line that it falls along, metres, and how it is turned: see `layLeaf`. */
export interface Posture { x: number; y: number; z: number; riseX: number; riseZ: number; yaw: number; tipX: number; tipZ: number }
export const createPosture = (): Posture => ({ x: 0, y: 0, z: 0, riseX: 0, riseZ: 0, yaw: 0, tipX: 0, tipZ: 0 })

/**
 * Works out the posture after `age` seconds in the air and writes it into `out`, because this is done for every leaf in
 * every picture. It began with its tip toward `yaw`; `limp` leaves, which are wet, move less, 0..1.
 */
export const postureAt = ({ kind, beat, size, phase, heading }: Manner, age: number, yaw: number, limp: number, out: Posture): void => {
  const strength = smoothstep(0, BEGINS, age) * (1 - limp)
  const beats = phase + beat * age
  const [toX, toZ] = [Math.cos(heading), Math.sin(heading)]
  out.x = out.y = out.z = out.riseX = out.riseZ = out.tipZ = 0
  out.tipX = Math.sin(beats * 0.37) * IDLE.rock * strength
  out.yaw = yaw + Math.sign(beat) * IDLE.turn * age
  if (kind === 'swings') {
    const swing = Math.sin(beats) * strength
    out.x = toX * swing * size
    out.z = toZ * swing * size
    out.y = CRADLE * size * swing * swing
    out.riseX = toX * swing * SLOPE.swings
    out.riseZ = toZ * swing * SLOPE.swings
  } else if (kind === 'circles') {
    const [outX, outZ] = [Math.cos(beats) * strength, Math.sin(beats) * strength]
    out.x = outX * size
    out.z = outZ * size
    out.riseX = outX * SLOPE.circles
    out.riseZ = outZ * SLOPE.circles
    // The same side always points to the middle.
    out.yaw = yaw - beat * age
  } else {
    out.tipZ = beat * age
  }
}
