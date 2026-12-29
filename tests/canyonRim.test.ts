import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { DEEPEST_STEP } from '../src/player/brink'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { CANYON, intoRock, sideOf, wallRun, zInRock } from '../src/world/canyon'
import { Ground } from '../src/world/ground'
import { MESH } from '../src/world/land/net'
import { createLayout } from '../src/world/layout'
import { halfWidth, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { trunkPieces } from '../src/world/treeShapes'
import { addEditableGround } from './streamScene'

const SIDES = [-1, 1] as const
const steps = (from: number, to: number, by: number): readonly number[] => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, n) => from + n * by)
let world: PhysicsWorld
let ground: Ground

beforeAll(async () => {
  await loadRapier()
  world = new PhysicsWorld()
  ground = new Ground({ minX: CANYON.from - 24, maxX: CANYON.to + 24 })
  addEditableGround(world, ground)
  for (const [minZ, maxZ] of [[-40, -13.5], [13.5, 40]] as const) world.addGround(terrainHeight, { minX: CANYON.from - 24, maxX: CANYON.to + 24, minZ, maxZ }, MESH)
  world.step()
}, 60_000)

const newPlayer = (x: number, z: number): Player => new Player(world, x, z, (px, pz) => ground.heightAt(px, pz))
const yawTo = ({ feet }: Player, x: number, z: number): number => Math.atan2(feet.x - x, feet.z - z)
const go = (player: Player, seconds: number, how: (time: number) => MoveIntent, seen: () => void = () => {}): void => {
  for (let time = 0; time < seconds; time += STEP) {
    player.step(how(time), STEP)
    world.step()
    seen()
  }
}
const walkTo = (player: Player, x: number, z: number, { seconds = 10, near = 0.4, how = IDLE } = {}): boolean => {
  for (let time = 0; time < seconds; time += STEP) {
    if (Math.hypot(x - player.feet.x, z - player.feet.z) < near) return true
    player.step({ ...how, forward: 1, yaw: yawTo(player, x, z) }, STEP)
    world.step()
  }
  return false
}

const PACES: readonly (readonly [name: string, how: Partial<MoveIntent>])[] = [['walk', {}], ['run', { run: true }], ['sneak', { crouch: true }], ['jump', { run: true, jump: true }]]

describe('the edge of the canyon', () => {
  it.each(PACES)('lets nobody %s off it, whichever way they come', (name, pace) => {
    for (const side of SIDES) for (const x of steps(CANYON.from + 17, CANYON.to - 17, 7.3)) for (const slant of [-1.1, 0, 0.7]) {
      const player = newPlayer(x, zInRock(x, side, wallRun(x, side) + 2.2))
      // The ridge itself goes down toward the gates: what counts is the edge beside the body.
      const belowTheEdge = (): number => terrainHeight(player.feet.x, zInRock(player.feet.x, side, wallRun(player.feet.x, side) + 0.3)) - player.feet.y
      let lowest = 0
      const yaw = (side < 0 ? Math.PI : 0) + slant
      go(player, 2.6, () => ({ ...IDLE, ...pace, forward: 1, yaw }), () => { lowest = Math.max(lowest, belowTheEdge()) })
      expect(lowest, `${name} at ${x}, side ${side}, turned by ${slant}`).toBeLessThan(DEEPEST_STEP)
      expect(intoRock(player.feet.x, player.feet.z), `${name} at ${x}, side ${side}, turned by ${slant}`).toBeGreaterThan(0)
    }
  }, 120_000)

  it('lets one step up to it and look down the wall', () => {
    for (const side of SIDES) for (const x of [-385, -372, -360]) {
      const player = newPlayer(x, zInRock(x, side, wallRun(x, side) + 2))
      go(player, 2.5, () => ({ ...IDLE, forward: 1, yaw: side < 0 ? Math.PI : 0 }))
      const beyond = intoRock(player.feet.x, player.feet.z) - wallRun(player.feet.x, side)
      expect(beyond, `${x}, side ${side}`).toBeLessThan(0.25)
    }
  })

  it('leads on along itself, for somebody who presses toward it or walks right beside it', () => {
    for (const side of SIDES) {
      const [from, to] = [-386, -358]
      const pressing = newPlayer(from, zInRock(from, side, wallRun(from, side) + 0.6))
      go(pressing, 3, () => ({ ...IDLE, forward: 1, yaw: (side < 0 ? Math.PI : 0) + side * 0.9 }))
      expect(Math.abs(pressing.feet.x - from), `side ${side}`).toBeGreaterThan(0.5)
      // Around the clefts, as anybody would.
      const behind = (x: number): number => side * Math.max(...steps(x - 1, x + 1, 0.25).map((near) => Math.abs(zInRock(near, side, wallRun(near, side) + 0.3))))
      const beside = newPlayer(from, behind(from))
      for (const x of steps(from + 0.5, to, 0.5)) {
        expect(walkTo(beside, x, behind(x), { seconds: 6, near: 0.35 }), `side ${side}: stuck on the way to ${x} at ${beside.feet.x}, ${beside.feet.z}`).toBe(true)
      }
    }
  })

  it('lets everybody go back from it, and stand there without creeping', () => {
    for (const side of SIDES) for (const x of [-384, -370, -359]) {
      const player = newPlayer(x, zInRock(x, side, wallRun(x, side) + 1.2))
      go(player, 2, () => ({ ...IDLE, forward: 1, yaw: side < 0 ? Math.PI : 0 }))
      const { feet: stood } = player
      go(player, 4, () => IDLE)
      expect(Math.hypot(player.feet.x - stood.x, player.feet.z - stood.z), `${x}, side ${side}`).toBeLessThan(0.12)
      go(player, 1.5, () => ({ ...IDLE, forward: 1, yaw: side < 0 ? 0 : Math.PI }))
      expect(Math.abs(player.feet.z - stood.z), `${x}, side ${side}`).toBeGreaterThan(1.2)
    }
  })

  it('can be reached on foot, from the fen and from the cascades, on both sides', () => {
    for (const side of SIDES) for (const [from, inside] of [[CANYON.from - 14, 36], [CANYON.to + 14, -34]] as const) {
      const player = newPlayer(from, side * 22)
      const x = from + inside
      expect(walkTo(player, x, side * 22, { seconds: 30 }), `up the ridge from ${from}, side ${side}, now at ${player.feet.x}, ${player.feet.z}`).toBe(true)
      expect(walkTo(player, x, zInRock(x, side, wallRun(x, side) + 1), { seconds: 25 }), `to the edge from ${from}, side ${side}, now at ${player.feet.x}, ${player.feet.z}`).toBe(true)
      expect(player.feet.y - terrainHeight(x, zAt(x, 0)), `${from}, side ${side}`).toBeGreaterThan(5)
    }
  }, 60_000)
})

describe('the walls of the canyon', () => {
  it('cannot be climbed, not with a run and a jump either', () => {
    // Further out the front of the ridge is a steep slope, and leads up to the edge.
    for (const side of SIDES) for (const x of steps(CANYON.from + 24, CANYON.to - 22, 2.3)) {
      const player = newPlayer(x, zInRock(x, side, -1.6))
      const floor = player.feet.y
      let highest = floor
      go(player, 3, (time) => ({ ...IDLE, run: true, jump: Math.floor(time * 2) % 2 === 1, forward: 1, yaw: (side < 0 ? 0 : Math.PI) + Math.sin(time * 3) * 0.7 }), () => { highest = Math.max(highest, player.feet.y) })
      expect(highest - floor, `${x}, side ${side}`).toBeLessThan(2)
      expect(sideOf(player.feet.x, player.feet.z), `${x}`).toBe(side)
      expect(intoRock(player.feet.x, player.feet.z), `${x}, side ${side}`).toBeLessThan(0)
    }
  }, 60_000)
})

describe('a walk through the canyon', () => {
  it('leads along both banks from one end to the other, past everything that stands and lies there', () => {
    const layout = createLayout()
    const here = <T extends { readonly x: number }>(things: readonly T[]): readonly T[] => things.filter(({ x }) => x > CANYON.from - 8 && x < CANYON.to + 8)
    for (const tree of here(layout.trees)) for (const { a, b, radius } of trunkPieces(tree)) world.addCapsule(a, b, radius, { type: 'tree', id: tree.id })
    for (const stone of here(layout.boulders)) world.addBoulder(stone)
    for (const { solid, nodes } of layout.wood) if (solid) nodes.slice(1).forEach((b, i) => { if (b.x > CANYON.from - 8 && b.x < CANYON.to + 8) world.addCapsule(nodes[i]!, b, (nodes[i]!.r + b.r) / 2, { type: 'wood' }) })
    world.step()
    for (const side of SIDES) {
      const player = newPlayer(CANYON.from - 4, zAt(CANYON.from - 4, side * 2))
      // Whoever meets something in the way goes round it on one side or the other, as anybody would.
      for (const x of steps(CANYON.from + 2, CANYON.to + 2, 6)) {
        const past = (away: number): boolean => {
          const { feet } = player
          walkTo(player, feet.x - 0.3, zAt(feet.x, side * (halfWidth(feet.x) + away)), { seconds: 2 })
          return walkTo(player, x, zAt(x, side * (halfWidth(x) + away)), { seconds: 6, near: 0.6 })
        }
        expect([2, 1.2, 2.8, 0.7].some(past), `stuck on the way to ${x}, side ${side}, at ${player.feet.x}, ${player.feet.z}`).toBe(true)
      }
    }
  }, 60_000)
})
