import * as THREE from 'three'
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

export const STEP = 1 / 60
/** As the simulation lets animals gain and lose speed, metres per second in a second. */
const [GAIN, LOSS] = [5, 15]
/** Height of the hips, metres: what counts as near the ground and as far depends on the size of the animal. */
export const LEG: Partial<Record<Look, number>> = { roeDoe: 0.62, boar: 0.5, fox: 0.33, hare: 0.19, squirrel: 0.056, hedgehog: 0.042, piglet: 0.2, fawn: 0.62 }

export type Place = readonly [x: number, y: number, z: number]
/** Height of the ground at a place. */
export type Land = (x: number, z: number) => number
/**
 * `spine`: how far the back is bent; `tipped`: how far the chest and the head are tipped up, and `leaning`: how far the chest leans to its right, as
 * the world sees them, radians. `soles` and `tops` belong to the same legs, `above` is how high the soles are above the ground, and `swung` how far
 * every leg is swung forward and out to its right at its top joint, radians.
 */
export interface Picture {
  readonly soles: readonly Place[]; readonly tops: readonly Place[]; readonly above: readonly number[]; readonly at: Place; readonly speed: number; readonly spine: number
  readonly head: Place; readonly chest: Place; readonly tipped: readonly [chest: number, head: number]; readonly leaning: number; readonly heading: number
  readonly swung: readonly (readonly [ahead: number, out: number])[]
  /** The tip of the nose. */
  readonly muzzle: Place
}

/** One animal, moved along over the ground as the picture of the game moves it. */
export const stage = (look: Look, size: readonly [number, number, number] = [1, 1, 1], land: Land = () => 0) => {
  const body = MODELS[look].body()
  const geometry = buildBody(body)
  const skin = geometry.getAttribute('position')
  const nose = Array.from({ length: skin.count }, (_, n) => n).reduce((best, n) => (skin.getX(n) > skin.getX(best) ? n : best))
  const puppet = new Puppet(ownGeometry(geometry, individual(createRandom(3), look)), new THREE.MeshBasicMaterial(), body.joints, MODELS[look].sizes)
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

  /** One picture, `dt` seconds after the last one: also none at all. */
  const draw = (action: Animal['action'], wanted: number, turning: number, dt: number, tracks: boolean): Picture => {
    time += dt
    speed += Math.max(-LOSS * dt, Math.min(GAIN * dt, wanted - speed))
    heading += turning * dt
    mesh.position.x += Math.cos(heading) * speed * dt
    mesh.position.z -= Math.sin(heading) * speed * dt
    mesh.position.y = land(mesh.position.x, mesh.position.z)
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading)
    puppet.rest()
    pose(puppet, { action, tracks, speed, travelled: 0, time, seed: 0.3, carriage: 0, toward: 0, dt, step: trail.follow(mesh.position, mesh.quaternion), size, floor })
    puppet.settle(dt, () => false)
    mesh.updateMatrixWorld(true)
    const feet = soles.map(({ bone, below }) => places(bone.localToWorld(below.clone())))
    return {
      soles: feet, tops: soles.map(({ top }) => places(top.getWorldPosition(new THREE.Vector3()))), above: feet.map(([x, y, z]) => y - land(x, z)), at: places(mesh.position), speed,
      spine: boneOf('chest').rotation.z, head: places(boneOf('head').getWorldPosition(new THREE.Vector3())), tipped: [tippedUp(boneOf('chest')), tippedUp(boneOf('head'))],
      chest: places(boneOf('chest').getWorldPosition(new THREE.Vector3())), leaning: leaningRight(boneOf('chest')), heading,
      swung: soles.map(({ top }) => [top.rotation.z, top.rotation.x] as const),
      muzzle: places(mesh.applyBoneTransform(nose, new THREE.Vector3().fromBufferAttribute(skin, nose)).applyMatrix4(mesh.matrixWorld)),
    }
  }
  /** `turning`: radians per second to the left; `dt`: seconds from one picture to the next; `tracks`: with the nose at the ground. */
  const go = (action: Animal['action'], wanted: number, seconds: number, turning = 0, dt = STEP, tracks = false): readonly Picture[] =>
    Array.from({ length: Math.round(seconds / dt) }, () => draw(action, wanted, turning, dt, tracks))
  /** Somewhere else at once, as when it is put in another place. */
  const jump = (metres: number): void => { mesh.position.x += metres; mesh.position.y = land(mesh.position.x, mesh.position.z) }
  return { go, draw, jump, leg: LEG[look]! * size[1] }
}
