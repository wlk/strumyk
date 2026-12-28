import { vec3 } from '../src/core/math'
import { between, createRandom, pick, type Random } from '../src/core/random'
import { STEP } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import type { ItemKind } from '../src/world/layout'
import { gearScene, type GearScene, type Moment } from './gearScene'

const STILL = vec3(0, 0, 0)
const KINDS: readonly ItemKind[] = ['rock', 'rock', 'rock', 'stick', 'stick', 'stick', 'shovel', 'branch', 'log']
/** Everything lies within this distance of the place where the player begins, metres. */
const AROUND = 1.5
const PACES = [0, 0, 2.1, 2.1, 4.3] as const
/** Those who crouch are slower, and never run: share of these speeds. */
const CREEPING = 0.3
/** How often the next key that is pressed is the one that is held down already: it is let go. */
const LETS_GO = 0.6

/** Presses any key. Those for things on the ground are pressed more often. */
const keysOf = ({ gear, player }: GearScene, random: Random): (() => void) => {
  let isHeld = false
  const slot = (): number => Math.floor(random() * 4)
  // Wood is dragged with the key held down, which has to be let go before it can be pressed again.
  const use = (): void => { if (gear.hands.state.mode === 'dragging') gear.useEnd(); else gear.use() }
  const hold = (): void => { gear.primaryStart(); isHeld = true }
  const letGo = (): void => { gear.primaryEnd(STILL); isHeld = false }
  const putDown = (): void => gear.putDown()
  const keys = [
    use, use, use, use, use, hold, hold, hold, () => { hold(); letGo() },
    () => { gear.stowHeld() }, putDown, () => gear.secondary(), () => gear.selectSlot(slot()), () => gear.selectSlot(slot()),
    () => gear.dropFrom(slot()), () => gear.cancel(),
    // Whoever crouches does so to lay things down.
    ...(player.crouches ? [putDown, putDown, putDown, putDown] : []),
  ]
  return () => (isHeld && random() < LETS_GO ? letGo : pick(random, keys))()
}

const scatter = (scene: GearScene, random: Random): void => {
  const somewhere = (): number => between(random, -AROUND, AROUND)
  KINDS.forEach((kind, i) => scene.put(i + 1, kind, somewhere(), somewhere(), kind === 'rock' ? between(random, 0.4, 1.4) : 1, between(random, 0, 6)))
  scene.addTree(101, somewhere(), 1.4, 0.05)
  scene.addTree(102, somewhere(), -1.6, 0.18)
  scene.player.yaw = between(random, 0, 6)
}

/** Somebody who walks around among things and trees, looks at one or another and presses any key at any time. Those who crouch creep. */
export const playAtRandom = (seed: number, seconds: number, seen: (scene: GearScene, moment: Moment, time: number) => void, crouches = false): void => {
  const random = createRandom(seed)
  const scene = gearScene()
  const { player, world } = scene
  player.crouches = crouches
  const home = { ...player }
  scatter(scene, random)
  const pressKey = keysOf(scene, random)
  let [nextKey, nextWay, way, speed] = [1.5, 1, 0, 0]
  let velocity = STILL
  const decide = (): void => {
    const away = Math.hypot(player.x - home.x, player.z - home.z) > 2.5
    way = away ? Math.atan2(player.x - home.x, player.z - home.z) : between(random, 0, 6.28)
    speed = pick(random, PACES) * (crouches ? CREEPING : 1)
    player.looksAt = pick(random, [...world.items.values()]).body.translation()
  }
  const move = (): void => {
    const ahead = aheadOf(way)
    const [goal, share] = [speed * scene.gear.hands.slowdown(ahead), 1 - Math.exp(-10 * STEP)]
    velocity = vec3(velocity.x + (ahead.x * goal - velocity.x) * share, 0, velocity.z + (ahead.z * goal - velocity.z) * share)
    player.x += velocity.x * STEP
    player.z += velocity.z * STEP
  }
  for (let time = 0; time < seconds; time += STEP) {
    if (time > nextWay) { nextWay = time + between(random, 0.2, 1.8); decide() }
    if (time > nextKey) { nextKey = time + (random() < 0.5 ? between(random, 0, 0.25) : between(random, 0, 1.3)); pressKey() }
    move()
    seen(scene, scene.step(), time)
  }
}
