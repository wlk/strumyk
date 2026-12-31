import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { situationOf } from '../src/game/shell/situation'
import { FILTER } from '../src/physics/physicsWorld'
import { halfWidth, limitToCorridor, zAt } from '../src/world/stream'
import { FOOTBRIDGE, JETTY } from '../src/world/structures'
import { placeIn, TOWER } from '../src/world/site'
import { seatSession, type SeatSession } from './seatSession'

/** Looks at the ground ahead, and level. */
const [DOWN, LEVEL] = [-0.6, -0.1]
const [SOUTH, NORTH, WEST] = [Math.PI, 0, Math.PI / 2]
/** The eyes of somebody who sits are about this far above the seat, metres. */
const EYES = 0.82

/** One forest for all of these tests: every one of them begins with somebody who stands. */
let scene: SeatSession
beforeAll(async () => { scene = await seatSession() }, 120_000)

/** Stands on whatever is highest there, up to `up` metres above the ground, and looks around. The poles of a deck have gaps. */
const stand = (x: number, z: number, yaw: number, pitch: number, up = 2.6): Vec3 => {
  const { sim, look, go } = scene
  sim.teleport(x, z)
  const from = sim.ground.heightAt(x, z) + up
  const heights = [-0.03, 0, 0.03].map((dz) => sim.physics.castRay({ x: x + dz, y: from, z: z + dz }, { x: 0, y: -1, z: 0 }, up + 1, FILTER.boots)!.point.y)
  sim.player.resume(vec3(x, Math.max(...heights), z), false)
  look.yaw = yaw
  look.pitch = pitch
  go(0.8)
  return sim.player.feet
}
/** Sits down there, comes to rest, and stands up again. Meanwhile nothing goes through anything. */
const sitAndRise = (where: string): void => {
  const { sim, sitting, go } = scene
  const { feet } = sim.player
  const watch = (): void => {
    const [eye, now] = [sim.player.eye(), sim.player.feet]
    let inside = false
    sim.physics.rapier.intersectionsWithPoint(eye, () => { inside = true; return false }, undefined, FILTER.world)
    expect(inside, `eyes in something: ${where}`).toBe(false)
    expect(eye.y, where).toBeGreaterThan(sim.ground.heightAt(eye.x, eye.z) + 0.5)
    expect(limitToCorridor(now.x, now.z).limited, where).toBe(false)
  }
  sitting.switch()
  go(2.2, {}, watch)
  expect(sitting.isSitting, where).toBe(true)
  expect(sim.player.eye().y - sitting.seat!.top.y, where).toBeCloseTo(EYES, 1)
  sitting.switch()
  go(1.6, {}, watch)
  expect(sitting.isSitting, where).toBe(false)
  expect(length(sub(sim.player.feet, feet)), where).toBeLessThan(0.05)
}

describe('the places that people made', () => {
  const [bridge, jetty] = [zAt(FOOTBRIDGE.x, 0), zAt(JETTY.x, JETTY.reach[1])]
  it.each([
    ['the footbridge, above the water', () => stand(FOOTBRIDGE.x + 0.3, bridge, -WEST, LEVEL)],
    ['the end of the jetty', () => stand(JETTY.x, jetty - 0.4, SOUTH, LEVEL)],
    ['the end of the jetty, further to one side', () => stand(JETTY.x + 0.4, jetty - 0.4, SOUTH, LEVEL)],
    ['the end of the jetty, further to the other side', () => stand(JETTY.x - 0.3, jetty - 0.4, SOUTH, LEVEL)],
    ['the side of the jetty', () => stand(JETTY.x + 0.3, jetty - 1.5, -WEST, LEVEL)],
  ])('%s is a seat, with the boots above the water', (where, go) => {
    go()
    expect(situationOf(scene.sim, scene.look.yaw).seat).toBe(true)
    sitAndRise(where)
    scene.sitting.switch()
    scene.go(2.2)
    const { boots, hangs } = scene.sitting.seat!
    expect(hangs).toBe(true)
    expect(boots.y).toBeGreaterThan((scene.sim.water.sim.surfaceAt(boots.x, boots.z) ?? -Infinity) - 0.25)
    scene.sitting.rise()
    scene.go(1.6)
  })

  it('nobody sits down in the middle of the way, nor through the rail', () => {
    stand(FOOTBRIDGE.x, bridge, SOUTH, LEVEL)
    expect(scene.sitting.canSit).toBe(false)
    stand(FOOTBRIDGE.x - 0.3, bridge, WEST, LEVEL)
    expect(scene.sitting.canSit).toBe(false)
  })

  it('the stairs of the tower are seats for whoever comes down', () => {
    const { sim, sitting } = scene
    const [x, z] = placeIn(TOWER, -0.1, TOWER.inner - 0.45)
    const [up, down] = [placeIn(TOWER, 1, 0), placeIn(TOWER, 0, 0)]
    stand(x, z, Math.atan2(up[0] - down[0], up[1] - down[1]), LEVEL, 2.4)
    expect(sim.player.feet.y).toBeGreaterThan(sim.ground.heightAt(x, z) + 0.8)
    expect(sitting.canSit).toBe(true)
    sitAndRise('stairs')
  })

  it('the landing of the tower is a seat at its edge above the stairs', () => {
    const { sim, sitting } = scene
    const [x, z] = placeIn(TOWER, 1.7, TOWER.inner - 0.5)
    const [up, down] = [placeIn(TOWER, 1, 0), placeIn(TOWER, 0, 0)]
    stand(x, z, Math.atan2(up[0] - down[0], up[1] - down[1]), LEVEL, 3.6)
    expect(sim.player.feet.y).toBeGreaterThan(sim.ground.heightAt(x, z) + 2.5)
    expect(sitting.canSit).toBe(true)
    sitAndRise('landing')
  })
})

describe('the bank', () => {
  /** Beside the stream, with a look across it. */
  const onBank = (x: number, away: number, pitch: number): Vec3 => stand(x, zAt(x, halfWidth(x) + away), NORTH, pitch)
  const PLACES = Array.from({ length: 16 }, (_, n) => 14 + n * 6.5)

  it('is a seat nearly everywhere beside the stream, for whoever looks at the ground', () => {
    const seats = PLACES.filter((x) => { onBank(x, 0.8, DOWN); return scene.sitting.canSit })
    expect(seats.length).toBeGreaterThan(PLACES.length * 0.6)
    for (const x of seats.slice(0, 5)) { onBank(x, 0.8, DOWN); sitAndRise(`bank at ${x}`) }
  }, 60_000)

  it('is none for whoever only looks across the water, or away from it, or stands far from it', () => {
    const { sitting, look, go } = scene
    expect(PLACES.some((at) => { onBank(at, 0.8, DOWN); return sitting.canSit })).toBe(true)
    look.pitch = LEVEL
    go(0.8)
    expect(sitting.canSit).toBe(false)
    look.pitch = DOWN
    go(0.8)
    expect(sitting.canSit).toBe(true)
    look.yaw = SOUTH
    go(0.8)
    expect(sitting.canSit).toBe(false)
    let away = 0
    for (const at of PLACES) { stand(at, zAt(at, halfWidth(at) + 6), SOUTH, DOWN); if (sitting.canSit) away++ }
    // A trunk or a boulder may lie there.
    expect(away).toBeLessThan(4)
  }, 60_000)

  it('is left when somebody digs it away below them', () => {
    const { sim, sitting, go } = scene
    const x = PLACES.find((at) => { onBank(at, 0.8, DOWN); return sitting.canSit })!
    onBank(x, 0.8, DOWN)
    sitting.switch()
    go(2.4)
    expect(sitting.seat?.onGround).toBe(true)
    const { top } = sitting.seat!
    for (let n = 0; n < 4; n++) sim.ground.dig(top.x, top.z)
    go(0.3)
    expect(sitting.seat).toBeNull()
    go(1.6)
    expect(sitting.isSitting).toBe(false)
    expect(Math.abs(turnBetween(NORTH, scene.look.yaw))).toBeLessThan(0.3)
  })
})
