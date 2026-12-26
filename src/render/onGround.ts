import * as THREE from 'three'
import { between, type Random } from '../core/random'
import { terrainNormal } from '../world/terrain'

const up = new THREE.Vector3(0, 1, 0)

/** Rotation that lays an object on the slope and then turns and tips it. */
export const layOnGround = (x: number, z: number, random: Random, tip: number): THREE.Quaternion => {
  const slope = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(...terrainNormal(x, z)))
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(between(random, -tip, tip), random() * 6.28, between(random, -tip, tip), 'YXZ'))
  return slope.multiply(turn)
}
