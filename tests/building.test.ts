import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { add, distance, length, vec3, type Vec3 } from '../src/core/math'
import { readWalk, writeWalk } from '../src/game/savedWalk'
import { Simulation, type GameEvent } from '../src/game/simulation'
import { Building } from '../src/game/systems/building'
import { loadRapier, STEP, type Item } from '../src/physics/physicsWorld'
import { touchedByThing } from '../src/physics/touching'
import { createLayout } from '../src/world/layout'

const layout = createLayout(7)
/** Number of the first thing that a test brings along. */
const OWN = 900_000
let sim: Simulation
let next = OWN
let home: Vec3

/** Only what falls and what is built: the water and the animals of the whole forest would take a hundred times as long. */
const run = (seconds: number): readonly GameEvent[] => {
  for (let t = 0; t < seconds; t += STEP) {
    sim.physics.step()
    sim.get(Building).step()
  }
  return sim.takeEvents()
}
const heightAt = (x: number, z: number): number => sim.ground.heightAt(x, z)
/** Lying along the stream, `up` metres above the ground at `home`. */
const lay = (kind: 'stick' | 'branch' | 'rock', dx: number, up: number, dz: number, turn = 0): Item => {
  const [x, z] = [home.x + dx, home.z + dz]
  const item = sim.physics.addItem({ id: next++, kind, variant: 0, scale: 1 }, vec3(x, heightAt(home.x, home.z) + up, z), { x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) })
  // It is one of the things around the player now.
  sim.physics.gather(home.x)
  return item
}
const daub = () => sim.get(Building).daub
const isFast = (item: Item): boolean => sim.physics.isFast(item)
/** Lowered until it lies on something, and held there. */
const setDown = (item: Item): void => {
  sim.physics.setFast(item, true)
  const building = sim.get(Building)
  while (touchedByThing(sim.physics, item, heightAt, building.lumpAt).length === 0) {
    item.body.setTranslation(add(item.body.translation(), vec3(0, -0.01, 0)), true)
    sim.physics.step()
  }
}
/** Soil on the ground around the place where it all happens, cubic metres. */
const soilAt = (): number => {
  let sum = 0
  for (let dx = -1.5; dx < 1.5; dx += CELL) for (let dz = -1.5; dz < 1.5; dz += CELL) sum += heightAt(home.x + dx, home.z + dz) * CELL * CELL
  return sum
}
const CELL = 0.05

/** The most level spot around the player where nothing lies and stands. */
const levelSpot = (): Vec3 => {
  const { feet } = sim.player
  const places = Array.from({ length: 400 }, (_, n) => vec3(feet.x + ((n % 20) - 10) * 0.4, 0, feet.z + (Math.floor(n / 20) - 10) * 0.4))
  const things = [...[...sim.physics.items.values()].map(({ body }) => body.translation()), ...layout.trees, ...layout.boulders, feet]
  const isFree = (at: Vec3): boolean => things.every(({ x, z }) => Math.hypot(x - at.x, z - at.z) > 1) && sim.water.sim.depthAt(at.x, at.z) < 0.001
  const slope = ({ x, z }: Vec3): number => Math.max(...[[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].map(([dx, dz]) => Math.abs(heightAt(x + dx!, z + dz!) - heightAt(x, z))))
  return places.filter(isFree).toSorted((a, b) => slope(a) - slope(b))[0]!
}

describe('building', () => {
  // The world is built once: every test clears away what it brought along.
  beforeAll(async () => {
    await loadRapier()
    sim = new Simulation(layout, { ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'fog' }, { settleSeconds: 0.5, waterSeconds: 0.5 })
    home = levelSpot()
  }, 60_000)
  afterEach(() => {
    for (const item of sim.physics.items.values()) if (item.id >= OWN) sim.physics.setStored(item, true)
    daub().apply([...daub().all].map((lump) => ({ ...lump, volume: -lump.volume })))
    run(0.6)
  })

  it('what stands is left alone when nothing has changed, also once the player has gone far away', () => {
    const stick = lay('stick', 0, 0.1, 0)
    run(2)
    daub().put(stick.body.translation(), vec3(0, 1, 0), 0.017)
    run(1)
    const asked = vi.spyOn(sim.companions, 'keeps')
    run(1)
    const calm = asked.mock.calls.length
    // Its things are no longer among those around the player.
    sim.physics.gather(home.x + 150)
    run(2)
    // Only the water asks, twice a second, and there is one lump.
    expect(asked.mock.calls.length - calm).toBeLessThanOrEqual(5)
    expect(isFast(stick)).toBe(true)
    asked.mockRestore()
    sim.physics.gather(home.x)
  })

  it('mud does not hold what somebody has in their hands', () => {
    const branch = lay('branch', 0, 0.2, 0)
    run(2)
    const { hands } = sim.gear
    const held = vi.spyOn(hands, 'things', 'get').mockReturnValue([branch])
    daub().put(branch.body.worldCom(), vec3(0, 1, 0), 0.017)
    expect(isFast(branch)).toBe(false)
    held.mockRestore()
  })

  it('mud holds the wood that it is thrown on', () => {
    const stick = lay('stick', 0, 0.1, 0)
    run(2)
    expect(isFast(stick)).toBe(false)
    daub().put(stick.body.worldCom(), vec3(0, 1, 0), 0.008)
    expect(isFast(stick)).toBe(true)
    const before = stick.body.translation()
    run(1)
    expect(isFast(stick)).toBe(true)
    expect(distance(stick.body.translation(), before)).toBe(0)
  })

  it('a stick high up falls when what it lies on is taken away, and the mud on it falls with it', () => {
    const [left, right] = [lay('rock', -0.35, 0.15, 0), lay('rock', 0.35, 0.15, 0)]
    run(1.5)
    const stick = lay('stick', 0, 0.8, 0)
    setDown(stick)
    daub().put(stick.body.worldCom(), vec3(0, 1, 0), 0.008)
    expect(isFast(stick)).toBe(true)
    run(1)
    expect(isFast(stick)).toBe(true)
    const soil = soilAt()
    for (const rock of [left, right]) if (!isFast(rock)) sim.physics.setStored(rock, true)
    const events = run(1.5)
    expect(isFast(stick)).toBe(false)
    expect(daub().count).toBe(0)
    expect(events.some((event) => event.type === 'soil' && event.action === 'crumble')).toBe(true)
    expect(soilAt() - soil).toBeCloseTo(0.008, 3)
  })

  it('wood without mud falls as well when the loose stone below it is taken away', () => {
    const stone = lay('rock', 0, 0.15, 0)
    run(1.5)
    const stick = lay('stick', 0, 0.8, 0)
    setDown(stick)
    // Once more with its middle above the point where it touches the stone.
    const { at } = touchedByThing(sim.physics, stick, heightAt, sim.get(Building).lumpAt)[0]!
    const middle = stick.body.worldCom()
    stick.body.setTranslation(add(stick.body.translation(), vec3(at.x - middle.x, 0.3, at.z - middle.z)), true)
    sim.physics.step()
    setDown(stick)
    // Something changes beside it, but it lies well.
    sim.ground.heap(home.x + 1, home.z, 0.001)
    run(1.5)
    expect(isFast(stone)).toBe(false)
    expect(isFast(stick)).toBe(true)
    sim.physics.setStored(stone, true)
    run(1)
    expect(isFast(stick)).toBe(false)
  })

  it('a stone that lies on mud does not hold it in the air', () => {
    // What the test before has stirred up is over.
    run(1)
    const up = 1
    // A bowl, so that it does not roll off.
    const bowl = [[0, 0, 0], [0.3, 0.1, 0], [-0.3, 0.1, 0], [0, 0.1, 0.3], [0, 0.1, -0.3]] as const
    for (const [x, y, z] of bowl) daub().put(vec3(home.x + x, heightAt(home.x, home.z) + up + y, home.z + z), vec3(0, 1, 0), 0.017)
    run(0.1)
    const stone = lay('rock', 0, up + 0.35, 0)
    run(2)
    expect(stone.body.translation().y - heightAt(home.x, home.z)).toBeGreaterThan(up)
    expect(isFast(stone)).toBe(false)
    sim.ground.heap(home.x, home.z, 0.001)
    run(1.5)
    expect(daub().count).toBe(0)
    expect(stone.body.translation().y - heightAt(home.x, home.z)).toBeLessThan(up / 2)
  })

  it('mud that sticks to nothing falls down', () => {
    daub().put(vec3(home.x, heightAt(home.x, home.z) + 1, home.z), vec3(0, 0, 1), 0.01)
    sim.ground.heap(home.x, home.z, 0.001)
    run(1)
    expect(daub().count).toBe(0)
  })

  it('a kick at mud breaks a piece off, and wood without mud is knocked over', () => {
    const stick = lay('stick', 0, 0.1, 0)
    run(2)
    daub().put(stick.body.worldCom(), vec3(0, 1, 0), 0.02)
    const volume = daub().volume()
    const position = stick.body.worldCom()
    const strike = () => {
      run(2 * STEP)
      sim.get(Building)['strike']({ target: { type: 'item', id: stick.id }, position } as never)
    }
    strike()
    expect(daub().volume()).toBeLessThan(volume * 0.7)
    for (let n = 0; n < 6 && daub().count > 0; n++) strike()
    expect(daub().count).toBe(0)
    expect(isFast(stick)).toBe(true)
    strike()
    expect(isFast(stick)).toBe(false)
    expect(length(stick.body.linvel())).toBeGreaterThan(0.3)
  })

  it('hundreds of lumps in one place, which nobody throws by hand, do not stop the game when one of them goes', () => {
    const at = add(home, vec3(0, heightAt(home.x, home.z) - home.y + 1.5, 0))
    const pile = Array.from({ length: 600 }, (_, n) => ({ at: add(at, vec3((n % 10) / 1000, Math.floor(n / 10) / 1000, 0)), out: vec3(0, 1, 0), volume: 0.05 }))
    daub().apply(pile)
    run(0.5)
    daub().apply([{ ...pile[0]!, volume: -0.05 }])
    let worst = 0
    for (let t = 0; t < 1.5; t += STEP) {
      const start = performance.now()
      run(STEP / 2)
      worst = Math.max(worst, performance.now() - start)
    }
    // It was ten seconds and more. The limit is for busy computers.
    expect(worst).toBeLessThan(600)
    // They come down, but not all at once.
    expect(daub().count).toBeLessThan(pile.length - 1)
    expect(daub().count).toBeGreaterThan(500)
  })

  it('what was built is there again after a reload', () => {
    const stick = lay('stick', 0, 0.1, 0)
    run(2)
    daub().put(stick.body.worldCom(), vec3(0, 1, 0), 0.02)
    run(0.5)
    const saved = sim.remember({ yaw: 0, pitch: 0 })
    expect(saved.mud).toHaveLength(1)
    expect(readWalk(writeWalk({ ...saved, things: [] }), layout)!.mud).toEqual([...daub().all])
  })

  it('costs nothing while nothing changes', () => {
    const sticks = [0, 0.3, 0.6].map((dx) => lay('stick', dx, 0.1, 0, Math.PI / 2))
    run(2)
    for (const stick of sticks) daub().put(add(stick.body.worldCom(), vec3(0, 0.02, 0)), vec3(0, 1, 0), 0.008)
    run(1)
    expect(sim.get(Building)['doubts']).toHaveLength(0)
  })
})
