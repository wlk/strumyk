import * as THREE from 'three'
import { SEEN_BY } from '../src/render/layers'

/** Who draws what, for tests of meshes that show each viewer something else. */

export type Viewer = keyof typeof SEEN_BY

/** Somebody who looks along −z through a wide screen, unless told otherwise. Up is a positive pitch. */
export const eyesAt = ({ at = [0, 1.7, 0], yaw = 0, pitch = 0 }: { readonly at?: readonly [number, number, number]; readonly yaw?: number; readonly pitch?: number } = {}): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.08, 190)
  camera.rotation.set(pitch, yaw, 0, 'YXZ')
  camera.position.set(...at)
  camera.updateMatrixWorld()
  for (const layer of SEEN_BY.eyes) camera.layers.enable(layer)
  return camera
}

export const layersOf = (viewer: Viewer): THREE.Layers => {
  const layers = new THREE.Layers()
  for (const layer of SEEN_BY[viewer]) layers.enable(layer)
  return layers
}

/** three.js tells a mesh who is about to draw it. */
const announce = (mesh: THREE.InstancedMesh, viewer: Viewer): void => {
  const [camera, any] = [Object.assign(new THREE.Camera(), { layers: layersOf(viewer) }), null as never]
  if (viewer === 'eyes' || viewer === 'water') mesh.onBeforeRender(any, any, camera, any, any, any)
  else mesh.onBeforeShadow(any, any, camera, camera, any, any, any)
}

/** The meshes of it that the eyes, the water or the sun draws. */
const meshesFor = (viewer: Viewer, group: THREE.Object3D, hidden: readonly THREE.Object3D[] = []): readonly THREE.Mesh[] => {
  const seen = layersOf(viewer)
  const visit = (object: THREE.Object3D): readonly THREE.Mesh[] => {
    if (!object.visible || hidden.includes(object)) return []
    const below = object.children.flatMap(visit)
    if (!(object instanceof THREE.Mesh) || !object.layers.test(seen)) return below
    if (!(object instanceof THREE.InstancedMesh)) return [object, ...below]
    announce(object, viewer)
    return object.count > 0 ? [object, ...below] : below
  }
  return visit(group)
}
const isInstanced = (mesh: THREE.Mesh): mesh is THREE.InstancedMesh => mesh instanceof THREE.InstancedMesh

/** Those that show many copies: `count` of each is what they see. `hidden` is not there for them at all. */
export const drawnFor = (viewer: Viewer, group: THREE.Object3D, hidden: readonly THREE.Object3D[] = []): readonly THREE.InstancedMesh[] => meshesFor(viewer, group, hidden).filter(isInstanced)

/** How many corners somebody draws of all of them. */
export const cornersFor = (viewer: Viewer, objects: readonly THREE.Object3D[]): number =>
  objects.flatMap((object) => meshesFor(viewer, object)).reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count * (isInstanced(mesh) ? mesh.count : 1), 0)
