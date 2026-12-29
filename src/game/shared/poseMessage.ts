import { clamp, length, normalize, sub, type Quat, type Vec3 } from '../../core/math'
import { BACKPACK } from '../../player/backpack'
import type { Dirt } from '../../player/dirt'
import type { Lunge } from '../../player/gait'
import type { FingerBends, HandPose, Triple } from '../../player/handPose'
import type { Swing } from '../../player/kickPose'
import type { ClimbPlan } from '../../player/ontoTrunk'
import type { Pace } from '../../player/player'
import type { Seated } from '../../player/sitting'
import type { Side } from '../../player/skeleton'
import type { BodyDoing, HandDoing, Held, WalkerPose } from '../walkerPose'
import { angle, bit, FASTEST, fine, mm, MOST_ID, spot, three, turn, type Row } from './row'

export const PACES = ['quiet', 'walk', 'run'] as const satisfies readonly Pace[]
export const SIDES = ['left', 'right'] as const satisfies readonly Side[]
const KICKS = ['behind', 'along', 'above', 'against'] as const satisfies readonly Swing['from'][]

/** Faster than anybody runs, also in a current, m/s. How far a body leans and swings follows from its speed: at the speed of a stone it would be torn apart. */
const RUSH = 10
/** What a walker can be: how far up and down they look, radians, where their eyes are, seen from the feet, and how long their steps, metres. */
const LOOK = 1.6
const EYES = { aside: 2.5, up: [0, 2.4] } as const
const STRIDE = [0.1, 3] as const
/** Steps are counted up to here and then from the start again. */
const STRIDES = 1_000_000
/** Shoulders turn no further, radians, and arms carry no more, kilograms. */
const TWIST = 1.5
const LOAD = 300
/** A foot goes no further ahead for somebody who bends down, metres. */
const LUNGE = 2
/** Things that move with the hands of one player: held, thrown, and on their way into the backpack. */
const MOST_HELD = 12
/** A hand on a thing: no further from its middle than this, metres, and with fingers that are bent like this, radians. */
const HAND = { from: 12, bent: [-1, 3] } as const
/** Longer than a kick or a climb takes, seconds, and how high a boot lands above the ground, metres. */
const LONGEST = { kick: 1, climb: 4 } as const
const OVER = 3
/** No boot that kicks is further from the feet than this, metres, also if they run on. The ground is looked at every few centimetres on its way. */
const KICKS_WITHIN = 4
/** Trunks that somebody climbs: how high, how far away, and how thick they are, and the shortest piece of one, metres. */
const TRUNK = { high: [0.01, 2.5], far: 2.5, radius: [0.005, 3], piece: 0.01 } as const

/** Nobody sees less mud than a hundredth of it, and cloth that is wet a centimetre higher. */
const PERCENT = 100

const hundredth = (value: number): number => Math.round(value * 100) / 100
const tenThousandth = (value: number): number => Math.round(value * 1e4) / 1e4
const share = (value: number): number => mm(clamp(value, 0, 1))
const within = (value: number, [lowest, highest]: readonly [number, number]): number => clamp(value, lowest, highest)
/** What is not there is a 0. */
const orNone = <T>(value: T | null, write: (value: T) => readonly unknown[]): readonly unknown[] | 0 => (value ? write(value) : 0)

const writeBody = ({ crouch, twist, drawn, stoop, load, onBlade }: BodyDoing): readonly number[] | 0 => {
  const values = [share(crouch), mm(clamp(twist, -TWIST, TWIST)), share(drawn), share(stoop), mm(clamp(load, 0, LOAD)), share(onBlade)]
  return values.every((value) => value === 0) ? 0 : values
}
const writeLunge = ({ side, by, both }: Lunge): readonly number[] => [SIDES.indexOf(side), ...three(by, LUNGE), ...three(both, LUNGE)]
const writeHeld = ({ id, position, rotation }: Held): readonly number[] => [id, ...spot(position), ...turn(rotation)]
const writeDirt = ({ boots, trousers, soaked }: Dirt): readonly number[] => [boots, trousers, soaked].map((value) => Math.round(clamp(value, 0, 1) * PERCENT))
const writeTurn = ({ x, y, z, w }: Quat): readonly number[] => [x, y, z, w].map(tenThousandth)
const writeHand = ({ on, what, grip: { position, rotation, fingers, elbow }, reach }: HandDoing): readonly unknown[] => [
  on ?? -1, what, ...(on === null ? spot(position) : three(position, HAND.from)), ...writeTurn(rotation), ...fingers.flat().map((bend) => hundredth(within(bend, HAND.bent))),
  elbow && length(elbow) > 1e-3 ? three(normalize(elbow), 1) : 0, orNone(reach, ({ hand, body }) => [share(hand), share(body)]),
]
const writeKick = ({ side, onto, walking, time, at, over, from, goesOn, share: whole }: Swing): readonly unknown[] => [
  SIDES.indexOf(side), orNone(onto, spot), bit(walking), mm(clamp(time, 0, LONGEST.kick)), ...spot(at), mm(clamp(over, 0, OVER)), KICKS.indexOf(from), share(goesOn), share(whole),
]
/** Whether somebody who stands here can kick like that. */
const isKick = ({ at, onto }: Swing, feet: Vec3): boolean => [at, onto ?? at].every(({ x, z }) => Math.hypot(x - feet.x, z - feet.z) <= KICKS_WITHIN)
/** Whether somebody can climb like that. Whatever follows from the plan needs a trunk that is higher than the feet, and that has a direction. */
const isClimb = ({ from, to, wood }: ClimbPlan): boolean => {
  const height = to.y - from.y
  return height >= TRUNK.high[0] && height <= TRUNK.high[1] && Math.hypot(to.x - from.x, to.z - from.z) <= TRUNK.far && (!wood || length(sub(wood.b, wood.a)) >= TRUNK.piece)
}
const writeClimb = (climb: NonNullable<WalkerPose['climb']>): readonly unknown[] | 0 => isClimb(climb) ? [
  ...spot(climb.from), ...spot(climb.to), angle(climb.yaw), mm(clamp(climb.time, 0, LONGEST.climb)),
  orNone(climb.wood, ({ a, b, radius }) => [...spot(a), ...spot(b), mm(within(radius, TRUNK.radius))]),
] : 0

const writeSeat = ({ yaw, share: down, hangs }: Seated): readonly number[] => [angle(yaw), share(down), bit(hangs)]

export const encodePose = ({ feet, yaw, pitch, eyes, motion, grounded, stride, pace, body, lunge, climb, kick, hands, held, soil, dirt, seat }: WalkerPose): readonly unknown[] => [
  ...spot(feet), angle(yaw), fine(clamp(pitch, -LOOK, LOOK)),
  mm(clamp(eyes.x, -EYES.aside, EYES.aside)), mm(within(eyes.y, EYES.up)), mm(clamp(eyes.z, -EYES.aside, EYES.aside)),
  mm(clamp(motion.x, -RUSH, RUSH)), mm(clamp(motion.y, -FASTEST, FASTEST)), mm(clamp(motion.z, -RUSH, RUSH)), bit(grounded),
  stride.count % STRIDES, share(stride.progress), mm(within(stride.length, STRIDE)), PACES.indexOf(pace), fine(clamp(soil, 0, BACKPACK.maxSoil)),
  writeBody(body), orNone(lunge, writeLunge), climb ? writeClimb(climb) : 0, kick && isKick(kick, feet) ? writeKick(kick) : 0,
  orNone(hands.left, writeHand), orNone(hands.right, writeHand), held.length === 0 ? 0 : held.slice(0, MOST_HELD).map(writeHeld),
  bit(stride.backwards ?? false), ...writeDirt(dirt), orNone(seat, writeSeat),
]

const STRAIGHT: BodyDoing = { crouch: 0, twist: 0, drawn: 0, stoop: 0, load: 0, onBlade: 0 }
const readBody = (row: Row): BodyDoing =>
  ({ crouch: row.number(0, 1), twist: row.number(-TWIST, TWIST), drawn: row.number(0, 1), stoop: row.number(0, 1), load: row.number(0, LOAD), onBlade: row.number(0, 1) })
const readLunge = (row: Row): Lunge => ({ side: row.oneOf(SIDES), by: row.three(LUNGE), both: row.three(LUNGE) })
const readHeld = (row: Row): Held => ({ id: row.thing(), position: row.place(), rotation: row.turn() })
const readFingers = (row: Row): FingerBends => {
  const bend = (): number => row.number(...HAND.bent)
  const finger = (): Triple => [bend(), bend(), bend()]
  return [finger(), finger(), finger(), finger(), finger()]
}
const readElbow = (row: Row): Pick<HandPose, 'elbow'> => {
  const elbow = row.maybe((inner) => inner.direction())
  return elbow ? { elbow } : {}
}
const readHand = (row: Row): HandDoing => {
  const [thing, what] = [row.whole(-1, MOST_ID), row.whole(0, Number.MAX_SAFE_INTEGER)]
  const on = thing < 0 ? null : thing
  const grip = { position: on === null ? row.place() : row.three(HAND.from), rotation: row.turn(), fingers: readFingers(row), ...readElbow(row) }
  return { on, what, grip, reach: row.maybe((way) => ({ hand: way.number(0, 1), body: way.number(0, 1) })) }
}
const readKick = (row: Row): Swing => ({
  side: row.oneOf(SIDES), onto: row.maybe((inner) => inner.place()), walking: row.flag(), time: row.number(0, LONGEST.kick), at: row.place(), over: row.number(0, OVER),
  from: row.oneOf(KICKS), goesOn: row.number(0, 1), share: row.number(0, 1),
})
const readDirt = (row: Row): Dirt => {
  const share = (): number => row.whole(0, PERCENT) / PERCENT
  return { boots: share(), trousers: share(), soaked: share() }
}
const readClimb = (row: Row): NonNullable<WalkerPose['climb']> => {
  const climb = {
    from: row.place(), to: row.place(), yaw: row.number(-4, 4), time: row.number(0, LONGEST.climb),
    wood: row.maybe((inner) => ({ a: inner.place(), b: inner.place(), radius: inner.number(...TRUNK.radius) })),
  }
  if (!isClimb(climb)) row.ok = false
  return climb
}

const readSeat = (row: Row): Seated => ({ yaw: row.number(-4, 4), share: row.number(0, 1), hangs: row.flag() })

export const parsePose = (row: Row): WalkerPose => {
  const pose: Omit<WalkerPose, 'dirt' | 'seat'> = {
    feet: row.place(), yaw: row.number(-4, 4), pitch: row.number(-LOOK, LOOK),
    eyes: { x: row.number(-EYES.aside, EYES.aside), y: row.number(...EYES.up), z: row.number(-EYES.aside, EYES.aside) },
    motion: { x: row.number(-RUSH, RUSH), y: row.number(-FASTEST, FASTEST), z: row.number(-RUSH, RUSH) }, grounded: row.flag(),
    stride: { count: row.whole(0, STRIDES), progress: row.number(0, 1), length: row.number(...STRIDE) }, pace: row.oneOf(PACES), soil: row.number(0, BACKPACK.maxSoil),
    body: row.maybe(readBody) ?? STRAIGHT, lunge: row.maybe(readLunge), climb: row.maybe(readClimb), kick: row.maybe(readKick),
    hands: { left: row.maybe(readHand), right: row.maybe(readHand) }, held: row.list(MOST_HELD, readHeld),
  }
  if (pose.kick && !isKick(pose.kick, pose.feet)) row.ok = false
  // Which way round they walk to the side, what their clothes look like, and how they sit. These come last, so that everything before them keeps its place.
  return { ...pose, stride: { ...pose.stride, backwards: row.flag() }, dirt: readDirt(row), seat: row.maybe(readSeat) }
}
