import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { Look } from '../src/config/fauna'
import { createRandom } from '../src/core/random'
import { MODELS } from '../src/render/animals/models'
import { ownGeometry } from '../src/render/animals/ownGeometry'
import { Puppet } from '../src/render/animals/puppet'
import { legJoints, LEGS } from '../src/render/animals/quadruped'
import { buildBody } from '../src/render/animals/shells'
import { Trail } from '../src/render/animals/trail'
import { individual } from '../src/sim/fauna/individual'
import type { Animal } from '../src/sim/fauna/route'
import { range } from './measures'

const STEP = 1 / 60
/** As the simulation lets animals gain and lose speed, metres per second in a second. */
const [GAIN, LOSS] = [5, 15]
/** Height of the hips, metres: what counts as near the ground and as far depends on the size of the animal. */
const LEG: Partial<Record<Look, number>> = { roeDoe: 0.62, boar: 0.5, fox: 0.33, hare: 0.19, squirrel: 0.056, hedgehog: 0.042, piglet: 0.2, fawn: 0.62 }
/** A sole below this is on the ground, and one that stands may drift this far, in parts of the leg. */
const [DOWN, DRIFT] = [0.02, 0.06]

type Place = readonly [x: number, y: number, z: number]
/** Height of the ground at a place. */
type Land = (x: number, z: number) => number
/**
 * `spine`: how far the back is bent; `tipped`: how far the chest and the head are tipped up, and `leaning`: how far the chest leans to its right, as
 * the world sees them, radians. `soles` and `tops` belong to the same legs, `above` is how high the soles are above the ground.
 */
interface Picture {
  readonly soles: readonly Place[]; readonly tops: readonly Place[]; readonly above: readonly number[]; readonly at: Place; readonly speed: number; readonly spine: number
  readonly head: Place; readonly tipped: readonly [chest: number, head: number]; readonly leaning: number; readonly heading: number
}

/** One animal, moved along over the ground as the picture of the game moves it. */
const stage = (look: Look, size: readonly [number, number, number] = [1, 1, 1], land: Land = () => 0) => {
  const body = MODELS[look].body()
  const puppet = new Puppet(ownGeometry(buildBody(body), individual(createRandom(3), look)), new THREE.MeshBasicMaterial(), body.joints, MODELS[look].sizes)
  const pose = MODELS[look].actor(body.joints, 0.3)
  const { mesh } = puppet
  mesh.scale.set(...size)
  const boneOf = (name: string): THREE.Bone => mesh.skeleton.bones[body.joints.findIndex((joint) => joint.name === name)]!
  // Straight below the lowest joint of every leg, on the ground when it stands.
  const soles = LEGS.map((leg) => {
    const name = legJoints(leg)[3]
    return { bone: boneOf(name), top: boneOf(legJoints(leg)[0]), below: new THREE.Vector3(0, -body.joints.find((joint) => joint.name === name)!.at[1], 0) }
  })
  const trail = new Trail()
  const places = (v: THREE.Vector3): Place => [v.x, v.y, v.z]
  const tippedUp = (bone: THREE.Bone): number => Math.asin(new THREE.Vector3(1, 0, 0).transformDirection(bone.matrixWorld).y)
  const leaningRight = (bone: THREE.Bone): number => -Math.asin(new THREE.Vector3(0, 0, 1).transformDirection(bone.matrixWorld).y)
  let [time, heading, speed] = [0, 0, 0]
  const floor = (ahead: number, right: number): number => {
    const { x, y, z } = mesh.position
    const [sin, cos, along, aside] = [Math.sin(heading), Math.cos(heading), ahead * size[0], right * size[2]]
    return (land(x + cos * along + sin * aside, z - sin * along + cos * aside) - y) / size[1]
  }
  mesh.position.y = land(0, 0)

  /** `turning`: radians per second to the left; `dt`: seconds from one picture to the next. */
  const go = (action: Animal['action'], wanted: number, seconds: number, turning = 0, dt = STEP): readonly Picture[] => Array.from({ length: Math.round(seconds / dt) }, () => {
    time += dt
    speed += Math.max(-LOSS * dt, Math.min(GAIN * dt, wanted - speed))
    heading += turning * dt
    mesh.position.x += Math.cos(heading) * speed * dt
    mesh.position.z -= Math.sin(heading) * speed * dt
    mesh.position.y = land(mesh.position.x, mesh.position.z)
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading)
    puppet.rest()
    pose(puppet, { action, speed, travelled: 0, time, seed: 0.3, carriage: 0, toward: 0, dt, step: trail.follow(mesh.position, mesh.quaternion), size, floor })
    puppet.settle(dt, () => false)
    mesh.updateMatrixWorld(true)
    const feet = soles.map(({ bone, below }) => places(bone.localToWorld(below.clone())))
    return {
      soles: feet, tops: soles.map(({ top }) => places(top.getWorldPosition(new THREE.Vector3()))), above: feet.map(([x, y, z]) => y - land(x, z)), at: places(mesh.position), speed,
      spine: boneOf('chest').rotation.z, head: places(boneOf('head').getWorldPosition(new THREE.Vector3())), tipped: [tippedUp(boneOf('chest')), tippedUp(boneOf('head'))],
      leaning: leaningRight(boneOf('chest')), heading,
    }
  })
  /** Somewhere else at once, as when it is put in another place. */
  const jump = (metres: number): void => { mesh.position.x += metres; mesh.position.y = land(mesh.position.x, mesh.position.z) }
  return { go, jump, leg: LEG[look]! * size[1] }
}

/** Every time a foot stood: the places of its sole from touching the ground to leaving it. */
const stands = (pictures: readonly Picture[], foot: number, low: number): readonly (readonly Place[])[] => {
  const all: Place[][] = []
  let isDown = false
  let before = Infinity
  for (const { soles, above } of pictures) {
    // It leaves the ground between two pictures: one that has begun to rise is on its way.
    const isRising = above[foot]! - before > low * 0.25
    const isStanding = above[foot]! < low && !isRising
    if (isStanding) (isDown ? all.at(-1)! : all[all.push([]) - 1]!).push(soles[foot]!)
    isDown = isStanding
    before = above[foot]!
  }
  return all
}
const driftOf = (stand: readonly Place[]): number => Math.max(...stand.map(([x, , z]) => Math.hypot(x - stand[0]![0], z - stand[0]![2])))
const onGround = ({ above }: Picture, low: number): readonly boolean[] => above.map((y) => y < low)
const share = (pictures: readonly Picture[], is: (picture: Picture) => boolean): number => pictures.filter(is).length / pictures.length
/** Steps of one foot in a second, and metres from one to the next. */
const paceOf = (pictures: readonly Picture[], low: number): readonly [perSecond: number, metres: number] => {
  const landings = pictures.flatMap(({ above, at }, n) => (n > 0 && above[0]! < low && pictures[n - 1]!.above[0]! >= low ? [{ n, x: at[0] }] : []))
  const [first, last, steps] = [landings[0]!, landings.at(-1)!, landings.length - 1]
  return [steps / ((last.n - first.n) * STEP), (last.x - first.x) / steps]
}

/** Every foot is put down again and again, at every step, and stays where it was put. */
const expectPlanted = (pictures: readonly Picture[], leg: number): void => {
  for (const foot of [0, 1, 2, 3]) {
    const low = leg * DOWN
    const all = stands(pictures, foot, low)
    expect(all.length, `foot ${foot}`).toBeGreaterThan(2)
    for (const stand of all.slice(1, -1)) expect(driftOf(stand), `foot ${foot}`).toBeLessThan(leg * DRIFT)
    // One that hovers over the ground for a step is missing for twice as long as usual.
    const missing = pictures.flatMap(({ above }, n) => (above[foot]! < low ? [n] : [])).map((n, i, down) => n - (down[i - 1] ?? n)).filter((gap) => gap > 1)
    expect(Math.max(...missing), `foot ${foot} is in the air for so many pictures`).toBeLessThan(missing.toSorted((x, y) => x - y)[Math.floor(missing.length / 2)]! * 1.6 + 2)
  }
}

const WAYS: readonly (readonly [Look, Animal['action'], number])[] = [
  ['roeDoe', 'walk', 1.05], ['roeDoe', 'trot', 3], ['roeDoe', 'run', 8.5], ['fawn', 'walk', 1.05], ['boar', 'walk', 0.95], ['boar', 'trot', 2.6], ['boar', 'run', 6.5], ['piglet', 'trot', 2.6],
  ['fox', 'walk', 1.1], ['fox', 'trot', 2.7], ['fox', 'run', 8], ['hare', 'hop', 1.1], ['hare', 'run', 10], ['squirrel', 'hop', 1.7], ['squirrel', 'run', 4.2], ['squirrel', 'climb', 2.6], ['hedgehog', 'walk', 0.2],
]

describe('the step of a body between two pictures', () => {
  const [position, turned, up] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)]

  it('is nothing the first time, wherever the body is', () => {
    const step = new Trail().follow(position.set(30, 2, -8), turned.setFromAxisAngle(up, 1.2))
    expect([step.along, step.aside, step.turn]).toEqual([0, 0, 0])
  })

  it('is measured as the body sees it: ahead, to its right, and turned to the left', () => {
    const trail = new Trail()
    // It looks toward -z, a quarter turn to the left of +x.
    trail.follow(position.set(0, 0, 0), turned.setFromAxisAngle(up, Math.PI / 2))
    const ahead = trail.follow(position.set(0, 0, -2), turned)
    expect(ahead.along).toBeCloseTo(2)
    expect(ahead.aside).toBeCloseTo(0)
    expect(ahead.turn).toBeCloseTo(0)
    // To its right is +x now.
    expect(trail.follow(position.set(0.5, 0, -2), turned).aside).toBeCloseTo(0.5)
    const turning = trail.follow(position, turned.setFromAxisAngle(up, Math.PI / 2 + 0.3))
    expect(turning.turn).toBeCloseTo(0.3)
    expect(Math.hypot(turning.along, turning.aside)).toBeCloseTo(0)
  })
})

describe('animals on their way', () => {
  it.each(WAYS)('%s, %s: a foot on the ground stays where it stands', (look, action, speed) => {
    const { go, leg } = stage(look)
    go(action, speed, 2.5)
    const pictures = go(action, speed, 3)
    expectPlanted(pictures, leg)
    for (const foot of [0, 1, 2, 3]) {
      expect(Math.min(...pictures.map(({ soles }) => soles[foot]![1])), `foot ${foot}`).toBeGreaterThan(-leg * 0.03)
      expect(Math.max(...pictures.map(({ soles }) => soles[foot]![1])), `foot ${foot}`).toBeGreaterThan(leg * 0.06)
    }
  })

  it('no two are built alike, and still nobody slides', () => {
    const { go, leg } = stage('roeDoe', [1.1, 0.93, 1.12])
    go('walk', 1.05, 2.5)
    const pictures = go('walk', 1.05, 3)
    expectPlanted(pictures, leg)
  })

  it('a walking deer always has feet on the ground, a trotting one two across the body, a fleeing one flies', () => {
    const { go, leg } = stage('roeDoe')
    const low = leg * DOWN
    go('walk', 1.05, 2)
    const walk = go('walk', 1.05, 3)
    expect(Math.min(...walk.map((picture) => onGround(picture, low).filter(Boolean).length))).toBeGreaterThanOrEqual(2)
    go('trot', 3, 2)
    const trot = go('trot', 3, 3)
    // Front right with hind left, front left with hind right.
    expect(share(trot, (picture) => { const [fr, fl, hr, hl] = onGround(picture, low); return fr === hl && fl === hr })).toBeGreaterThan(0.85)
    expect(share(trot, (picture) => { const [fr, fl] = onGround(picture, low); return fr === true && fl === true })).toBeLessThan(0.1)
    go('run', 8.5, 3)
    const run = go('run', 8.5, 3)
    expect(share(run, (picture) => onGround(picture, low).every((is) => !is))).toBeGreaterThan(0.1)
    // Hind feet push together, front feet land together.
    expect(share(run, (picture) => { const [, , hr, hl] = onGround(picture, low); return hr === hl })).toBeGreaterThan(0.7)
  })

  it('the faster, the longer and the quicker the steps', () => {
    const { go, leg } = stage('roeDoe')
    const low = leg * DOWN
    const paces = ([['walk', 0.6], ['walk', 1.05], ['trot', 3], ['run', 8.5]] as const).map(([action, speed]) => {
      go(action, speed, 2.5)
      return paceOf(go(action, speed, 4), low)
    })
    for (let n = 1; n < paces.length; n++) {
      expect(paces[n]![0]).toBeGreaterThan(paces[n - 1]![0])
      expect(paces[n]![1]).toBeGreaterThan(paces[n - 1]![1])
    }
    // A roe deer at a walk: about one stride in a second, most of a metre long.
    expect(paces[1]![0]).toBeGreaterThan(0.9)
    expect(paces[1]![0]).toBeLessThan(1.6)
    expect(paces[3]![1]).toBeGreaterThan(2.2)
  })

  it('a deer that stops puts all feet down and stands still', () => {
    const { go, leg } = stage('roeDoe')
    go('walk', 1.05, 3.2)
    go('stand', 0, 2.5)
    const still = go('stand', 0, 1)
    for (const picture of still) expect(onGround(picture, leg * DOWN)).toEqual([true, true, true, true])
    for (const foot of [0, 1, 2, 3]) expect(driftOf(still.map(({ soles }) => soles[foot]!))).toBeLessThan(0.004)
  })

  it('setting off, changing pace and stopping never jerks a foot', () => {
    const { go, leg } = stage('roeDoe')
    const pictures = [...go('graze', 0, 1), ...go('walk', 1.05, 2), ...go('trot', 3, 2), ...go('run', 8.5, 3), ...go('walk', 1.05, 3), ...go('watch', 0, 2)]
    pictures.slice(1).forEach((picture, n) => {
      const before = pictures[n]!
      // Seen from the body, no foot is faster than the swing of a leg at this speed.
      const most = (picture.speed * 3.2 + leg * 4) * STEP
      picture.soles.forEach((sole, foot) => {
        const old = before.soles[foot]!
        const moved = Math.hypot(sole[0] - picture.at[0] - (old[0] - before.at[0]), sole[1] - old[1], sole[2] - picture.at[2] - (old[2] - before.at[2]))
        expect(moved, `picture ${n}, foot ${foot}`).toBeLessThan(most)
      })
    })
  })

  it('on a bend the feet still stand', () => {
    const { go, leg } = stage('roeDoe')
    // A circle of three metres.
    go('walk', 1.05, 3, 0.35)
    expectPlanted(go('walk', 1.05, 4, 0.35), leg)
  })

  it('a fleeing deer arches and stretches its back, a walking one keeps it still, and the head is calmer than the body', () => {
    const { go } = stage('roeDoe')
    go('walk', 1.05, 2)
    expect(range(go('walk', 1.05, 3).map(({ spine }) => spine))).toBeLessThan(0.05)
    go('run', 8.5, 3)
    const run = go('run', 8.5, 3)
    expect(range(run.map(({ spine }) => spine))).toBeGreaterThan(0.15)
    expect(range(run.map(({ spine }) => spine))).toBeLessThan(0.6)
    // The chest tips up and down with every leap; the head stays nearly level above it.
    expect(range(run.map(({ tipped }) => tipped[1]))).toBeLessThan(range(run.map(({ tipped }) => tipped[0])) * 0.5)
  })

  it('a hare that sat gets up onto its feet again', () => {
    const { go, leg } = stage('hare')
    go('hop', 1.1, 2)
    go('sit', 0, 3)
    go('hop', 1.1, 2)
    expectPlanted(go('hop', 1.1, 2), leg)
  })

  it('who stops to feed lowers its head softly, not in one picture', () => {
    const { go } = stage('roeDoe')
    const walking = go('walk', 1.05, 3).at(-1)!
    const feeding = go('graze', 0, 2)
    // Nose down: by how much the head is tipped.
    const [from, first, last] = [walking.tipped[1], feeding[0]!.tipped[1], feeding.at(-1)!.tipped[1]]
    expect(from - last).toBeGreaterThan(0.5)
    expect(from - first).toBeLessThan((from - last) * 0.3)
  })

  it('put somewhere else, it stands there on its feet and does not reach back for the old place', () => {
    const { go, jump, leg } = stage('roeDoe')
    const before = go('walk', 1.05, 3).at(-1)!
    jump(10)
    const after = go('walk', 1.05, 0.5)
    for (const picture of after) {
      picture.soles.forEach((sole, foot) => {
        const was = before.soles[foot]!
        expect(Math.abs(sole[0] - picture.at[0] - (was[0] - before.at[0])), `foot ${foot}`).toBeLessThan(leg)
      })
      expect(Math.abs(picture.head[1] - before.head[1])).toBeLessThan(leg * 0.2)
    }
  })

  it.each([['squirrel', 'run', 4.2], ['hare', 'run', 10], ['roeDoe', 'run', 8.5]] as const)('%s, %s with 20 pictures a second: legs still step, far ahead and far behind', (look, action, speed) => {
    const { go, leg } = stage(look)
    go(action, speed, 2, 0, 1 / 20)
    const pictures = go(action, speed, 3, 0, 1 / 20)
    for (const foot of [0, 1, 2, 3]) {
      const ahead = pictures.map(({ soles, at }) => soles[foot]![0] - at[0])
      expect(Math.max(...ahead) - Math.min(...ahead), `foot ${foot}`).toBeGreaterThan(leg * 0.6)
      expect(Math.max(...pictures.map(({ soles }) => soles[foot]![1])), `foot ${foot}`).toBeGreaterThan(leg * 0.06)
    }
  })
})

describe('animals on a slope', () => {
  /** Rise for one metre ahead, and for one metre to the right of somebody who goes along +x. */
  const slope = (ahead: number, right = 0): Land => (x, z) => x * ahead + z * right
  /** A forest floor: no two steps are at the same height. */
  const uneven = (ahead: number): Land => (x, z) => x * ahead + 0.035 * Math.sin(x * 5.1) + 0.03 * Math.sin(z * 11 + x * 2.3)
  const middle = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length
  const SLOPES = [['uphill', slope(0.5)], ['downhill', slope(-0.5)], ['along a hillside', slope(0, 0.5)], ['across one', slope(-0.3, -0.35)], ['over uneven ground', uneven(0.2)]] as const
  const WALKERS = [['roeDoe', 'walk', 0.8], ['boar', 'walk', 0.7], ['fox', 'trot', 2.2], ['hare', 'hop', 1], ['squirrel', 'hop', 1.4], ['hedgehog', 'walk', 0.18]] as const

  it.each(SLOPES.flatMap(([where, land]) => WALKERS.map(([look, action, speed]) => ({ look, action, speed, where, land }))))('$look, $action, $where: every foot stands on the ground, and stays there', ({ look, action, speed, land }) => {
    // Uneven ground for a deer is a mountain range for a hedgehog.
    const scale = Math.min(1, LEG[look]! / 0.33)
    const { go, leg } = stage(look, [1, 1, 1], (x, z) => land(x / scale, z / scale) * scale)
    go(action, speed, 2.5)
    const pictures = go(action, speed, 3)
    expectPlanted(pictures, leg)
    // Short legs cannot fold as far as they should: nobody sees three millimetres in the leaves.
    for (const foot of [0, 1, 2, 3]) expect(Math.min(...pictures.map(({ above }) => above[foot]!)), `foot ${foot}`).toBeGreaterThan(-Math.max(leg * 0.04, 0.003))
  })

  it('who flees up or down a slope steps on the ground as well', () => {
    for (const rise of [0.45, -0.45]) {
      const { go, leg } = stage('roeDoe', [1, 1, 1], slope(rise))
      go('run', 7, 2.5)
      expectPlanted(go('run', 7, 3), leg)
    }
  })

  it('legs stand upright, and not square to the ground', () => {
    for (const rise of [0.5, -0.5]) {
      const { go } = stage('roeDoe', [1, 1, 1], slope(rise))
      go('walk', 0.8, 3)
      const pictures = go('walk', 0.8, 4)
      // How far a foot is ahead of its shoulder or hip for a metre of height: over many steps next to nothing. Square to this ground it would be half a metre.
      for (const pair of [[0, 1], [2, 3]] as const) {
        const lean = middle(pictures.flatMap(({ soles, tops }) => pair.map((foot) => (soles[foot]![0] - tops[foot]![0]) / (tops[foot]![1] - soles[foot]![1]))))
        expect(Math.abs(lean), `${rise}, feet ${pair}`).toBeLessThan(0.17)
      }
    }
  })

  it('the back goes with the hill, but hardly tips over to its side', () => {
    const steep = Math.atan(0.5)
    const up = stage('roeDoe', [1, 1, 1], slope(0.5)), along = stage('roeDoe', [1, 1, 1], slope(0, 0.5))
    up.go('walk', 0.8, 3)
    along.go('walk', 0.8, 3)
    const [climbing, passing] = [up.go('walk', 0.8, 3), along.go('walk', 0.8, 3)]
    const pitch = middle(climbing.map(({ tipped }) => tipped[0])), lean = middle(passing.map(({ leaning }) => leaning))
    expect(pitch).toBeGreaterThan(steep * 0.65)
    expect(pitch).toBeLessThan(steep * 1.05)
    // The ground rises to its right: it leans to the left.
    expect(lean).toBeLessThan(-steep * 0.1)
    expect(lean).toBeGreaterThan(-steep * 0.45)
  })

  it('short legs cannot make up for a steep hillside: a hedgehog tips further than a deer', () => {
    const leans = (['hedgehog', 'roeDoe'] as const).map((look) => {
      const { go } = stage(look, [1, 1, 1], slope(0, 0.5))
      go('walk', look === 'hedgehog' ? 0.18 : 0.8, 3)
      return -middle(go('walk', look === 'hedgehog' ? 0.18 : 0.8, 2).map(({ leaning }) => leaning))
    })
    expect(leans[0]).toBeGreaterThan(leans[1]! * 1.6)
  })

  it('the head stays more level than the back', () => {
    const level = stage('roeDoe')
    level.go('walk', 0.8, 3)
    const usual = middle(level.go('walk', 0.8, 3).map(({ tipped }) => tipped[1]))
    for (const rise of [0.5, -0.5]) {
      const { go } = stage('roeDoe', [1, 1, 1], slope(rise))
      go('walk', 0.8, 3)
      const pictures = go('walk', 0.8, 3)
      expect(Math.abs(middle(pictures.map(({ tipped }) => tipped[1])) - usual)).toBeLessThan(Math.abs(middle(pictures.map(({ tipped }) => tipped[0]))) * 0.5)
    }
  })

  it('who stops there stands on all four feet, still and not level', () => {
    const { go, leg } = stage('roeDoe', [1, 1, 1], slope(0.45, 0.2))
    go('walk', 0.8, 3.2)
    go('watch', 0, 2.5)
    const still = go('watch', 0, 1)
    for (const picture of still) {
      expect(onGround(picture, leg * DOWN)).toEqual([true, true, true, true])
      expect(Math.min(...picture.above)).toBeGreaterThan(-leg * 0.02)
      expect(picture.tipped[0]).toBeGreaterThan(0.25)
    }
    for (const foot of [0, 1, 2, 3]) expect(driftOf(still.map(({ soles }) => soles[foot]!))).toBeLessThan(0.004)
  })

  it.each(['hare', 'squirrel', 'hedgehog'] as const)('%s: who sits or rolls up on a slope is as near the ground as on a meadow', (look) => {
    const sitting = (land: Land): Picture => {
      const { go } = stage(look, [1, 1, 1], land)
      go('stand', 0, 0.5)
      return go('sit', 0, 3).at(-1)!
    }
    const meadow = sitting(() => 0)
    for (const [rise, right] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0.3, -0.35]] as const) {
      const steep = sitting(slope(rise, right))
      // Square to the ground, not straight up.
      const square = 1 / Math.hypot(1, rise, right)
      for (const foot of [0, 1, 2, 3]) expect(Math.abs(steep.above[foot]! * square - meadow.above[foot]!), `rise ${rise} and ${right}, foot ${foot}`).toBeLessThan(LEG[look]! * 0.04)
    }
  })

  it('the mouth of a deer that feeds is as near the ground uphill and downhill as on a meadow', () => {
    const [meadow, uphill, downhill] = [0, 0.4, -0.4].map((rise) => {
      const land = slope(rise)
      const { go } = stage('roeDoe', [1, 1, 1], land)
      go('walk', 0.8, 2)
      const { head } = go('graze', 0, 3).at(-1)!
      return head[1] - land(head[0], head[2])
    })
    expect(Math.abs(uphill! - meadow!)).toBeLessThan(0.07)
    expect(Math.abs(downhill! - meadow!)).toBeLessThan(0.07)
  })

  it('turning on a hillside is as smooth as on level ground', () => {
    const { go, leg } = stage('roeDoe', [1, 1, 1], slope(0.4, 0.15))
    const pictures = [...go('walk', 0.8, 3, 0.5), ...go('trot', 2.6, 3, -0.6), ...go('watch', 0, 1.5), ...go('walk', 0.8, 2, 0.8)]
    pictures.slice(1).forEach((picture, n) => {
      const before = pictures[n]!
      expect(Math.abs(picture.tipped[0] - before.tipped[0]), `chest, picture ${n}`).toBeLessThan(0.05)
      expect(Math.abs(picture.leaning - before.leaning), `side, picture ${n}`).toBeLessThan(0.05)
      const most = (picture.speed * 3.4 + leg * 4.5) * STEP
      picture.soles.forEach((sole, foot) => {
        const old = before.soles[foot]!
        const moved = Math.hypot(sole[0] - picture.at[0] - (old[0] - before.at[0]), sole[1] - picture.at[1] - (old[1] - before.at[1]), sole[2] - picture.at[2] - (old[2] - before.at[2]))
        expect(moved, `picture ${n}, foot ${foot}`).toBeLessThan(most)
      })
    })
  })

  it('steps are shorter where it is steep', () => {
    const lengths = [0, 0.6].map((rise) => {
      const { go, leg } = stage('roeDoe', [1, 1, 1], slope(rise))
      go('walk', 0.8, 2.5)
      return paceOf(go('walk', 0.8, 5), leg * DOWN)[1]
    })
    expect(lengths[1]).toBeLessThan(lengths[0]! * 0.9)
  })
})
