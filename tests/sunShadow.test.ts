import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { SUN_DIRECTION, SunShadow, shadowUniforms } from '../src/render/sunShadow'

const SIZE = { near: 2048, far: 1024 }
/** Looking upstream and downstream. */
const [UPSTREAM, DOWNSTREAM] = [Math.PI / 2, -Math.PI / 2]

const seenFrom = (x: number, yaw = UPSTREAM, z = 0): SunShadow => {
  const shadow = new SunShadow(SIZE.near, SIZE.far)
  shadow.follow(new THREE.Vector3(x, 5, z), yaw, 3.4)
  for (const square of ['near', 'far'] as const) {
    shadow.show(square)
    shadow.updateMatrices()
  }
  return shadow
}
/** Where a place lies in the small square, 0..1 in all directions. */
const inNear = ({ matrix }: SunShadow, place: THREE.Vector3): THREE.Vector3 => place.clone().applyMatrix4(matrix)
/** And in the wide one, as the shaders work it out. */
const inFar = (shadow: SunShadow, place: THREE.Vector3): THREE.Vector3 => inNear(shadow, place).multiply(shadowUniforms.uFarScale.value).add(shadowUniforms.uFarShift.value)
const isInside = ({ x, y, z }: THREE.Vector3): boolean => [x, y, z].every((v) => v > 0 && v < 1)
/** Part of a pixel by which a place misses the corner of one. */
const offset = (share: number, pixels: number): number => (((share * pixels) % 1) + 1) % 1

describe('shadows of the sun', () => {
  it('do not crawl over the ground while the eyes move', () => {
    const stone = new THREE.Vector3(3.1, 0.4, -2.2)
    const places = [0, 0.13, 0.57, 1.9, 4.21].map((x) => {
      const shadow = seenFrom(x, UPSTREAM, x * 0.31)
      const [near, far] = [inNear(shadow, stone), inFar(shadow, stone)]
      return [offset(near.x, SIZE.near), offset(near.y, SIZE.near), offset(far.x, SIZE.far), offset(far.y, SIZE.far)]
    })
    for (const place of places) place.forEach((part, n) => {
      const missed = Math.abs(part - places[0]![n]!)
      expect(Math.min(missed, 1 - missed)).toBeLessThan(0.02)
    })
  })

  it('fall as far as one can see in clear air, and a little behind the eyes', () => {
    for (const [yaw, ahead] of [[UPSTREAM, -1], [DOWNSTREAM, 1]] as const) {
      const shadow = seenFrom(100, yaw)
      expect(isInside(inFar(shadow, new THREE.Vector3(100 + ahead * 120, 0, 0)))).toBe(true)
      expect(isInside(inFar(shadow, new THREE.Vector3(100 + ahead * 60, 8, 40)))).toBe(true)
      expect(isInside(inNear(shadow, new THREE.Vector3(100 + ahead * 30, 0, 0)))).toBe(true)
      expect(isInside(inNear(shadow, new THREE.Vector3(100 - ahead * 9, 0, 0)))).toBe(true)
    }
  })

  it('lie around what somebody looks down at, however high up the eyes are', () => {
    const below = (eyes: number, yaw: number): THREE.Vector3 => {
      const shadow = new SunShadow(SIZE.near, SIZE.far)
      shadow.follow(new THREE.Vector3(40, 5 + eyes, -3), yaw, 5)
      shadow.show('near')
      shadow.updateMatrices()
      return inNear(shadow, new THREE.Vector3(40 - Math.sin(yaw) * 11, 5, -3 - Math.cos(yaw) * 11))
    }
    for (const yaw of [0, 1.3, 3, 4.4]) for (const eyes of [1.6, 7, 17]) {
      const { x, y } = below(eyes, yaw)
      expect(Math.hypot(x - 0.5, y - 0.5), `${eyes} m above, yaw ${yaw}`).toBeLessThan(0.04)
    }
  })

  it('leave nothing of the old ones far away when the quality changes', () => {
    seenFrom(300)
    new SunShadow(SIZE.near, SIZE.far)
    // At the edge of the wide square, where nothing has a shadow.
    expect(shadowUniforms.uFarScale.value.length() + shadowUniforms.uFarShift.value.length()).toBe(0)
  })

  it('are as long as the trees are high, also at the edge of a square', () => {
    const shadow = seenFrom(0)
    for (const ground of [new THREE.Vector3(14, 0, -6), new THREE.Vector3(-40, 0, 5)]) {
      const top = ground.clone().addScaledVector(SUN_DIRECTION, 30 / SUN_DIRECTION.y)
      const [below, above] = [inNear(shadow, ground), inNear(shadow, top)]
      expect(above.x).toBeCloseTo(below.x, 5)
      expect(above.y).toBeCloseTo(below.y, 5)
      expect(above.z).toBeGreaterThan(0)
      expect(above.z).toBeLessThan(below.z)
      expect(below.z).toBeLessThan(1)
    }
  })

  it('lie in the same place in both squares', () => {
    const shadow = seenFrom(-212, DOWNSTREAM, 7)
    const place = new THREE.Vector3(-190, 14, 3)
    shadow.show('far')
    const far = place.clone().applyMatrix4(shadow.getCamera().matrixWorldInverse).applyMatrix4(shadow.getCamera().projectionMatrix).multiplyScalar(0.5).addScalar(0.5)
    const worked = inFar(shadow, place)
    for (const axis of ['x', 'y', 'z'] as const) expect(worked[axis]).toBeCloseTo(far[axis], 4)
  })

  it('share one picture without touching each other', () => {
    const shadow = seenFrom(0)
    const [near, far] = (['near', 'far'] as const).map((square) => { shadow.show(square); return shadow.getViewport(0).clone() })
    expect(near).toEqual(new THREE.Vector4(0, 0, 1, 1))
    expect(far).toEqual(new THREE.Vector4(1, 0, 0.5, 0.5))
    expect(shadow.getFrameExtents()).toEqual(new THREE.Vector2(1.5, 1))
  })

  it('of one square stay as they were drawn while the other one moves on', () => {
    const shadow = seenFrom(0)
    const stone = new THREE.Vector3(-30, 0.4, 2)
    const before = inFar(shadow, stone)
    shadow.follow(new THREE.Vector3(-6, 5, 1), UPSTREAM, 3.4)
    shadow.show('near')
    shadow.updateMatrices()
    const after = inFar(shadow, stone)
    for (const axis of ['x', 'y', 'z'] as const) expect(after[axis]).toBeCloseTo(before[axis], 4)
  })
})
