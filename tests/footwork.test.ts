import { beforeAll, describe, expect, it } from 'vitest'
import type { Simulation } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { placeIn, TOWER } from '../src/world/site'
import { streamDistance, zAt } from '../src/world/stream'
import { rotate, turnBetween, vec3 } from '../src/core/math'
import { Figure } from '../src/player/figure'
import { footingAround } from '../src/player/footing'
import { findKickTarget, KICK } from '../src/player/kick'
import { SIDES, SOLE, type FigurePose, type Side } from '../src/player/skeleton'
import { MARKS_KEPT, type BootMark } from '../src/sim/bootMarks'
import { HANDS_FREE } from './handScene'
import { ofType, startSession, type Session } from './session'

let sim: Simulation
let run: Session['run']
let iceNear: Session['iceNear']
/** Looks from (x, z) toward the middle of the stream. */
const yawToStream = (x: number, z: number): number => (streamDistance(x, z) > 0 ? 0 : Math.PI)
/** A foot that shifts less than this stays in its own mark: metres and radians, and a little more for the last step of the physics. */
const SAME_STEP = { place: 0.032, yaw: 0.105 } as const
const isHole = (damage: number): boolean => damage > 0.55
const holes = () => sim.ice.damage.reduce((n, d) => n + (isHole(d) ? 1 : 0), 0)
/** Only those up to 5 m from the middle of the stream at x: elsewhere rocks still roll down the banks for a while, and break the ice. */
const holesNear = (x: number): number => {
  let n = 0
  for (let dx = -5; dx <= 5; dx += 0.1) for (let dz = -5; dz <= 5; dz += 0.1) if (isHole(sim.ice.damage[sim.water.sim.indexAt(x + dx, zAt(x, 0) + dz)] ?? 0)) n++
  return n
}

/** Ice without a hole of an earlier test that is just freezing over. */
const WHOLE = 0.9
/** Stand at the edge of frozen water that lies within reach of a boot. `cover`: how whole the ice there is at least. */
const standAtIce = (cover = 0): { readonly yaw: number } => {
  for (let x = 56; x < 100; x += 0.5) for (const side of [-1, 1]) for (let d = 0.7; d < 2.6; d += 0.1) {
    const z = zAt(x, side * d)
    if (sim.water.sim.depthAt(x, z) > 0.002) continue
    const yaw = yawToStream(x, z)
    sim.player.teleport(x, z)
    run(STEP, { yaw })
    if (sim.footwork.kickTarget()?.type !== 'ice') continue
    run(0.2, { yaw })
    // The boot reaches another spot once the player stands still.
    const reached = sim.footwork.kickTarget()?.position
    if (cover > 0 && (!reached || sim.ice.coverAt(reached.x, reached.z) < cover)) continue
    return { yaw }
  }
  throw new Error('No frozen water next to dry ground')
}

/** A small rock on the ground in front of somebody who looks along -x. */
const rockAhead = () => {
  const rock = [...sim.physics.items.values()].filter((i) => i.kind === 'rock').sort((a, b) => Math.abs(a.mass - 4) - Math.abs(b.mass - 4))[0]!
  const { feet } = sim.player
  rock.body.setTranslation({ x: feet.x - 0.75, y: sim.ground.heightAt(feet.x - 0.75, feet.z) + 0.15, z: feet.z }, true)
  rock.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  run(1, { yaw: Math.PI / 2 })
  return rock
}

describe('in a frozen forest', () => {
  beforeAll(async () => { ({ sim, run, iceNear } = await startSession({ season: 'winter', weather: 'snow' })) }, 60_000)

  it('a kick breaks the ice after the leg has swung', () => {
    const { yaw } = standAtIce()
    const before = holes()
    sim.footwork.kick()
    expect(iceNear(run(0.1, { yaw }))).toHaveLength(0)
    const { time, at, from, side } = sim.footwork.swingAt()!
    expect([time > 0, from, side]).toEqual([true, 'above', 'right'])
    expect(Math.hypot(at.x - sim.player.feet.x, at.z - sim.player.feet.z)).toBeLessThan(1.1)
    const [blow] = iceNear(run(0.4, { yaw }))
    expect(blow!.strength).toBeGreaterThan(0.3)
    for (let n = 0; n < 2; n++) { sim.footwork.kick(); run(0.7, { yaw }) }
    expect(holes()).toBeGreaterThan(before + 3)
    expect(sim.footwork.swingAt()).toBeNull()
  })

  it('a stamp whose ice is gone when its owner turns away ends above the ground that is there', () => {
    const { yaw } = standAtIce()
    sim.footwork.kick()
    run(0.1, { yaw })
    run(0.15, { yaw: yaw + Math.PI })
    const { at, over, from, time } = sim.footwork.swingAt()!
    expect([from, time < KICK.lands]).toEqual(['above', true])
    expect(over).toBeCloseTo(at.y - sim.ground.heightAt(at.x, at.z), 5)
    run(0.8, { yaw })
  })

  it('one kick at a time, none while crouching', () => {
    const { yaw } = standAtIce()
    sim.footwork.kick()
    sim.footwork.kick()
    expect(ofType(run(1.2, { yaw }), 'swing')).toHaveLength(1)
    run(0.3, { yaw, crouch: true })
    sim.footwork.kick()
    expect(ofType(run(0.8, { yaw, crouch: true }), 'swing')).toHaveLength(0)
    run(0.5, { yaw })
  })

  it('promises no kick to somebody who crouches', () => {
    const { yaw } = standAtIce()
    run(0.3, { yaw, crouch: true })
    expect(sim.footwork.kickTarget()).toBeNull()
    run(0.5, { yaw })
    expect(sim.footwork.kickTarget()?.type).toBe('ice')
  })

  it('there is nothing to kick away from the stream', () => {
    const spot = [58, 62, 66, 70, 74, 78].find((x) => {
      const z = zAt(x, -6)
      sim.player.teleport(x, z)
      run(STEP, { yaw: Math.PI / 2 })
      return sim.footwork.kickTarget() === null
    })
    expect(spot).toBeDefined()
    run(0.5, { yaw: Math.PI / 2 })
    const marks = sim.marks.total
    sim.footwork.kick()
    expect(iceNear(run(1.2, { yaw: Math.PI / 2 }))).toHaveLength(0)
    // Both feet stand where they stood before.
    expect(sim.marks.total).toBe(marks)
  })

  it('kicks loose things away', () => {
    const rock = rockAhead()
    const before = rock.body.translation().x
    sim.footwork.kick()
    const strikes = ofType(run(1.2, { yaw: Math.PI / 2 }), 'strike')
    expect(strikes[0]).toMatchObject({ tool: 'boot', target: { type: 'item', id: rock.id } })
    expect(rock.body.translation().x).toBeLessThan(before - 0.15)
  })

  it('ice above a thing takes the kick, ice around it does not', () => {
    rockAhead()
    const { feet } = sim.player
    const stand = { feet, eye: sim.player.eye(1), direction: { x: -1, y: -1, z: 0 } }
    expect(findKickTarget(sim.physics, stand, () => feet.y + 0.45)?.type).toBe('ice')
    expect(findKickTarget(sim.physics, stand, () => feet.y - 0.1)?.type).toBe('thing')
  })

  it('stamps on ice where the leg gets to, and looks further only if there is no such place', () => {
    sim.player.teleport(60, zAt(60, -7))
    const { feet } = sim.player
    const looksFar = { feet, eye: sim.player.eye(1), direction: { x: -1, y: -0.3, z: 0 } }
    const distanceTo = (up: number): number => {
      const target = findKickTarget(sim.physics, looksFar, () => feet.y + up)
      expect(target?.type).toBe('ice')
      return Math.hypot(target!.position.x - feet.x, target!.position.z - feet.z)
    }
    expect(distanceTo(0)).toBeLessThan(0.8)
    expect(distanceTo(-0.15)).toBeLessThan(0.55)
    expect(distanceTo(-0.45)).toBeGreaterThan(0.9)
  })

  it('a jump on the bank leaves the ice beside it alone', () => {
    const { yaw } = standAtIce()
    const { x, z } = sim.player.feet
    sim.player.teleport(x, z + (yaw === 0 ? 0.15 : -0.15))
    run(0.3, { yaw })
    run(STEP, { yaw, jump: true })
    expect(iceNear(run(1.2, { yaw }))).toHaveLength(0)
  })

  it('a falling rock breaks the ice', () => {
    const { yaw } = standAtIce()
    const { x, y, z } = sim.footwork.kickTarget()!.position
    const rock = [...sim.physics.items.values()].filter((i) => i.kind === 'rock').sort((a, b) => b.mass - a.mass)[0]!
    rock.body.setTranslation({ x, y: y + 1.6, z }, true)
    rock.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    expect(iceNear(run(1.2, { yaw })).length).toBeGreaterThan(0)
    rock.body.setTranslation({ x: x + 8, y: y + 1, z: zAt(x + 8, 6) }, true)
  })

  it('a blow with a stick breaks the ice', () => {
    const { yaw } = standAtIce()
    const { x, y, z } = sim.footwork.kickTarget()!.position
    const eye = sim.player.eye(1)
    const pitch = Math.atan2(y - eye.y, Math.hypot(x - eye.x, z - eye.z))
    const stick = [...sim.physics.items.values()].filter((i) => i.kind === 'stick')[0]!
    sim.gear.hands.take(stick.id)
    run(0.3, { yaw }, pitch)
    sim.gear.primaryStart()
    run(0.05, { yaw }, pitch)
    sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
    expect(iceNear(run(0.8, { yaw }, pitch)).length).toBeGreaterThan(0)
    sim.gear.putDown()
  })

  it('digging breaks the ice, and leaves no old tracks', () => {
    const { yaw } = standAtIce()
    const { x, y, z } = sim.footwork.kickTarget()!.position
    const dig = (at: { x: number; y: number; z: number }) => {
      const eye = sim.player.eye(1)
      const look = { yaw: Math.atan2(eye.x - at.x, eye.z - at.z) }
      const pitch = Math.atan2(at.y - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z))
      run(0.2, look, pitch)
      sim.gear.primaryStart()
      const events = run(0.1, look, pitch)
      sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
      return [...events, ...run(1.5, look, pitch)]
    }
    sim.gear.hands.take(sim.shovelId)
    run(0.2, { yaw })
    const events = dig({ x, y, z })
    expect(ofType(events, 'soil').length).toBeGreaterThan(0)
    expect(iceNear(events).length).toBeGreaterThan(0)

    const track = { x: 60, z: zAt(60, -7) }
    sim.player.teleport(track.x, track.z)
    run(0.3)
    run(STEP, { jump: true })
    run(1.2)
    const near = () => sim.marks.slots.filter((m) => m !== null && Math.hypot(m.x - track.x, m.z - track.z) < 0.15).length
    expect(near()).toBeGreaterThan(0)
    sim.player.teleport(track.x - 1, track.z)
    run(0.2)
    dig({ ...track, y: sim.ground.heightAt(track.x, track.z) })
    expect(near()).toBe(0)
    sim.gear.putDown()
  })

  it('walking over the stream leaves its ice whole: in such a frost it carries, and sounds of ice', () => {
    const x = 64
    const z = zAt(x, -3)
    sim.player.teleport(x, z)
    const before = holesNear(x)
    const events = run(3.2, { yaw: Math.PI, forward: 1 })
    const { feet } = sim.player
    expect(streamDistance(feet.x, feet.z)).toBeGreaterThan(-1)
    // Nothing cracked anywhere along the way.
    const alongTheWay = ofType(events, 'ice').filter(({ position }) => Math.abs(position.x - x) < 1.5 && position.z > z - 1 && position.z < feet.z + 1)
    expect(alongTheWay).toEqual([])
    // The holes of earlier kicks freeze over meanwhile.
    expect(holesNear(x)).toBeLessThanOrEqual(before)
    expect(ofType(events, 'step').map(({ surface }) => surface)).toContain('ice')
    expect(ofType(events, 'step').map(({ surface }) => surface)).not.toContain('water')
  })

  it('leaves a trail in the snow, left and right in turn, but none in the stream', () => {
    const x = 60
    sim.player.teleport(x, zAt(x, -7))
    run(0.3, { yaw: -Math.PI / 2 })
    const before = sim.marks.total
    run(2.5, { yaw: -Math.PI / 2, forward: 1 })
    const trail = sim.marks.slots.slice(before, sim.marks.total).filter((m) => m !== null)
    expect(trail.length).toBeGreaterThanOrEqual(4)
    trail.slice(1).forEach((mark, i) => expect(mark.side).not.toBe(trail[i]!.side))
    for (const mark of trail) {
      expect(mark.snow).toBeGreaterThan(0.5)
      expect(sim.water.sim.depthAt(mark.x, mark.z)).toBeLessThan(0.01)
    }
  })

  it('leaves no prints of snow where a roof keeps it away', () => {
    const [x, z] = placeIn(TOWER, TOWER.door, -1.6)
    const [toX, toZ] = placeIn(TOWER, TOWER.door, 0.6)
    sim.teleport(x, z)
    const { total } = sim.marks
    run(0.8, { forward: 1, yaw: Math.atan2(x - toX, z - toZ) })
    const made = sim.marks.slots.slice(total, sim.marks.total)
    expect(made.length).toBeGreaterThan(0)
    for (const mark of made) expect(mark?.snow ?? 0).toBe(0)
  })

  it('every mark lies under the boot that is drawn there', () => {
    const x = 62
    sim.player.teleport(x, zAt(x, -7))
    const figure = new Figure()
    const [ahead, stop, turn] = [{ yaw: -Math.PI / 2, forward: 1 }, { yaw: -Math.PI / 2 }, { yaw: 0 }]
    const last: Partial<Record<Side, BootMark>> = {}
    let seen = sim.marks.total
    let compared = 0
    const compare = (pose: FigurePose) => {
      for (const side of SIDES) {
        const mark = last[side]!
        const { position, rotation } = pose.get(`${side}:foot`)!
        const toes = rotate(rotation, vec3(0, 0, -1))
        expect(Math.hypot(position.x + toes.x * SOLE - mark.x, position.z + toes.z * SOLE - mark.z), side).toBeLessThan(SAME_STEP.place)
        expect(Math.abs(turnBetween(Math.atan2(-toes.x, -toes.z), mark.yaw)), side).toBeLessThan(SAME_STEP.yaw)
        compared++
      }
    }
    for (const intent of [stop, ahead, stop, turn]) for (let t = 0; t < 1.6; t += STEP) {
      run(STEP, intent)
      const { player } = sim
      const pose = figure.update({
        feet: player.feetAt(1), level: player.eye(1), yaw: intent.yaw, pitch: 0, motion: player.motion, grounded: player.isGrounded, stride: sim.stride,
        footing: footingAround(sim.physics, player.feetAt(1)), ...HANDS_FREE,
      }, STEP)
      for (; seen < sim.marks.total; seen++) { const mark = sim.marks.slots[seen % MARKS_KEPT]!; last[mark.side] = mark }
      // At the end of each part without a walk both feet stand still in their last marks.
      if (intent !== ahead && t > 1.3) compare(pose)
    }
    expect(compared).toBeGreaterThan(60)
  })

  it('a jump ends on both feet', () => {
    const x = 60
    sim.player.teleport(x, zAt(x, -7))
    run(0.3)
    const before = sim.marks.total
    run(STEP, { jump: true })
    run(1.2)
    const made = sim.marks.slots.slice(before, sim.marks.total)
    expect(made.map((m) => m?.side).sort()).toEqual(['left', 'right'])
  })

  it('a running jump ends on one foot, and the other one makes the next step', () => {
    const x = 60
    sim.player.teleport(x, zAt(x, -7))
    const ahead = { yaw: -Math.PI / 2, forward: 1, run: true }
    run(1, ahead)
    run(STEP, { ...ahead, jump: true })
    const before = sim.marks.total
    for (let t = 0; t < 1 && !sim.player.isGrounded; t += STEP) run(STEP, ahead)
    expect(sim.marks.total).toBe(before + 1)
    const landing = sim.player.feet.x
    run(0.6, ahead)
    const [first, second] = [sim.marks.slots[before]!, sim.marks.slots[before + 1]!]
    expect([first.side, second.side].toSorted()).toEqual(['left', 'right'])
    expect(Math.abs(first.x - landing)).toBeLessThan(0.45)
    expect(second.x - first.x).toBeGreaterThan(0.9)
  })

  it('things move with the current again where the ice is broken', () => {
    const { yaw } = standAtIce(WHOLE)
    const target = sim.footwork.kickTarget()!
    const { x, z } = target.position
    expect(sim.ice.coverAt(x, z)).toBeGreaterThan(0.5)
    for (let n = 0; n < 4; n++) { sim.footwork.kick(); run(0.7, { yaw }) }
    expect(sim.ice.coverAt(x, z)).toBeLessThan(0.3)
  })
})
