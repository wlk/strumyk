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

const STEP = 1 / 60
/** As the simulation lets animals gain and lose speed, metres per second in a second. */
const [GAIN, LOSS] = [5, 15]
/** Height of the hips, metres: what counts as near the ground and as far depends on the size of the animal. */
const LEG: Partial<Record<Look, number>> = { roeDoe: 0.62, boar: 0.5, fox: 0.33, hare: 0.19, squirrel: 0.056, hedgehog: 0.042, piglet: 0.2, fawn: 0.62 }
/** A sole below this is on the ground, and one that stands may drift this far, in parts of the leg. */
const [DOWN, DRIFT] = [0.02, 0.06]

type Place = readonly [x: number, y: number, z: number]
/** `spine`: how far the back is bent; `tipped`: how far the chest and the head are tipped up, as the world sees them. Radians. */
interface Picture { readonly soles: readonly Place[]; readonly at: Place; readonly speed: number; readonly spine: number; readonly head: Place; readonly tipped: readonly [chest: number, head: number] }

/** One animal on level ground, moved along as the picture of the game moves it. */
const stage = (look: Look, size: readonly [number, number, number] = [1, 1, 1]) => {
  const body = MODELS[look].body()
  const puppet = new Puppet(ownGeometry(buildBody(body), individual(createRandom(3), look)), new THREE.MeshBasicMaterial(), body.joints, MODELS[look].sizes)
  const pose = MODELS[look].actor(body.joints, 0.3)
  const { mesh } = puppet
  mesh.scale.set(...size)
  const boneOf = (name: string): THREE.Bone => mesh.skeleton.bones[body.joints.findIndex((joint) => joint.name === name)]!
  // Straight below the lowest joint of every leg, on the ground when it stands.
  const soles = LEGS.map((leg) => {
    const name = legJoints(leg)[3]
    return { bone: boneOf(name), below: new THREE.Vector3(0, -body.joints.find((joint) => joint.name === name)!.at[1], 0) }
  })
  const trail = new Trail()
  const places = (v: THREE.Vector3): Place => [v.x, v.y, v.z]
  const tippedUp = (bone: THREE.Bone): number => Math.asin(new THREE.Vector3(1, 0, 0).transformDirection(bone.matrixWorld).y)
  let [time, heading, speed] = [0, 0, 0]

  /** `turning`: radians per second to the left; `dt`: seconds from one picture to the next. */
  const go = (action: Animal['action'], wanted: number, seconds: number, turning = 0, dt = STEP): readonly Picture[] => Array.from({ length: Math.round(seconds / dt) }, () => {
    time += dt
    speed += Math.max(-LOSS * dt, Math.min(GAIN * dt, wanted - speed))
    heading += turning * dt
    mesh.position.x += Math.cos(heading) * speed * dt
    mesh.position.z -= Math.sin(heading) * speed * dt
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading)
    puppet.rest()
    pose(puppet, { action, speed, travelled: 0, time, seed: 0.3, carriage: 0, toward: 0, dt, step: trail.follow(mesh.position, mesh.quaternion), size })
    puppet.settle(dt, () => false)
    mesh.updateMatrixWorld(true)
    return {
      soles: soles.map(({ bone, below }) => places(bone.localToWorld(below.clone()))), at: places(mesh.position), speed,
      spine: boneOf('chest').rotation.z, head: places(boneOf('head').getWorldPosition(new THREE.Vector3())), tipped: [tippedUp(boneOf('chest')), tippedUp(boneOf('head'))],
    }
  })
  /** Somewhere else at once, as when it is put in another place. */
  const jump = (metres: number): void => { mesh.position.x += metres }
  return { go, jump, leg: LEG[look]! * size[1] }
}

/** Every time a foot stood: the places of its sole from touching the ground to leaving it. */
const stands = (pictures: readonly Picture[], foot: number, low: number): readonly (readonly Place[])[] => {
  const all: Place[][] = []
  let isDown = false
  for (const { soles } of pictures) {
    const sole = soles[foot]!
    if (sole[1] < low) (isDown ? all.at(-1)! : all[all.push([]) - 1]!).push(sole)
    isDown = sole[1] < low
  }
  return all
}
const driftOf = (stand: readonly Place[]): number => Math.max(...stand.map(([x, , z]) => Math.hypot(x - stand[0]![0], z - stand[0]![2])))
const onGround = ({ soles }: Picture, low: number): readonly boolean[] => soles.map(([, y]) => y < low)
const share = (pictures: readonly Picture[], is: (picture: Picture) => boolean): number => pictures.filter(is).length / pictures.length
/** Steps of one foot in a second, and metres from one to the next. */
const paceOf = (pictures: readonly Picture[], low: number): readonly [perSecond: number, metres: number] => {
  const landings = pictures.flatMap(({ soles, at }, n) => (n > 0 && soles[0]![1] < low && pictures[n - 1]!.soles[0]![1] >= low ? [{ n, x: at[0] }] : []))
  const [first, last, steps] = [landings[0]!, landings.at(-1)!, landings.length - 1]
  return [steps / ((last.n - first.n) * STEP), (last.x - first.x) / steps]
}

/** Every foot is put down again and again, and stays where it was put. */
const expectPlanted = (pictures: readonly Picture[], leg: number): void => {
  for (const foot of [0, 1, 2, 3]) {
    const all = stands(pictures, foot, leg * DOWN)
    expect(all.length, `foot ${foot}`).toBeGreaterThan(2)
    for (const stand of all.slice(1, -1)) expect(driftOf(stand), `foot ${foot}`).toBeLessThan(leg * DRIFT)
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
    const range = (values: readonly number[]): number => Math.max(...values) - Math.min(...values)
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
