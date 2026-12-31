import * as THREE from 'three'
import type { Vec3 } from '../core/math'
import type { Edges } from './edges'

/** Every so many corners of a garment are measured: those between them lie some millimetres apart. */
const SOME = 3
/** Less than this share of a corner is not worth asking for its bone. */
const HARDLY = 0.05
/** Between two bones cloth is pulled a little out of the boxes around both, metres. */
const PULLED = 0.03

/** What of a garment or of skin hangs on one bone: a box around it, which turns with the bone. */
export interface Flesh { readonly bone: number; /** From the bone, metres. */ readonly middle: THREE.Vector3; /** Half of its sides. */ readonly half: THREE.Vector3 }

/** `places`: where every bone is in the upright body. */
export const fleshOf = (geometry: THREE.BufferGeometry, places: readonly Vec3[]): readonly Flesh[] => {
  const [position, bones, shares] = (['position', 'skinIndex', 'skinWeight'] as const).map((name) => geometry.getAttribute(name))
  if (!position || !bones || !shares) return []
  const boxes = new Map<number, THREE.Box3>()
  const corner = new THREE.Vector3()
  for (let n = 0; n < position.count; n += SOME) {
    corner.fromBufferAttribute(position, n)
    for (let k = 0; k < 4; k++) {
      if (shares.getComponent(n, k) < HARDLY) continue
      const bone = bones.getComponent(n, k)
      boxes.set(bone, (boxes.get(bone) ?? new THREE.Box3()).expandByPoint(corner))
    }
  }
  return [...boxes].map(([bone, box]) => ({
    bone, middle: box.getCenter(new THREE.Vector3()).sub(new THREE.Vector3().copy(places[bone]!)), half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5).addScalar(PULLED),
  }))
}

/** Whether any of it may be in the picture. */
export const isInPicture = (flesh: readonly Flesh[], bones: readonly THREE.Bone[], edges: Edges): boolean =>
  flesh.some(({ bone, middle, half }) => edges.mayShowBox(bones[bone]!.matrixWorld, middle, half))
