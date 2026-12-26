import * as THREE from 'three'
import { between, createRandom } from '../core/random'
import type { Plant, Ruins } from '../world/ruins'
import { TOWER } from '../world/site'
import { createBoards } from './boards'
import { Jackdaws } from './jackdaws'
import { fern, grass, plantMaterial } from './groundCover'
import { IvyLeaves } from './ivy'
import { createMasonry } from './masonry'
import { createFallenWood } from './objects'

/** Beyond this distance trunks and haze hide everything, metres. */
const SEEN_FROM = 75

type PlantKind = Plant['kind']
/** They keep growing in the shelter of the walls when the herbs of the forest are gone. */
const GROWTH: Readonly<Record<PlantKind, string>> = { fern: '0.85 + uHerbs * 0.5 - uSnow * 0.55', grass: '0.7 + uHerbs * 0.6 - uSnow * 0.5' }

const createPlants = (plants: readonly Plant[], kind: PlantKind): THREE.InstancedMesh => {
  const own = plants.filter((plant) => plant.kind === kind)
  const random = createRandom(own.length)
  const geometry = (kind === 'fern' ? fern : grass)(random)
  const mesh = new THREE.InstancedMesh(geometry, plantMaterial(`ruin-${kind}`, GROWTH[kind]), own.length)
  const pose = new THREE.Object3D()
  own.forEach(({ position, scale, yaw }, n) => {
    pose.position.set(position.x, position.y, position.z)
    pose.rotation.set(between(random, -0.12, 0.12), yaw, between(random, -0.12, 0.12))
    pose.scale.setScalar(scale)
    pose.updateMatrix()
    mesh.setMatrixAt(n, pose.matrix)
  })
  geometry.setAttribute('aRank', new THREE.InstancedBufferAttribute(Float32Array.from(own, () => random() * 0.88), 1))
  mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  return mesh
}

/** The tower, what grows on it and who lives there. */
export class RuinsView {
  readonly group = new THREE.Group()
  /** Too small to be seen in the mirror of the stream. */
  readonly details = new THREE.Group()
  private readonly ivy: IvyLeaves
  private readonly jackdaws = new Jackdaws()

  /** `density` (0..1) is the share of the leaves that is drawn. */
  constructor({ stones, boards, growth }: Ruins, density: number) {
    this.ivy = new IvyLeaves(growth.leaves, density)
    const vines = createFallenWood(growth.vines.map((nodes) => ({ nodes, moss: 0.1, solid: false })))
    vines.castShadow = false
    this.details.add(vines, createPlants(growth.plants, 'fern'), createPlants(growth.plants, 'grass'), this.jackdaws.mesh)
    this.group.add(createMasonry(stones), createBoards(boards), this.ivy.mesh, this.details)
  }

  /** `flight` is how long ago the jackdaws were startled, or null while they sit. */
  update(eye: THREE.Vector3, flight: number | null): void {
    const distance = Math.hypot(eye.x - TOWER.x, eye.z - TOWER.z)
    this.group.visible = distance < SEEN_FROM
    this.ivy.update(distance)
    this.jackdaws.update(flight)
  }
}
