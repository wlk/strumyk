import * as THREE from 'three'
import { add, lerp, quatFromAxis, quatMultiply, rotate, smoothstep, vec3, type Vec3 } from '../core/math'
import type { Dirt } from '../player/dirt'
import { FACES } from '../player/face'
import { lookOf, type Look } from '../player/look'
import { BODY, BONES, EYE, fingerBone, FINGERS, HAND, PHALANGES, signOf, SIDES, TOES, type Bone, type BonePose, type FigurePose } from '../player/skeleton'
import { createClothes } from './bodyMaterial'
import { backpack, bodyParts, type Joint, type Part, type Parts } from './bodyShape'
import { createFace } from './head/faceMaterial'
import { crudeHead, HEAD_PARTS } from './head/headShape'
import { crudeHood, HOOD_DOWN, HOOD_UP, NAPE } from './head/hoodShape'
import type { Skins } from './head/skinGeometry'
import { createSkin } from './head/skinMaterial'
import { castSkyShade, clearSkyShade } from './skyShade'

const JOINTS: readonly Joint[] = [...BONES, 'hood']
/** Places of the joints of the upright person that the shape was made for. */
const jointPlaces = (): ReadonlyMap<Joint, Vec3> => new Map<Joint, Vec3>([
  ['pelvis', { x: 0, y: BODY.hip.y, z: 0 }], ['chest', { x: 0, y: BODY.waist, z: 0 }], ['neck', { x: 0, y: BODY.throat, z: 0 }], ['head', { x: 0, y: BODY.head, z: 0 }], ['hood', { x: 0, ...NAPE }],
  ...SIDES.flatMap((side): (readonly [Joint, Vec3])[] => {
    const sign = signOf(side)
    const [arm, leg] = [sign * BODY.shoulder.x, sign * BODY.hip.x]
    const eye: Vec3 = { x: sign * EYE.x, y: EYE.y, z: -EYE.ahead }
    const fingers = Array.from({ length: FINGERS * PHALANGES }, (_, i): readonly [Bone, Vec3] => {
      const [n, joint] = [Math.floor(i / PHALANGES), i % PHALANGES]
      const { base, direction, lengths } = HAND[n]!
      const along = lengths.slice(0, joint).reduce((sum, l) => sum + l, 0)
      return [fingerBone(side, n, joint), { x: arm + sign * (base.x + direction.x * along), y: BODY.wrist + base.y + direction.y * along, z: base.z + direction.z * along }]
    })
    return [
      [`${side}:eye`, eye], [`${side}:lid`, eye],
      [`${side}:upperArm`, { x: arm, y: BODY.shoulder.y, z: 0 }], [`${side}:foreArm`, { x: arm, y: BODY.elbow, z: 0 }], [`${side}:hand`, { x: arm, y: BODY.wrist, z: 0 }],
      [`${side}:thigh`, { x: leg, y: BODY.hip.y, z: 0 }], [`${side}:shin`, { x: leg, y: BODY.knee, z: 0 }], [`${side}:foot`, { x: leg, y: BODY.ankle, z: 0 }],
      [`${side}:toes`, { x: leg, y: TOES.up, z: -TOES.ahead }],
      ...fingers,
    ]
  }),
])

const buildGeometry = (parts: readonly Part[]): THREE.BufferGeometry => {
  const count = parts.reduce((sum, { surface }) => sum + surface.position.length / 3, 0)
  const [position, normal, cloth] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count)]
  const [bones, shares] = [new Uint16Array(count * 4), new Float32Array(count * 4)]
  const [open, detail] = [new Float32Array(count), new Float32Array(count * 4)]
  const index = new Uint32Array(parts.reduce((sum, { surface }) => sum + surface.index.length, 0))
  const numberOf = new Map(JOINTS.map((bone, i) => [bone, i]))
  let [corner, triangle] = [0, 0]
  for (const { surface, cloth: kind, follow, detail: detailAt, open: openAt } of parts) {
    const { position: p } = surface
    position.set(p, corner * 3)
    normal.set(surface.normal, corner * 3)
    open.set(openAt, corner)
    index.set(surface.index.map((i) => i + corner), triangle)
    for (let i = 0; i < p.length / 3; i++) {
      const [bone, next, share] = follow(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)
      bones.set([numberOf.get(bone)!, numberOf.get(next)!], (corner + i) * 4)
      shares.set([1 - share, share], (corner + i) * 4)
      if (detailAt) detail.set(detailAt(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!), (corner + i) * 4)
    }
    cloth.fill(kind, corner, corner + p.length / 3)
    corner += p.length / 3
    triangle += surface.index.length
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('aCloth', new THREE.BufferAttribute(cloth, 1))
  geometry.setAttribute('aOpen', new THREE.BufferAttribute(open, 1))
  if (parts.some((part) => part.detail)) geometry.setAttribute('aDetail', new THREE.BufferAttribute(detail, 4))
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4))
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(shares, 4))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return geometry
}

/** Shapes take long to make and are the same for everybody: each is made once, when it is needed, and never given back. */
class Lasting {
  private geometry: THREE.BufferGeometry | null = null
  private made: ReadonlyMap<Parts, readonly Part[]> = new Map()
  private readonly pieces: readonly Parts[]

  constructor(...pieces: readonly Parts[]) { this.pieces = pieces }

  get whole(): THREE.BufferGeometry {
    if (!this.geometry) {
      this.geometry = buildGeometry(this.pieces.flatMap((piece) => this.made.get(piece) ?? piece()))
      this.made = new Map()
    }
    return this.geometry
  }

  /** Everything that `whole` would do at once, in steps. */
  get steps(): readonly (() => void)[] {
    if (this.geometry) return []
    return [...this.pieces.map((piece) => () => { if (!this.geometry) this.made = new Map([...this.made, [piece, piece()]]) }), () => this.whole]
  }
}
const SHAPES = {
  body: new Lasting(bodyParts), pack: new Lasting(() => [backpack()]), head: new Lasting(...HEAD_PARTS), hoodUp: new Lasting(...HOOD_UP), hoodDown: new Lasting(...HOOD_DOWN),
  /** Only their shadows are seen. A simple head throws nearly the same one as the real head, for a fraction of the triangles. */
  headShadow: new Lasting(() => [crudeHead()]), ownShadow: new Lasting(() => [crudeHead(), backpack()]), hoodShadow: new Lasting(() => [crudeHood()]),
} as const

/** All that has to be made before somebody can be seen, in pieces: together they would stop the picture. */
export const preparations = (skins: Skins): readonly (() => void)[] =>
  [...Object.values(SHAPES).flatMap((shape) => shape.steps), ...FACES.map((face) => () => skins.of(face))]

interface Layer {
  readonly geometry: THREE.BufferGeometry
  readonly material: THREE.Material
  readonly castsShadow: boolean
  /** Only there while the hood is over the head or on its way (`up`), or while it lies behind the neck (`down`). */
  readonly hood?: 'up' | 'down'
}
/** Something that throws a shadow, but is not seen itself. */
const unseen = (): THREE.Material => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
/** What a body is made of, and a way to give all of it the colours of a look. */
interface Outfit {
  readonly layers: readonly Layer[]
  readonly wear: (look: Look) => void
  readonly dirty: (dirt: Dirt) => void
  /** How far the hood is over the head, 0..1: it shades the face. */
  readonly hood: THREE.IUniform<number>
}
/** The camera sits in the head of the own body: it would only be in the way. */
const outfitOf = (skins: Skins | null, look: Look): Outfit => {
  const clothes = createClothes(look)
  const [hood, shade] = [{ value: 0 }, unseen()]
  const body: Layer = { geometry: SHAPES.body.whole, material: clothes.material, castsShadow: true }
  const hoodShadow: Layer = { geometry: SHAPES.hoodShadow.whole, material: shade, castsShadow: true, hood: 'up' }
  if (!skins) return { layers: [body, { geometry: SHAPES.ownShadow.whole, material: shade, castsShadow: true }, hoodShadow], wear: clothes.wear, dirty: clothes.dirty, hood }
  const [skin, face] = [createSkin(look, hood), createFace(look, hood)]
  return {
    layers: [
      body, { geometry: SHAPES.pack.whole, material: clothes.material, castsShadow: true },
      { geometry: skins.of(look.face), material: skin.material, castsShadow: false },
      { geometry: SHAPES.head.whole, material: face.material, castsShadow: false }, { geometry: SHAPES.headShadow.whole, material: shade, castsShadow: true },
      { geometry: SHAPES.hoodUp.whole, material: clothes.material, castsShadow: false, hood: 'up' }, hoodShadow,
      { geometry: SHAPES.hoodDown.whole, material: clothes.material, castsShadow: true, hood: 'down' },
    ],
    wear: (next) => { for (const part of [clothes, skin, face]) part.wear(next) },
    dirty: clothes.dirty,
    hood,
  }
}
/** Where the skin is in the layers of a body with a head. */
const SKIN = 2

/** While it lies behind the neck, the hood is turned back so far (radians), and that small. */
const HOOD_BACK = { turned: 1.75, size: 0.62 } as const
const RIGHT = vec3(1, 0, 0)
/** From the joint of the head to the nape, around which the hood turns. */
const TO_NAPE = vec3(0, NAPE.y - BODY.head, NAPE.z)
/** The hood goes along with the head. `up`: 0 behind the neck, 1 over the head. */
const hoodOn = ({ position, rotation }: BonePose, up: number): BonePose =>
  ({ position: add(position, rotate(rotation, TO_NAPE)), rotation: quatMultiply(rotation, quatFromAxis(RIGHT, HOOD_BACK.turned * (1 - up))) })

/** Nothing of a body is further away from its waist than this, metres. */
const REACH = 1.35

/**
 * The body of a walker: skinned meshes that are posed bone by bone. Of their own body players never see head and
 * backpack, only the shadow of them. Other walkers are seen whole, with a face. Without a pose a body is nothing but a point.
 */
export class PlayerBody {
  readonly group = new THREE.Group()
  private readonly bones = JOINTS.map(() => new THREE.Bone())
  private readonly meshes: readonly THREE.SkinnedMesh[]
  private readonly outfit: Outfit
  private look: Look = lookOf('')
  /** Where the body is: the meshes themselves never move, only their bones. */
  private readonly around = new THREE.Sphere(new THREE.Vector3(), REACH)
  private readonly turn = new THREE.Quaternion()
  private readonly place = new THREE.Vector3()
  private readonly size = new THREE.Vector3(1, 1, 1)

  /** Without skins it is the body that the camera sits in. */
  constructor(private readonly skins: Skins | null = null) {
    const places = jointPlaces()
    const inverses = JOINTS.map((bone) => { const { x, y, z } = places.get(bone)!; return new THREE.Matrix4().makeTranslation(-x, -y, -z) })
    // The bones are placed in the world one by one: there is no chain of parents to follow.
    for (const bone of this.bones) {
      bone.matrixAutoUpdate = bone.matrixWorldAutoUpdate = false
      bone.matrixWorld.makeScale(0, 0, 0)
    }
    const skeleton = new THREE.Skeleton(this.bones, inverses)
    this.outfit = outfitOf(skins, this.look)
    this.meshes = this.outfit.layers.map(({ geometry, material }) => {
      const mesh = new THREE.SkinnedMesh(geometry, material)
      mesh.bind(skeleton, new THREE.Matrix4())
      // Without a ball of its own three.js would look at every corner to find one.
      mesh.boundingSphere = this.around
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      this.group.add(mesh)
      return mesh
    })
  }

  /**
   * `shadow` of the sun: only while it is drawn often enough to follow the movement. The shade under an open sky is always there.
   * `hood`: 0 behind the neck, 1 over the head.
   */
  update(pose: FigurePose, shadow: boolean, hood = 0): void {
    const over = smoothstep(0, 1, hood)
    this.outfit.hood.value = over
    JOINTS.forEach((name, i) => {
      const { position: p, rotation: q } = name === 'hood' ? hoodOn(pose.get('head')!, over) : pose.get(name)!
      this.size.setScalar(name === 'hood' ? lerp(HOOD_BACK.size, 1, over) : 1)
      this.bones[i]!.matrixWorld.compose(this.place.set(p.x, p.y, p.z), this.turn.set(q.x, q.y, q.z, q.w), this.size)
    })
    const { x, y, z } = pose.get('chest')!.position
    this.around.center.set(x, y, z)
    this.meshes.forEach((mesh, i) => {
      const { castsShadow, hood: only } = this.outfit.layers[i]!
      mesh.visible = !only || (only === 'up') === hood > 0
      mesh.castShadow = shadow && castsShadow
      // Others are often behind the player: then neither the picture nor the mirror image has to draw them.
      mesh.frustumCulled = !!this.skins
    })
    // Only one body can darken the ground under an open sky: the one that is always in the picture.
    if (this.skins) return
    if (this.group.visible) castSkyShade(pose)
    else clearSkyShade()
  }

  /** Mud and water stick to boots and trousers. */
  dirty(dirt: Dirt): void { this.outfit.dirty(dirt) }

  /** Clothes and face get the colours of this look. */
  wear(look: Look): void {
    if (look === this.look) return
    this.look = look
    this.outfit.wear(look)
    if (this.skins) this.meshes[SKIN]!.geometry = this.skins.of(look.face)
  }

  placeOf(bone: Bone): THREE.Vector3 { return new THREE.Vector3().setFromMatrixPosition(this.bones[BONES.indexOf(bone)]!.matrixWorld) }

  dispose(): void {
    if (!this.skins) clearSkyShade()
    this.meshes[0]!.skeleton.dispose()
    for (const material of new Set(this.outfit.layers.map((layer) => layer.material))) material.dispose()
  }
}
