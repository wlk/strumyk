import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { between, createRandom, type Random } from '../src/core/random'
import { Edges, type Storey } from '../src/render/edges'
import { fieldOfView } from '../src/render/screenFit'

interface Look { readonly aspect: number; readonly yaw: number; readonly pitch: number; readonly roll?: number; readonly at?: readonly [number, number, number] }
const cameraOf = ({ aspect, yaw, pitch, roll = 0, at = [0, 1.7, 0] }: Look): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera(fieldOfView(aspect), aspect, 0.08, 190)
  camera.rotation.set(pitch, yaw, roll, 'YXZ')
  camera.position.set(...at)
  camera.updateMatrixWorld()
  return camera
}
const WIDE = 16 / 9
/** A thin trunk, a wide crown, and its top. */
const TREE: readonly Storey[] = [[0, 6, 0.4], [6, 16, 5], [16, 20, 3]]
const reachAt = (height: number): number => TREE.find(([, to]) => height <= to)![2]
/** Whether any of many points within the tree is in the picture. */
const isSeen = (camera: THREE.PerspectiveCamera, x: number, z: number, random: Random): boolean => {
  const point = new THREE.Vector3()
  for (let n = 0; n < 500; n++) {
    const [height, angle] = [between(random, 0, 20), between(random, 0, Math.PI * 2)]
    const out = Math.sqrt(random()) * reachAt(height)
    point.set(x + Math.cos(angle) * out, height, z + Math.sin(angle) * out).project(camera)
    if (Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1) return true
  }
  return false
}
const anyLook = (random: Random): Look =>
  ({ aspect: between(random, 0.45, 2.4), yaw: between(random, -3, 3), pitch: between(random, -1.3, 1.3), roll: between(random, -0.3, 0.3) })

describe('the edges of the picture', () => {
  it('have inside whatever is seen, and little else', () => {
    const random = createRandom(9)
    const edges = new Edges({ moved: 0, turned: 0 })
    let [seen, tooMany, others] = [0, 0, 0]
    for (let n = 0; n < 3000; n++) {
      const camera = cameraOf(anyLook(random))
      edges.follow(camera)
      const [x, z] = [between(random, -30, 30), between(random, -30, 30)]
      const [is, may] = [isSeen(camera, x, z, random), edges.mayShow(x, 0, z, TREE)]
      if (is) expect(may, `${x} ${z} ${camera.rotation.toArray()}`).toBe(true)
      if (is) seen++
      else if (may) tooMany++
      else others++
    }
    expect(seen).toBeGreaterThan(600)
    expect(tooMany).toBeLessThan((tooMany + others) * 0.12)
  })

  it('leave out what is behind, beside, and above somebody who looks at the ground', () => {
    const edges = new Edges({ moved: 0, turned: 0 })
    edges.follow(cameraOf({ aspect: WIDE, yaw: 0, pitch: 0 }))
    expect(edges.mayShow(0, 0, -14, TREE)).toBe(true)
    expect(edges.mayShow(0, 0, 9, TREE)).toBe(false)
    expect(edges.mayShow(16, 0, -4, TREE)).toBe(false)
    // Its branches hang over the eyes, but only who looks up sees them.
    expect(edges.mayShow(0, 0, 3, TREE)).toBe(false)
    edges.follow(cameraOf({ aspect: WIDE, yaw: 0, pitch: 0.7 }))
    expect(edges.mayShow(0, 0, 3, TREE)).toBe(true)
    edges.follow(cameraOf({ aspect: WIDE, yaw: 0, pitch: -0.9 }))
    expect(edges.mayShow(0, 0, -14, TREE)).toBe(false)
    expect(edges.mayShow(0, 0, -3, TREE)).toBe(true)
  })

  it('make things as large as they are drawn', () => {
    const edges = new Edges({ moved: 0, turned: 0 })
    edges.follow(cameraOf({ aspect: WIDE, yaw: 0, pitch: 0 }))
    expect(edges.mayShow(17, 0, -6, TREE)).toBe(false)
    expect(edges.mayShow(17, 0, -6, TREE, { scale: 1.6 })).toBe(true)
    expect(edges.mayShow(17, 0, -6, TREE, { lean: 0.4 })).toBe(true)
  })

  it('have room for what comes in before somebody has moved or turned so far that they are found anew', () => {
    const random = createRandom(3)
    const edges = new Edges({ moved: 1.2, turned: 0.14 })
    const [forth, axis] = [new THREE.Vector3(), new THREE.Vector3()]
    let [seen, found] = [0, 0]
    for (let n = 0; n < 1500; n++) {
      const camera = cameraOf(anyLook(random))
      edges.follow(camera)
      forth.set(between(random, -1, 1), between(random, -1, 1), between(random, -1, 1)).normalize().multiplyScalar(between(random, 0, 1.19))
      axis.set(between(random, -1, 1), between(random, -1, 1), between(random, -1, 1)).normalize()
      camera.position.add(forth)
      camera.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, between(random, 0, 0.139)))
      camera.updateMatrixWorld()
      if (edges.follow(camera)) found++
      const [x, z] = [between(random, -30, 30), between(random, -30, 30)]
      if (!isSeen(camera, x, z, random)) continue
      seen++
      expect(edges.mayShow(x, 0, z, TREE), `${x} ${z}`).toBe(true)
    }
    expect(found).toBe(0)
    expect(seen).toBeGreaterThan(300)
  })

  it('have inside every ball and every box that is seen, at once and before they are found anew', () => {
    const random = createRandom(5)
    const turned = new THREE.Matrix4()
    const [middle, half, point] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
    const anyTurn = (most: number): THREE.Quaternion =>
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(between(random, -1, 1), between(random, -1, 1), between(random, -1, 1)).normalize(), between(random, 0, most))
    for (const room of [{ moved: 0, turned: 0 }, { moved: 0.4, turned: 0.1 }]) {
      const edges = new Edges(room)
      let [seen, tooMany, others] = [0, 0, 0]
      for (let n = 0; n < 3000; n++) {
        const camera = cameraOf(anyLook(random))
        edges.look(camera)
        camera.position.x += room.moved * 0.99
        camera.quaternion.premultiply(anyTurn(room.turned * 0.99))
        camera.updateMatrixWorld()
        turned.compose(new THREE.Vector3(between(random, -9, 9), between(random, -3, 5), between(random, -9, 9)), anyTurn(3), new THREE.Vector3(1, 1, 1))
        middle.set(between(random, -1, 1), 0, 0)
        half.set(between(random, 0.05, 2), between(random, 0.05, 1), between(random, 0.05, 1))
        const isIn = Array.from({ length: 300 }, () => point.set(between(random, -1, 1), between(random, -1, 1), between(random, -1, 1)).multiply(half).add(middle).applyMatrix4(turned).project(camera))
          .some(({ x, y, z }) => Math.abs(x) < 1 && Math.abs(y) < 1 && z < 1)
        const box = edges.mayShowBox(turned, middle, half)
        const { x, y, z } = point.copy(middle).applyMatrix4(turned)
        // The ball around a box holds all of it.
        const ball = edges.mayShowBall(x, y, z, half.length())
        if (isIn) expect([box, ball], `${n}`).toEqual([true, true])
        if (box) expect(ball).toBe(true)
        if (isIn) seen++
        else if (box) tooMany++
        else others++
      }
      expect(seen).toBeGreaterThan(250)
      if (room.moved === 0) expect(tooMany).toBeLessThan((tooMany + others) * 0.12)
    }
  })

  it('are found anew after a step, a turn, a look up, a tilt of the head and with another screen', () => {
    const edges = new Edges({ moved: 1.2, turned: 0.14 })
    const look: Look = { aspect: WIDE, yaw: 0, pitch: 0 }
    const isNew = (change: Partial<Look>): boolean => { edges.follow(cameraOf({ aspect: 1, yaw: 2, pitch: 1 })); edges.follow(cameraOf(look)); return edges.follow(cameraOf({ ...look, ...change })) }
    expect(isNew({})).toBe(false)
    expect(isNew({ yaw: 0.1, at: [0.5, 1.7, 0.5] })).toBe(false)
    for (const change of [{ yaw: 0.15 }, { pitch: 0.15 }, { roll: -0.15 }, { at: [0, 1.7, 1.3] }, { at: [0, 3, 0] }, { aspect: 1.9 }] as const) expect(isNew(change), JSON.stringify(change)).toBe(true)
  })
})
