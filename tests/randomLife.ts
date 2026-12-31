import { DEFAULT_SETTINGS, SEASONS, weathersOf, type Settings } from '../src/config/settings'
import { clamp, driven, levelDistance, sub, turnBetween, type Moving, type Muscles, type Vec3 } from '../src/core/math'
import { between, createRandom, pick, type Random } from '../src/core/random'
import { postureOf } from '../src/game/companionPosture'
import { Companions } from '../src/game/companions'
import { gazeOf, ownPosture } from '../src/game/ownPosture'
import { encode, parse } from '../src/game/shared/messages'
import { OwnPose } from '../src/game/shared/ownPose'
import { COMMANDS, type Commanded } from '../src/game/shell/commands'
import { Simulation } from '../src/game/simulation'
import { Sitting } from '../src/game/systems/sitting'
import { isQuick, isSudden, type WalkerPose } from '../src/game/walkerPose'
import { STEP } from '../src/physics/physicsWorld'
import { poseOf } from '../src/physics/touching'
import { Figure, type Posture } from '../src/player/figure'
import type { Action } from '../src/player/input'
import { IDLE, type MoveIntent } from '../src/player/player'
import type { FigurePose } from '../src/player/skeleton'
import { placeIn, TOWER } from '../src/world/site'
import { zAt } from '../src/world/stream'
import { FOOTBRIDGE, JETTY } from '../src/world/structures'
import { AT_ONCE, LAYOUT } from './roomRelay'

/** What there is to be seen of somebody in one step: by themselves, and by others. */
export interface Seen { readonly pose: FigurePose; readonly posture: Posture; readonly figure: Figure }
export interface LifeMoment {
  readonly sim: Simulation
  readonly own: Seen
  /** Null until the others have heard of them. */
  readonly theirs: Seen | null
  readonly intent: MoveIntent
  readonly pitch: number
  readonly time: number
}

interface Haunt { readonly name: string; readonly x: number; readonly z: number }
const atStream = (name: string, x: number, distance: number): Haunt => ({ name, x, z: zAt(x, distance) })
const inTower = (name: string, a: number, b: number): Haunt => { const [x, z] = placeIn(TOWER, a, b); return { name, x, z } }
/** Where there is something to walk on, over, through or against. */
export const HAUNTS: readonly Haunt[] = [
  atStream('start', 9.3, -2.45), atStream('bare roots', 15.2, 2.2), atStream('mossy trunk', 20.3, 4.4), atStream('trunk bridge', 32.3, 1.4), atStream('tangle', 56.4, 3.2), atStream('oaks', 71.4, 3.7),
  atStream('driftwood', 101.6, 1.2), atStream('pond', 132, 3.4), atStream('meadow', 220, 4), atStream('mill', 300, 1.8), atStream('boulders', 380, 1.5), atStream('islands', 470, 2), atStream('fallen giant', 588, 7.6),
  atStream('jetty', JETTY.x, JETTY.reach[0] - 1), atStream('footbridge', FOOTBRIDGE.x, FOOTBRIDGE.reach[0] - 0.8), atStream('gorge', -40, 1), atStream('lower falls', -17, 1.2), atStream('pale trunk', -86, 1.8),
  atStream('beaver pond', -200, 4), atStream('cascades', -300, 1.6), atStream('canyon', -372, 1.2), atStream('brook', -420, 1.4), inTower('tower', 0, 0), inTower('stairs', -1, 1.7), atStream('slope', -112, 7.9), atStream('ravine side', 24, 6.5),
]

/** What somebody has in mind for the next moment. */
interface Plan {
  readonly intent: Partial<MoveIntent>
  readonly yaw: number
  readonly pitch: number
  /** They look at this thing as long as they have it in mind. */
  readonly at: (() => Vec3) | null
  /** How fast they turn, radians per second. */
  readonly turning: number
}
/** Keys that are held down, forward and to the right: most people walk ahead. */
const WAYS = [[1, 0], [1, 0], [1, 0], [1, 0], [0, 0], [0, 0], [0, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const
/** From somebody who looks around calmly to a flick of the mouse, radians per second. */
const TURNING = [1.5, 3, 6, 12] as const
/** How soon a hand has the mouse at that speed, or stops it again, radians per second squared: none shakes the view with every picture. */
const FLICK = 200
/** What is pressed how often. */
const KEYS: readonly Action[] = [
  'use', 'use', 'use', 'use', 'use', 'use', 'use', 'use', 'primaryStart', 'primaryStart', 'primaryStart', 'primaryStart', 'secondary', 'drop', 'drop', 'stow', 'prop', 'kick', 'kick', 'kick', 'sit', 'cancel',
]
const LET_GO: Readonly<Partial<Record<Action, Action>>> = { use: 'useEnd', primaryStart: 'primaryEnd', kick: 'kickEnd' }
/** Whoever sits stays there for a while: those who walk get up at once. */
const RESTING = 0.8
/** Steps between two messages to the others, as in a room. */
const TELL_EVERY = 4
const WATCHER = 2
/** While they sit down the view turns along, radians per second. */
const TURNED_TO_SEAT = 3.5
const STEADY: Moving = { at: 0, speed: 0 }

const settingsFor = (random: Random): Settings => {
  const season = pick(random, SEASONS)
  return { ...DEFAULT_SETTINGS, weatherChanges: false, season, weather: pick(random, weathersOf(season)) }
}

/** The same body as others see it: told with messages, and drawn from what arrives. */
const seenByOthers = (sim: Simulation) => {
  const [own, companions, figure] = [new OwnPose(sim), new Companions(sim.physics), new Figure(1, 'hanging')]
  let [steps, before]: [number, WalkerPose | null] = [0, null]
  return (yaw: number, pitch: number): Seen | null => {
    const now = own.now(yaw, pitch)
    if (steps++ % TELL_EVERY === 0 || (before && (isSudden(before, now) || isQuick(before, now)))) {
      const message = parse(encode({ type: 'pose', pose: now, ago: 0 }))
      if (message?.type !== 'pose') throw new Error(`A pose was refused: ${JSON.stringify(now)}`)
      companions.receive(WATCHER, message.pose, sim.time)
    }
    before = now
    companions.step(sim.time)
    const companion = companions.get(WATCHER)
    if (!companion) return null
    const posture = postureOf(companion, sim.physics, poseOf, 1, (feet) => sim.footwork.footingAround(feet))
    return { posture, figure, pose: figure.update(posture, STEP) }
  }
}

/** Fingers that press any key at any time, and hold some of them down for a while. */
const fingersOf = (sim: Simulation, settings: Settings, random: Random): ((time: number) => void) => {
  const game: Commanded = { settings, simulation: sim, change: () => {}, switchBackpack: () => {}, switchMenu: () => {}, switchTerminal: () => {}, releaseDevices: () => {} }
  let next = between(random, 0.5, 2)
  let held: readonly { readonly until: number; readonly key: Action }[] = []
  const press = (time: number): void => {
    if (random() < 0.12) return sim.gear.selectSlot(Math.floor(random() * 4))
    if (random() < 0.04) return sim.gear.dropFrom(Math.floor(random() * 4))
    const key = sim.get(Sitting).canSit && random() < 0.4 ? 'sit' : pick(random, KEYS)
    if (sim.get(Sitting).isSitting && random() < RESTING) return
    const end = LET_GO[key]
    if (end && held.some((other) => other.key === end)) return
    COMMANDS[key](game)
    if (end) held = [...held, { key: end, until: time + (random() < 0.4 ? 0.06 : between(random, 0.1, 2.5)) }]
  }
  return (time) => {
    for (const { key } of held.filter(({ until }) => until <= time)) COMMANDS[key](game)
    held = held.filter(({ until }) => until > time)
    if (time < next) return
    next = time + (random() < 0.4 ? between(random, 0.05, 0.3) : between(random, 0.3, 1.8))
    press(time)
  }
}

/** Things to look at, and to walk up to. */
const nearThing = (sim: Simulation, random: Random): (() => Vec3) | null => {
  const near = [...sim.physics.nearby].filter(({ body }) => body.isEnabled() && levelDistance(body.translation(), sim.player.feet) < 2.6)
  if (near.length === 0) return null
  const { body } = pick(random, near)
  return () => body.translation()
}

const decide = (sim: Simulation, random: Random, home: Haunt, yaw: number): Plan => {
  const { feet } = sim.player
  const away = levelDistance(feet, home) > 7
  const [forward, right] = pick(random, WAYS)
  const at = random() < 0.45 ? nearThing(sim, random) : null
  const isSitting = sim.get(Sitting).isSitting && random() < RESTING
  return {
    intent: isSitting ? {} : { forward: away ? 1 : forward, right: away ? 0 : right, run: random() < 0.25, slow: random() < 0.12, crouch: random() < 0.14 },
    yaw: away ? Math.atan2(feet.x - home.x, feet.z - home.z) : yaw + (random() < 0.75 ? between(random, -0.9, 0.9) : between(random, -Math.PI, Math.PI)),
    pitch: between(random, -1.1, 0.35), at, turning: pick(random, TURNING),
  }
}

export interface Life { readonly seed: number; readonly seconds: number; readonly haunt?: Haunt; /** Whether what others see is drawn as well. */ readonly isWatched?: boolean }

/** Somebody who does whatever people can do in this forest, at any moment: they walk, turn round, carry, throw, dig, kick, push, climb, crouch and sit. */
export const liveAtRandom = ({ seed, seconds, haunt, isWatched = true }: Life, seen: (moment: LifeMoment) => void): void => {
  const random = createRandom(seed + 1)
  const [home, settings] = [haunt ?? HAUNTS[seed % HAUNTS.length]!, settingsFor(random)]
  const sim = new Simulation(LAYOUT, settings, AT_ONCE, seed)
  sim.settleEnvironment()
  sim.teleport(home.x + between(random, -1, 1), home.z + between(random, -1, 1))
  if (random() < 0.5) sim.gear.hands.take(sim.shovelId, sim.physics.items.get(sim.shovelId)!.body.translation())
  const [figure, watch, press] = [new Figure(), seenByOthers(sim), fingersOf(sim, settings, random)]
  let [yaw, pitch, next] = [between(random, -Math.PI, Math.PI), -0.4, 0.5]
  let [aside, up] = [STEADY, STEADY]
  let plan: Plan = { intent: {}, yaw, pitch, at: null, turning: 3 }
  const look = (): void => {
    const { seat } = sim.get(Sitting)
    let [toYaw, toPitch] = [plan.yaw, plan.pitch]
    if (plan.at) {
      const way = sub(plan.at(), gazeOf(sim, yaw, pitch).eye)
      if (Math.hypot(way.x, way.z) > 0.2) [toYaw, toPitch] = [Math.atan2(-way.x, -way.z), Math.atan2(way.y, Math.hypot(way.x, way.z))]
    }
    const hand: Muscles = { most: plan.turning, push: FLICK }
    if (seat) yaw += clamp(turnBetween(yaw, seat.yaw), -TURNED_TO_SEAT * STEP, TURNED_TO_SEAT * STEP)
    aside = driven({ at: 0, speed: aside.speed }, turnBetween(yaw, toYaw), hand, STEP)
    up = driven({ at: pitch, speed: up.speed }, clamp(toPitch, -1.45, 1.4), hand, STEP)
    yaw = turnBetween(0, yaw + aside.at)
    pitch = clamp(up.at, -1.5, 1.45)
  }
  for (let time = 0; time < seconds; time += STEP) {
    const isNew = time >= next
    if (isNew) { next = time + between(random, 0.25, 2.4); plan = decide(sim, random, home, yaw) }
    look()
    press(time)
    const jump = isNew && !sim.get(Sitting).isSitting && random() < (sim.player.climbable(yaw) ? 0.6 : 0.12)
    const intent: MoveIntent = { ...IDLE, ...plan.intent, jump, yaw }
    sim.step(intent, pitch)
    sim.takeEvents()
    sim.takeDeeds()
    const posture = ownPosture(sim, gazeOf(sim, yaw, pitch), poseOf)
    seen({ sim, own: { posture, figure, pose: figure.update(posture, STEP) }, theirs: isWatched ? watch(yaw, pitch) : null, intent, pitch, time })
  }
  sim.dispose()
}
