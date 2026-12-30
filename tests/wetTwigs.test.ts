import { describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../src/core/math'
import type { TreeLoad } from '../src/sim/treeLoad'
import { WetTwigs, type TwigWeather } from '../src/sim/wetTwigs'
import type { TreePlacement } from '../src/world/layout'
import { speciesIndex } from '../src/world/treeSkeleton'
import { TreeIndex } from '../src/world/woods'

const STEP = 1 / 60
const SOAKED: TreeLoad = { wet: 1, snow: 0 }
const RAIN: TwigWeather = { rainRate: 1, foliage: 1, understorey: 1 }
const MIST: TwigWeather = { ...RAIN, rainRate: 0 }
const UPRIGHT = 1.64
const WALK = 2.1

const treeOf = (species: string): TreePlacement => ({ id: 5, species: speciesIndex(species), shape: 0, x: 0, y: 0, z: 0, yaw: 0, scale: 1, leanX: 0, leanZ: 0 })

/** One tree in the middle, and somebody who goes past it along +x, an arm's length beside its stem. */
const besideTree = ({ species = 'sapling', load = SOAKED, weather = RAIN }: { species?: string; load?: TreeLoad; weather?: TwigWeather } = {}) => {
  const twigs = new WetTwigs(new TreeIndex([treeOf(species)]), () => load)
  const brush = (feet: Vec3, eyes = UPRIGHT, walker = 0) => twigs.brushedBy(walker, { feet, eyes }, weather)
  const at = (...body: Parameters<typeof brush>) => brush(...body).sprinkles
  const pass = ({ eyes = UPRIGHT, speed = WALK, walker = 0 } = {}) => {
    const fallen: { readonly position: Vec3; readonly drops: number; readonly x: number }[] = []
    for (let x = -2; x < 2; x += speed * STEP) {
      twigs.step(STEP, weather)
      fallen.push(...at(vec3(x, 0, 0.35), eyes, walker).map((sprinkle) => ({ ...sprinkle, x })))
    }
    return fallen
  }
  const wait = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) twigs.step(STEP, weather) }
  /** What the body goes along on the way past the tree, metres, and in how many steps something touches the face. */
  const touch = ({ eyes = UPRIGHT, speed = WALK } = {}) => {
    const all = Array.from({ length: Math.round(4 / (speed * STEP)) }, (_, n) => brush(vec3(-2 + n * speed * STEP, 0, 0.35), eyes))
    const sum = (of: 'leaves' | 'twigs'): number => all.reduce((total, brushed) => total + brushed[of], 0)
    return { leaves: sum('leaves'), twigs: sum('twigs'), faces: all.flatMap(({ face }) => (face ? [face] : [])) }
  }
  return { at, pass, touch, wait }
}
const dropsOf = (fallen: readonly { readonly drops: number }[]): number => fallen.reduce((sum, { drops }) => sum + drops, 0)

describe('wet twigs', () => {
  it('let go of their water where a body goes through them', () => {
    const fallen = besideTree().pass()
    expect(dropsOf(fallen)).toBeGreaterThan(60)
    for (const { position, x } of fallen) {
      expect(Math.hypot(position.x - x, position.z - 0.35)).toBeLessThan(1.2)
      expect(position.y).toBeGreaterThan(0)
      expect(position.y).toBeLessThan(3)
    }
  })

  it('have nothing to let go of when they are dry', () => {
    expect(besideTree({ load: { wet: 0, snow: 0 } }).pass()).toEqual([])
  })

  it('drop less in mist than in rain', () => {
    const [rain, mist] = [SOAKED, { wet: 0.6, snow: 0 }].map((load) => dropsOf(besideTree({ load }).pass()))
    expect(mist!).toBeGreaterThan(20)
    expect(mist!).toBeLessThan(rain! * 0.8)
  })

  it('drop less without leaves', () => {
    const [leafy, bare] = [1, 0].map((understorey) => dropsOf(besideTree({ weather: { ...RAIN, understorey } }).pass()))
    expect(bare!).toBeGreaterThan(5)
    expect(bare!).toBeLessThan(leafy! * 0.5)
  })

  it('hang still while somebody stands among them', () => {
    const { at, wait } = besideTree()
    at(vec3(0.2, 0, 0.35))
    wait(20)
    for (let n = 0; n < 60; n++) expect(at(vec3(0.2, 0, 0.35))).toEqual([])
  })

  it('do not notice that the body of somebody who stands creeps by a hair', () => {
    const { at } = besideTree()
    for (let n = 0; n < 600; n++) expect(at(vec3(0.2 + n * 0.0001, 0, 0.35))).toEqual([])
  })

  it('are empty after somebody went through, until rain has filled them again', () => {
    const { pass, wait } = besideTree()
    const first = dropsOf(pass())
    expect(dropsOf(pass())).toBeLessThan(first * 0.35)
    wait(60)
    expect(dropsOf(pass())).toBeGreaterThan(first * 0.8)
  })

  it('fill more slowly in mist', () => {
    const { pass, wait } = besideTree({ weather: MIST })
    const first = dropsOf(pass())
    wait(20)
    expect(dropsOf(pass())).toBeLessThan(first * 0.6)
  })

  it('drop as much for somebody who runs as for somebody who sneaks', () => {
    const [slow, fast] = [1, 4.3].map((speed) => dropsOf(besideTree().pass({ speed })))
    expect(fast! / slow!).toBeGreaterThan(0.7)
    expect(fast! / slow!).toBeLessThan(1.4)
  })

  it('above somebody who ducks stay wet', () => {
    // The lowest twigs of a hazel hang at the height of the chin.
    expect(besideTree({ species: 'hazel' }).pass({ eyes: 0.86 })).toEqual([])
    expect(dropsOf(besideTree({ species: 'hazel' }).pass())).toBeGreaterThan(20)
  })

  it('ahead of somebody who walks into them are shaken too, where they can be seen', () => {
    const ahead = besideTree().pass().filter(({ position, x }) => position.x - x > 0.4)
    expect(dropsOf(ahead)).toBeGreaterThan(20)
  })

  it('are the same ones for everybody', () => {
    const { pass } = besideTree()
    const first = dropsOf(pass())
    expect(dropsOf(pass({ walker: 1 }))).toBeLessThan(first * 0.35)
  })

  it('do not notice somebody who jumps to another place', () => {
    const { at } = besideTree()
    at(vec3(-6, 0, 0.35))
    expect(at(vec3(0.2, 0, 0.35))).toEqual([])
  })

  it('of tall trees are out of reach', () => {
    expect(besideTree({ species: 'oak' }).pass()).toEqual([])
    expect(besideTree({ species: 'oak' }).touch()).toEqual({ leaves: 0, twigs: 0, faces: [] })
  })
})

describe('twigs that somebody goes through', () => {
  const DRY: TreeLoad = { wet: 0, snow: 0 }

  it('are touched when they are dry, too: leaves in summer, bare twigs in winter', () => {
    const [summer, winter] = [1, 0].map((understorey) => besideTree({ load: DRY, weather: { ...MIST, understorey } }).touch())
    expect(summer!.leaves).toBeGreaterThan(1)
    expect(summer!.twigs).toBeLessThan(summer!.leaves * 0.2)
    expect(winter!.leaves).toBeLessThan(0.01)
    expect(winter!.twigs).toBeGreaterThan(1)
  })

  it('are as many for somebody who runs as for somebody who sneaks', () => {
    const [slow, fast] = [1, 4.3].map((speed) => besideTree().touch({ speed }).leaves)
    expect(fast! / slow!).toBeGreaterThan(0.8)
    expect(fast! / slow!).toBeLessThan(1.25)
  })

  it('brush the face at the height of the eyes, and carry snow there in winter', () => {
    const { faces } = besideTree({ load: { wet: 0, snow: 0.7 } }).touch()
    expect(faces.length).toBeGreaterThan(3)
    for (const { position, leaves, snow } of faces) {
      expect(Math.abs(position.y - UPRIGHT)).toBeLessThan(0.45)
      expect(leaves).toBeGreaterThan(0.5)
      expect(snow).toBe(0.7)
    }
  })

  it('leave the face of somebody alone who ducks below them', () => {
    expect(besideTree({ species: 'hazel' }).touch({ eyes: 0.86 })).toEqual({ leaves: 0, twigs: 0, faces: [] })
  })

  it('are not touched by somebody who stands', () => {
    const { touch } = besideTree()
    touch()
    expect(touch({ speed: 0.05 }).leaves).toBe(0)
  })
})
