import { add, clamp, scale, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { between, createRandom, pick, type Random } from '../src/core/random'
import { STEP, type PhysicsWorld } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { START, walkScene, type Moment, type WalkScene } from './walkScene'

/** How fast somebody turns, radians per second. */
const TURNING = 7

/** Trunks of all heights around the place where the walker begins. */
const obstacles = (random: Random) => (world: PhysicsWorld): void => {
  const lay = (away: number, top: number, radius: number): void => {
    const [around, askew] = [between(random, 0, 6.28), between(random, -0.4, 0.4)]
    const middle = add(START, vec3(Math.cos(around) * away, top - radius, Math.sin(around) * away))
    const half = scale(vec3(-Math.sin(around + askew), 0, Math.cos(around + askew)), 1.3)
    world.addCapsule(sub(middle, half), add(middle, half), radius, { type: 'wood' })
  }
  lay(1.1, 0.14, 0.075)
  lay(1.5, 0.3, 0.16)
  lay(1.9, 0.6, 0.2)
  lay(2.3, 1.05, 0.25)
}

/** Which way somebody goes who changes their mind all the time: mostly back to where all the trunks are. */
const decide = (random: Random, feet: Vec3): { readonly yaw: number; readonly intent: Partial<MoveIntent>; readonly jump: boolean } => {
  const back = Math.atan2(feet.x - START.x, feet.z - START.z)
  const [forward, right] = [pick(random, [0, 1, 1, 1, -1]), pick(random, [0, 0, 1, -1])]
  const [run, slow, crouch] = [random() < 0.3, random() < 0.2, random() < 0.15]
  return { yaw: random() < 0.6 ? back + between(random, -0.6, 0.6) : between(random, 0, 6.28), intent: { forward, right, run, slow, crouch }, jump: random() < 0.5 }
}

/** Somebody who walks, runs, jumps, crouches and climbs around there, and turns at any time. */
export const walkAtRandom = (seed: number, seconds: number, seen: (moment: Moment, time: number, scene: WalkScene) => void): void => {
  const random = createRandom(seed)
  const scene = walkScene({ build: obstacles(random) })
  const { player, look, go } = scene
  let [next, way] = [0, decide(random, player.feet)]
  for (let time = 0; time < seconds; time += STEP) {
    const isNew = time >= next
    if (isNew) { next = time + between(random, 0.15, 1.4); way = decide(random, player.feet) }
    look.yaw += clamp(turnBetween(look.yaw, way.yaw), -TURNING * STEP, TURNING * STEP)
    seen(go(STEP, { ...way.intent, jump: isNew && way.jump }), time, scene)
  }
}
