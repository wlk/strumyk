import * as THREE from 'three'
import { MUSHROOMS } from '../../config/mushrooms'
import type { EnvironmentState } from '../../config/environment'
import { Rolling } from '../../core/rolling'
import { isUp, type Mushroom } from '../../world/mushrooms'
import { WORLD } from '../../world/stream'
import { sheetsOf } from './models'
import { createMushroomDepthMaterial, createMushroomMaterial, SEEN_FROM } from './mushroomMaterial'
import { buildBody, type Body } from './sheets'

/** Length of the pieces along the stream, metres. */
const STRIP = 16
const MARGIN = 10
const KEEP = 24

const FIELDS = { position: 3, normal: 3, aColour: 3, aSkin: 4, aRoot: 4, aKind: 3 } as const
type Field = keyof typeof FIELDS
/** So many bodies are copied before somebody else may go on. */
const AT_ONCE = 4
/** Nothing of a mushroom is further away than this from where it stands, metres. */
const WIDEST = 0.3

const fieldsFor = (corners: number): Readonly<Record<Field, Float32Array>> => {
  const field = (name: Field) => new Float32Array(corners * FIELDS[name])
  return { position: field('position'), normal: field('normal'), aColour: field('aColour'), aSkin: field('aSkin'), aRoot: field('aRoot'), aKind: field('aKind') }
}

const sphereAround = (mushrooms: readonly Mushroom[], originX: number): THREE.Sphere => {
  const box = new THREE.Box3().setFromPoints(mushrooms.map(({ at }) => new THREE.Vector3(at.x - originX, at.y, at.z)))
  return box.expandByScalar(WIDEST).getBoundingSphere(new THREE.Sphere())
}

/** All mushrooms of a strip in one geometry: they are few, and no two have the same shape. */
export function* joinBodies(mushrooms: readonly Mushroom[], bodies: readonly Body[], originX: number): Generator<void, THREE.BufferGeometry> {
  const fields = fieldsFor(bodies.reduce((sum, { position }) => sum + position.length / 3, 0))
  const index = new Uint32Array(bodies.reduce((sum, body) => sum + body.index.length, 0))
  let [first, filled] = [0, 0]
  for (const [n, body] of bodies.entries()) {
    if (n % AT_ONCE === AT_ONCE - 1) yield
    const { at: { x, y, z }, rank, kind, seed, soil } = mushrooms[n]!
    const root = [x - originX, y, z, rank] as const
    const traits = [MUSHROOMS.indexOf(kind), (seed % 1000) / 1000, soil ? 1 : 0] as const
    fields.normal.set(body.normal, first * 3)
    fields.aColour.set(body.colour, first * 3)
    fields.aSkin.set(body.skin, first * 4)
    const corners = body.position.length / 3
    for (let corner = 0; corner < corners; corner++) {
      const to = first + corner
      for (let k = 0; k < 3; k++) {
        fields.position[to * 3 + k] = body.position[corner * 3 + k]! + root[k]!
        fields.aKind[to * 3 + k] = traits[k]!
      }
      for (let k = 0; k < 4; k++) fields.aRoot[to * 4 + k] = root[k]!
    }
    for (let k = 0; k < body.index.length; k++) index[filled++] = first + body.index[k]!
    first += corners
  }
  const geometry = new THREE.BufferGeometry()
  for (const name of Object.keys(FIELDS) as Field[]) geometry.setAttribute(name, new THREE.BufferAttribute(fields[name], FIELDS[name]))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  geometry.boundingSphere = sphereAround(mushrooms, originX)
  return geometry
}

interface Strip { readonly mesh: THREE.Mesh | null; /** The lowest rank of each kind: below it none of them is up. */ readonly first: readonly number[] }

/** Mushrooms around the player. Which of them are up follows the season. */
export class MushroomsView {
  readonly group = new THREE.Group()
  readonly row: Rolling<Strip>
  private readonly up: { value: readonly number[] } = { value: MUSHROOMS.map(() => 0) }
  private readonly material = createMushroomMaterial(this.up)
  private readonly depth = createMushroomDepthMaterial(this.up)

  constructor(private readonly mushrooms: readonly Mushroom[]) {
    const from = WORLD.playMinX - MARGIN
    const strips = Map.groupBy(mushrooms, ({ at }) => Math.floor((at.x - from) / STRIP))
    this.row = new Rolling<Strip>({
      from, size: STRIP, count: Math.ceil((WORLD.playMaxX + MARGIN - from) / STRIP), reach: SEEN_FROM + 4, keep: SEEN_FROM + KEEP,
      make: (n) => this.make(from + n * STRIP, strips.get(n) ?? []),
      drop: ({ mesh }) => { if (mesh) { this.group.remove(mesh); mesh.geometry.dispose() } },
    })
  }

  private *make(from: number, mushrooms: readonly Mushroom[]): Generator<void, Strip> {
    if (mushrooms.length === 0) return { mesh: null, first: [] }
    const bodies: Body[] = []
    for (const mushroom of mushrooms) {
      bodies.push(buildBody(sheetsOf(mushroom)))
      yield
    }
    const mesh = new THREE.Mesh(yield* joinBodies(mushrooms, bodies, from), this.material)
    mesh.position.x = from
    mesh.customDepthMaterial = this.depth
    mesh.castShadow = mesh.receiveShadow = true
    this.group.add(mesh)
    return { mesh, first: MUSHROOMS.map((kind) => Math.min(Infinity, ...mushrooms.filter((one) => one.kind === kind).map(({ rank }) => rank))) }
  }

  update({ mushrooms }: Pick<EnvironmentState, 'mushrooms'>): void {
    this.up.value = mushrooms
    for (const [n, { mesh, first }] of this.row.pieces) if (mesh) mesh.visible = this.row.distance(n) < SEEN_FROM && first.some((rank, kind) => rank < mushrooms[kind]!)
  }

  /** All that are up in this season, near and far. */
  get standing(): readonly Mushroom[] { return this.mushrooms.filter((one) => isUp(one, this.up.value)) }

  /** What the strips share; it is not in the scene where no strip is. */
  dispose(): void { this.material.dispose(); this.depth.dispose() }
}
