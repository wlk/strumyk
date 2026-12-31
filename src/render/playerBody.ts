import * as THREE from 'three'
import { add, lerp, quatFromAxis, quatInverse, quatMix, quatMultiply, rotate, smoothstep, vec3, type Quat, type Vec3 } from '../core/math'
import { hasHood, IN_THE_PHOTOS, isSame, type Clothing } from '../player/clothing'
import type { Dirt } from '../player/dirt'
import { lookOf, type Look } from '../player/look'
import { BODY, BONES, SIDES, type Bone, type BonePose, type FigurePose, type Side } from '../player/skeleton'
import { createClothes, type WornClothes } from './bodyMaterial'
import { ARM_JOINTS } from './bodyShape'
import { Edges, type Room } from './edges'
import { fleshOf, isInPicture, type Flesh } from './flesh'
import { geometryOf } from './geometry'
import { createFace } from './head/faceMaterial'
import { NAPE } from './head/hoodShape'
import type { Skins } from './head/skinGeometry'
import { createSkin } from './head/skinMaterial'
import { LAYERS } from './layers'
import { jointPlaces, JOINTS } from './patterns'
import { castSkyShade, clearSkyShade } from './skyShade'
import { isReady, OTHERS, OWN, type Worn } from './wardrobe'

interface Layer {
  /** What is drawn there depends on the clothes. The skin of a face depends on whose it is: `face`. */
  readonly worn: Worn | 'face'
  readonly material: THREE.Material
  readonly castsShadow: boolean
  /** Only there while the hood is over the head or on its way (`up`), or while it lies behind the neck (`down`). */
  readonly hood?: 'up' | 'down'
  /** It throws a shadow, but nobody sees it. */
  readonly isUnseen?: boolean
}
/** Only the depth of it counts, for the shadow. The water asks for it as well, because it looks for simple things as the far shadows do, and gets nothing to see. */
const unseen = (): THREE.Material => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
/** What a body is made of, and a way to give all of it the colours of a look. */
interface Outfit {
  readonly layers: readonly Layer[]
  readonly wear: WornClothes['wear']
  readonly dirty: WornClothes['dirty']
  /** How far the hood is over the head, 0..1: it shades the face. */
  readonly hood: THREE.IUniform<number>
}
/** The camera sits in the head of the own body: it would only be in the way. */
const outfitOf = (hasFace: boolean): Outfit => {
  const [clothes, hood] = [createClothes(), { value: 0 }]
  const { dirty } = clothes
  const onHead = { uHood: hood, uPeak: { value: 0 }, uScarfOn: { value: 1 } }
  const cloth = { material: clothes.material, castsShadow: true }
  const shadow = { material: unseen(), castsShadow: true, isUnseen: true }
  const everybody: readonly Layer[] = [
    { ...cloth, worn: OWN.legs }, { ...cloth, worn: OWN.top }, { ...cloth, worn: OWN.hands },
    { ...shadow, worn: OWN.headShadow }, { ...shadow, worn: OWN.hoodShadow, hood: 'up' },
  ]
  if (!hasFace) return { layers: [...everybody, { ...shadow, worn: OWN.pack }], wear: clothes.wear, dirty, hood }
  const [skin, face] = [createSkin(onHead), createFace(onHead)]
  const above = { material: face.material, castsShadow: false }
  return {
    layers: [
      ...everybody, { ...cloth, worn: OWN.pack }, { ...cloth, worn: OTHERS.collar, castsShadow: false },
      { worn: 'face', material: skin.material, castsShadow: false }, { ...above, worn: OTHERS.eyes }, { ...above, worn: OTHERS.hat }, { ...above, worn: OTHERS.scarf },
      { ...cloth, worn: OTHERS.hoodUp, castsShadow: false, hood: 'up' }, { ...cloth, worn: OTHERS.hoodDown, hood: 'down' },
    ],
    wear: (look, clothing) => {
      for (const part of [clothes, skin, face]) part.wear(look, clothing)
      onHead.uPeak.value = Number(clothing.hat === 'cap')
      onHead.uScarfOn.value = Number(clothing.scarf)
    },
    dirty,
    hood,
  }
}
/** Drawn where somebody wears nothing. */
const NOTHING = geometryOf({ position: [[], 3] })

/** While it lies behind the neck, the hood is turned back so far (radians), and that small. */
const HOOD_BACK = { turned: 1.75, size: 0.62 } as const
const RIGHT = vec3(1, 0, 0)
/** From the joint of the head to the nape, around which the hood turns. */
const TO_NAPE = vec3(0, NAPE.y - BODY.head, NAPE.z)
/** The hood goes along with the head. `up`: 0 behind the neck, 1 over the head. */
const hoodOn = ({ position, rotation }: BonePose, up: number): BonePose =>
  ({ position: add(position, rotate(rotation, TO_NAPE)), rotation: quatMultiply(rotation, quatFromAxis(RIGHT, HOOD_BACK.turned * (1 - up))) })

/** How far a hand is turned on its forearm, around the length of it. */
const turnOn = (foreArm: Quat, hand: Quat): Quat => {
  const { y, w } = quatMultiply(quatInverse(foreArm), hand)
  const size = Math.hypot(y, w)
  return size < 1e-6 ? STRAIGHT : { x: 0, y: y / size, z: 0, w: w / size }
}
const STRAIGHT: Quat = { x: 0, y: 0, z: 0, w: 1 }
/** A joint between those of the pose: it stands halfway, so that skin bends and turns over some length and not in one place. */
const between = (pose: FigurePose, side: Side, joint: (typeof ARM_JOINTS)[number]): BonePose => {
  const { position, rotation } = pose.get(`${side}:foreArm`)!
  if (joint === 'elbow') return { position, rotation: quatMix(pose.get(`${side}:upperArm`)!.rotation, rotation, 0.5) }
  const turn = turnOn(rotation, pose.get(`${side}:hand`)!.rotation)
  return { position, rotation: quatMultiply(rotation, joint === 'midArm' ? quatMix(STRAIGHT, turn, 0.5) : turn) }
}
/** Where each joint of the picture is, in the order of `JOINTS`. `up`: how far the hood is over the head. */
const PLACES: readonly ((pose: FigurePose, up: number) => BonePose)[] = JOINTS.map((name) => {
  if (name === 'hood') return (pose, up) => hoodOn(pose.get('head')!, up)
  const [side, joint] = [SIDES.find((one) => name.startsWith(one)), ARM_JOINTS.find((one) => name.endsWith(`:${one}`))]
  return side && joint ? (pose) => between(pose, side, joint) : (pose) => pose.get(name as Bone)!
})
const HOOD = JOINTS.indexOf('hood')

/** The same places in the upright body. */
const UPRIGHT: readonly Vec3[] = [jointPlaces()].flatMap((places) => JOINTS.map((joint) => places.get(joint)!))

/** Nothing of a body is further away from its waist than this, metres. */
const REACH = 1.35

/** In this picture the eyes do not see the mesh, or everybody does. The water leaves out the own body, and of others those that nobody sees have no colour. */
const showToSunOnly = ({ layers }: THREE.Object3D, is: boolean): void => {
  layers.set(is ? LAYERS.shade : LAYERS.everybody)
  if (is) layers.enable(LAYERS.simple)
}
const AT_ONCE: Room = { moved: 0, turned: 0 }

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
  private clothing: Clothing = IN_THE_PHOTOS
  /** Where the body is: the meshes themselves never move, only their bones. */
  private readonly around = new THREE.Sphere(new THREE.Vector3(), REACH)
  private readonly turn = new THREE.Quaternion()
  private readonly place = new THREE.Vector3()
  private readonly size = new THREE.Vector3(1, 1, 1)
  private readonly flesh = new Map<THREE.BufferGeometry, readonly Flesh[]>()
  private readonly edges = new Edges(AT_ONCE)

  /** Without skins it is the body that the camera sits in. What is missing of the clothes is made at once. */
  constructor(private readonly skins: Skins | null = null, clothing: Clothing = IN_THE_PHOTOS) {
    const inverses = UPRIGHT.map(({ x, y, z }) => new THREE.Matrix4().makeTranslation(-x, -y, -z))
    // The bones are placed in the world one by one: there is no chain of parents to follow.
    for (const bone of this.bones) {
      bone.matrixAutoUpdate = bone.matrixWorldAutoUpdate = false
      bone.matrixWorld.makeScale(0, 0, 0)
    }
    const skeleton = new THREE.Skeleton(this.bones, inverses)
    this.outfit = outfitOf(!!skins)
    this.meshes = this.outfit.layers.map(({ material, isUnseen = false }) => {
      const mesh = new THREE.SkinnedMesh(NOTHING, material)
      mesh.bind(skeleton, new THREE.Matrix4())
      // Without a ball of its own three.js would look at every corner to find one.
      mesh.boundingSphere = this.around
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      showToSunOnly(mesh, isUnseen)
      this.group.add(mesh)
      return mesh
    })
    this.putOn(this.look, clothing)
  }

  /**
   * `shadow` of the sun: only while it is drawn often enough to follow the movement. The shade under an open sky is always there.
   * `wantedHood`: 0 behind the neck, 1 over the head.
   */
  update(pose: FigurePose, shadow: boolean, wantedHood = 0): void {
    // The coat may still be in the making. Its hood must not shade the face before it is there.
    const hood = hasHood(this.clothing) ? wantedHood : 0
    const over = smoothstep(0, 1, hood)
    this.outfit.hood.value = over
    PLACES.forEach((placeIn, i) => {
      const { position: p, rotation: q } = placeIn(pose, over)
      this.size.setScalar(i === HOOD ? lerp(HOOD_BACK.size, 1, over) : 1)
      this.bones[i]!.matrixWorld.compose(this.place.set(p.x, p.y, p.z), this.turn.set(q.x, q.y, q.z, q.w), this.size)
    })
    const { x, y, z } = pose.get('chest')!.position
    this.around.center.set(x, y, z)
    this.meshes.forEach((mesh, i) => {
      const { castsShadow, hood: only } = this.outfit.layers[i]!
      mesh.visible = mesh.geometry !== NOTHING && (!only || (only === 'up') === hood > 0)
      mesh.castShadow = shadow && castsShadow
      // Others are often behind the player: then neither the picture nor the mirror image has to draw them.
      mesh.frustumCulled = !!this.skins
    })
    // Only one body can darken the ground under an open sky: the one that is always in the picture.
    if (this.skins) return
    if (this.group.visible) castSkyShade(pose)
    else clearSkyShade()
  }

  /** To be called after `update`, for the own body: whoever looks ahead sees nothing of themselves, and then it is there only for its shadow. */
  showTo(camera: THREE.PerspectiveCamera): void {
    this.edges.follow(camera)
    this.meshes.forEach((mesh, i) => {
      if (!mesh.visible || this.outfit.layers[i]!.isUnseen) return
      const { geometry } = mesh
      const flesh = this.flesh.get(geometry) ?? fleshOf(geometry, UPRIGHT)
      this.flesh.set(geometry, flesh)
      showToSunOnly(mesh, !isInPicture(flesh, this.bones, this.edges))
    })
  }

  /** Mud and water stick to boots and trousers. */
  dirty(dirt: Dirt): void { this.outfit.dirty(dirt) }

  /**
   * Clothes and face get the colours of this look at once. Other clothes are ordered, and put on when all of them are there: call it
   * in every picture.
   */
  wear(look: Look, clothing: Clothing = this.clothing): void {
    const isOther = !isSame(clothing, this.clothing)
    if (look === this.look && !isOther) return
    this.putOn(look, isOther && !isReady(clothing, !!this.skins, false) ? this.clothing : clothing)
  }

  private putOn(look: Look, clothing: Clothing): void {
    this.look = look
    this.clothing = clothing
    this.outfit.wear(look, clothing)
    this.outfit.layers.forEach(({ worn }, i) => {
      this.meshes[i]!.geometry = worn === 'face' ? this.skins!.of(look.face) : worn(clothing)?.whole ?? NOTHING
    })
  }

  placeOf(bone: Bone): THREE.Vector3 { return new THREE.Vector3().setFromMatrixPosition(this.bones[BONES.indexOf(bone)]!.matrixWorld) }

  dispose(): void {
    if (!this.skins) clearSkyShade()
    this.meshes[0]!.skeleton.dispose()
    for (const material of new Set(this.outfit.layers.map((layer) => layer.material))) material.dispose()
  }
}
