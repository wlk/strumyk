import * as THREE from 'three'
import type { ItemKind } from '../world/kinds'

type Direction = readonly [x: number, y: number, z: number]

/** How a thing is held before the camera. Directions as the camera sees them: to the right, up, and toward it. */
interface Pose {
  /** Where its long side (+x) points. */
  readonly along: Direction
  /** Where its upper side (+y) looks, as far as the long side leaves a choice. */
  readonly upper: Direction
  /**
   * Distance of the camera from the middle, in radii of the thing. Close by, the near end of a stick is thick and the far one thin:
   * a stick is fifty times as long as it is thick, and flat from the side there would be a line and no stick.
   */
  readonly away: number
}

/** The camera looks down on things a little, radians. */
export const LOOKS_DOWN = 0.45
const UPRIGHT: Direction = [0, Math.cos(LOOKS_DOWN), Math.sin(LOOKS_DOWN)]

const POSES: Readonly<Record<ItemKind, Pose>> = {
  rock: { along: [1, -0.1, 0.35], upper: UPRIGHT, away: 4 },
  stick: { along: [0.5, 0.5, -0.75], upper: [-0.4, 0.8, 0.4], away: 1.6 },
  branch: { along: [0.5, 0.42, -0.6], upper: [-0.3, 0.6, 0.7], away: 1.5 },
  log: { along: [0.6, 0.4, -0.75], upper: UPRIGHT, away: 2 },
  shovel: { along: [-0.5, -0.62, 0.45], upper: [-0.35, 0.3, 0.9], away: 1.7 },
  bark: { along: [0.62, 0.62, -0.35], upper: [-0.45, 0.35, 0.85], away: 3 },
  fungus: { along: [1, 0, 0.3], upper: UPRIGHT, away: 4 },
  moss: { along: [1, 0, 0.3], upper: UPRIGHT, away: 4 },
}

/** Share of the picture that stays free around the thing. */
const MARGIN = 0.04

/** Where a thing is before a camera that stands at zero and looks along -z, and what that camera takes in. */
export interface Portrait {
  readonly turn: THREE.Quaternion
  /** Of the origin of the thing, metres. */
  readonly middle: THREE.Vector3
  readonly projection: THREE.Matrix4
  /** Of the thing, metres. */
  readonly radius: number
  readonly distance: number
}

const turnTo = ({ along, upper }: Pose): THREE.Quaternion => {
  const x = new THREE.Vector3(...along).normalize()
  const z = x.clone().cross(new THREE.Vector3(...upper)).normalize()
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z))
}

/** Every thing fills its picture, whatever its shape and size. */
export const poseFor = (kind: ItemKind, geometry: THREE.BufferGeometry, scale: number): Portrait => {
  const pose = POSES[kind]
  const turn = turnTo(pose)
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  const { center, radius: size } = geometry.boundingSphere!
  const radius = size * scale
  const distance = radius * pose.away
  const middle = center.clone().multiplyScalar(-scale).applyQuaternion(turn).add(new THREE.Vector3(0, 0, -distance))
  const position = geometry.getAttribute('position')
  const [corner, seen] = [new THREE.Vector3(), new THREE.Box2()]
  for (let n = 0; n < position.count; n++) {
    corner.fromBufferAttribute(position, n).multiplyScalar(scale).applyQuaternion(turn).add(middle)
    seen.expandByPoint(new THREE.Vector2(corner.x / -corner.z, corner.y / -corner.z))
  }
  const [at, wide] = [seen.getCenter(new THREE.Vector2()), seen.getSize(new THREE.Vector2())]
  const half = Math.max(wide.x, wide.y) / 2 / (1 - MARGIN)
  const [near, far] = [(distance - radius) * 0.9, (distance + radius) * 1.1]
  const projection = new THREE.Matrix4().makePerspective((at.x - half) * near, (at.x + half) * near, (at.y + half) * near, (at.y - half) * near, near, far)
  return { turn, middle, projection, radius, distance }
}
