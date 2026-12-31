import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { between, createRandom } from '../src/core/random'
import { judgedByBox } from '../src/render/geometry'

const eyesTo = (yaw: number, pitch = 0): THREE.Frustum => {
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.08, 190)
  camera.rotation.set(pitch, yaw, 0, 'YXZ')
  camera.position.set(0, 1.7, 0)
  camera.updateMatrixWorld()
  return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
}
/** Bushes of a metre on a strip across the way of the eyes, so many metres ahead of them (−z) or behind. */
const strip = (ahead: number): THREE.InstancedMesh => {
  const random = createRandom(2)
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial(), 60)
  for (let n = 0; n < 60; n++) mesh.setMatrixAt(n, new THREE.Matrix4().makeTranslation(between(random, -30, 30), 0, -ahead + between(random, -8, 8)))
  return mesh
}

describe('a long strip of plants', () => {
  it('is left out behind the eyes, where a ball around it would still reach into the picture', () => {
    const behind = strip(-12)
    behind.computeBoundingSphere()
    expect(behind.intersectsFrustum(eyesTo(0))).toBe(true)
    expect(judgedByBox(behind).intersectsFrustum(eyesTo(0))).toBe(false)
    expect(judgedByBox(behind).intersectsFrustum(eyesTo(Math.PI))).toBe(true)
  })

  it('is there as soon as any of it is in the picture', () => {
    const point = new THREE.Vector3()
    const at = new THREE.Matrix4()
    for (const ahead of [-12, -6, 0, 9, 20]) for (let yaw = -3; yaw < 3; yaw += 0.25) for (const pitch of [-1, -0.4, 0, 0.5]) {
      const [mesh, frustum] = [judgedByBox(strip(ahead)), eyesTo(yaw, pitch)]
      const isSeen = Array.from({ length: mesh.count }, (_, n) => { mesh.getMatrixAt(n, at); return frustum.containsPoint(point.set(0, 0.9, 0).applyMatrix4(at)) }).some(Boolean)
      if (isSeen) expect(mesh.intersectsFrustum(frustum), `${ahead} ${yaw} ${pitch}`).toBe(true)
    }
  })
})
