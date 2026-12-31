import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { between, createRandom } from '../src/core/random'
import { STEP } from '../src/physics/physicsWorld'
import { IN_THE_PHOTOS, type Clothing } from '../src/player/clothing'
import { Figure, type Posture } from '../src/player/figure'
import { eyesAt } from '../src/player/head'
import { HALF_CLOSED } from '../src/player/handPose'
import { EYE } from '../src/player/skeleton'
import { SEEN_BY } from '../src/render/layers'
import { PlayerBody } from '../src/render/playerBody'
import { fieldOfView } from '../src/render/screenFit'
import { HANDS_FREE } from './handScene'

const layersOf = (viewer: keyof typeof SEEN_BY): THREE.Layers => {
  const layers = new THREE.Layers()
  for (const layer of SEEN_BY[viewer]) layers.enable(layer)
  return layers
}
const [EYES, SUN] = [layersOf('eyes'), layersOf('shadowsNear')]
const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, EYE.y, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true,
  stride: { count: 0, progress: 0, length: 0.75 }, footing: () => 0, ...HANDS_FREE,
}

/** Somebody who looks out of their own body. */
const walker = (clothing: Clothing = IN_THE_PHOTOS) => {
  const [body, figure] = [new PlayerBody(null, clothing), new Figure()]
  const meshes = body.group.children.filter((mesh) => mesh instanceof THREE.SkinnedMesh)
  const look = (posture: Partial<Posture>, aspect = 16 / 9): THREE.PerspectiveCamera => {
    const now = { ...standing, ...posture }
    const camera = new THREE.PerspectiveCamera(fieldOfView(aspect), aspect, 0.08, 190)
    const { x, y, z } = eyesAt(now.level, now.yaw, now.pitch)
    camera.position.set(x, y, z)
    camera.rotation.set(now.pitch, now.yaw, 0, 'YXZ')
    camera.updateMatrixWorld()
    body.update(figure.update(now, STEP), true)
    body.showTo(camera)
    return camera
  }
  /** What a viewer draws of this body. */
  const drawnFor = (viewer: THREE.Layers): readonly THREE.SkinnedMesh[] => meshes.filter((mesh) => mesh.visible && mesh.layers.test(viewer))
  return { look, drawnFor, meshes }
}
const corner = new THREE.Vector3()
const isInPicture = (mesh: THREE.SkinnedMesh, camera: THREE.PerspectiveCamera): boolean => {
  const { count } = mesh.geometry.getAttribute('position')
  for (let n = 0; n < count; n += 19) {
    mesh.getVertexPosition(n, corner).project(camera)
    if (Math.abs(corner.x) < 1 && Math.abs(corner.y) < 1 && corner.z < 1) return true
  }
  return false
}

describe('the own body', () => {
  it('is there for nothing but its shadow while somebody stands and looks ahead', () => {
    const { look, drawnFor } = walker()
    look({})
    expect(drawnFor(EYES)).toEqual([])
    expect(drawnFor(SUN).length).toBeGreaterThan(3)
  })

  it('is drawn for whoever looks down at it, but never the head and what is on the back', () => {
    const { look, drawnFor } = walker()
    look({ pitch: -1.4 })
    const seen = drawnFor(EYES)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.length).toBeLessThan(drawnFor(SUN).length)
    for (const { material } of seen) expect((material as THREE.Material).colorWrite).toBe(true)
  })

  it('is never missing: whatever is in the picture is drawn, while somebody walks, runs, turns, crouches or carries something', () => {
    const random = createRandom(8)
    const summer: Clothing = { ...IN_THE_PHOTOS, top: 'shirt', hands: 'bare' }
    let [seen, left] = [0, 0]
    for (const clothing of [IN_THE_PHOTOS, summer]) for (const speed of [0, 1.4, 4]) for (const aspect of [16 / 9, 0.46]) {
      const { look, meshes } = walker(clothing)
      let progress = 0
      for (let n = 0; n < 150; n++) {
        progress += (speed * STEP) / 0.75
        const crouch = n % 50 > 30 ? 1 : 0
        const camera = look({
          pitch: -0.75 + Math.sin(n * 0.09) * 0.75, yaw: Math.sin(n * 0.05), motion: vec3(-Math.sin(Math.sin(n * 0.05)) * speed, 0, -Math.cos(Math.sin(n * 0.05)) * speed),
          stride: { count: Math.floor(progress), progress: progress % 1, length: 0.75 }, crouch, level: vec3(0, crouch ? 0.95 : EYE.y, 0),
          grips: { left: null, right: speed === 1.4 ? { position: vec3(0.25, 1.3 + between(random, -0.01, 0.01), -0.4), rotation: { x: 0, y: 0, z: 0, w: 1 }, fingers: HALF_CLOSED } : null },
        }, aspect)
        if (n % 3 > 0) continue
        for (const mesh of meshes) {
          if (!mesh.visible || !(mesh.material as THREE.Material).colorWrite) continue
          const isDrawn = mesh.layers.test(EYES)
          if (isInPicture(mesh, camera)) {
            seen++
            expect(isDrawn, `${speed} ${aspect} ${n}`).toBe(true)
          } else if (!isDrawn) left++
        }
      }
    }
    expect(seen).toBeGreaterThan(200)
    expect(left).toBeGreaterThan(400)
  })
})
