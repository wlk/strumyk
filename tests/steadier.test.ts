import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { GLSL_SOLID } from '../src/render/seeThrough'
import { GLSL_SAME, seenThrough, seesNothing } from '../src/render/steadier'
import { shaderFunctions } from './shaderFunctions'

const ROWS = 2160
const cameraAt = (x: number, y: number, z: number, yaw: number): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 400)
  camera.position.set(x, y, z)
  camera.rotation.set(-0.2, yaw, 0, 'YXZ')
  camera.updateMatrixWorld()
  return camera
}
const seenBy = (camera: THREE.PerspectiveCamera) => {
  const seen = seesNothing()
  seenThrough(seen, camera)
  return seen
}
/** With the few digits that a shader has. */
const short = <T extends THREE.Matrix4 | THREE.Vector3>(of: T): T => of.clone().fromArray(of.toArray().map(Math.fround)) as T

describe('pictures that come to rest', () => {
  it('finds everything where it was in the picture before, also far down the stream', () => {
    const [before, now] = [cameraAt(457.31, 2.9, -3.2, -1.4), cameraAt(457.39, 2.92, -3.21, -1.41)]
    const [then, seen] = [seenBy(before), seenBy(now)]
    for (const place of [[461, 0.4, -4], [470, 1, -2.5], [498, 6, 9]] as const) {
      const at = new THREE.Vector3(...place).project(now).multiplyScalar(0.5).addScalar(0.5)
      const there = at.clone().applyMatrix4(short(seen.back)).add(short(seen.eye.clone().sub(then.eye)))
      const was = there.applyMatrix4(short(then.view)), expected = new THREE.Vector3(...place).project(before).multiplyScalar(0.5).addScalar(0.5)
      expect(Math.hypot((was.x - expected.x) * (16 / 9), was.y - expected.y) * ROWS, `${place}`).toBeLessThan(0.05)
    }
  })

  it('knows how long a metre is in the picture', () => {
    const camera = cameraAt(20, 2, 0, 0), ahead = new THREE.Vector3(0, 0, -10).applyMatrix4(camera.matrixWorld), above = new THREE.Vector3(0, 1, -10).applyMatrix4(camera.matrixWorld)
    expect(seenBy(camera).focus / 10).toBeCloseTo((above.project(camera).y - ahead.project(camera).y) / 2, 6)
  })

  describe('from the last pictures is kept', () => {
    const { sameThing } = shaderFunctions<{ sameThing(was: number, is: number, past: number): number }>(GLSL_SAME, ['sameThing'], {})
    /** The camera flies 8 cm sideways from one picture of 1080 rows to the next. */
    const past = 0.08 * seenBy(cameraAt(0, 0, 0, 0)).focus * 1080

    it('the ground, and twigs that are too thin to be in every picture', () => {
      expect(sameThing(1 / 20, 1 / 20, past)).toBe(1)
      expect(sameThing(1 / 20, 1 / 30, past)).toBeGreaterThan(0.95)
      expect(sameThing(1 / 30, 1 / 27, past)).toBeGreaterThan(0.95)
    })

    it('not the forest behind a leaf that falls close by', () => expect(sameThing(1 / 30, 1 / 3, 0)).toBe(0))

    it('not the branch that has just passed and hidden the forest', () => expect(sameThing(1 / 3, 1 / 30, past)).toBe(0))
  })

  it('takes leaves for solid up to their edges, and water and rain for what they cover', () => {
    const { solidIn } = shaderFunctions<{ solidIn(seen: { readonly a: number }): number }>(GLSL_SOLID, ['solidIn'], {})
    const [ground, edgeOfLeaf, water, drop] = [1, 0.6, 0.9, 0.3]
    expect(solidIn({ a: ground })).toBe(1)
    expect(solidIn({ a: edgeOfLeaf })).toBe(1)
    expect(solidIn({ a: ground + water })).toBeCloseTo(0.1)
    expect(solidIn({ a: ground + drop })).toBeCloseTo(0.7)
    expect(solidIn({ a: ground + water + drop })).toBe(0)
  })
})
