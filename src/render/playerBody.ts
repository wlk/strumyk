import * as THREE from 'three'
import type { Vec3 } from '../core/math'
import { BODY, BONES, fingerBone, FINGERS, HAND, PHALANGES, signOf, SIDES, type Bone, type FigurePose } from '../player/skeleton'
import { bodyParts, CLOTH, shadowParts, type Part } from './bodyShape'
import { GLSL_NOISE, patchMaterial } from './shaderKit'
import { castSkyShade, clearSkyShade } from './skyShade'

/** Places of the joints of the upright person that the shape was made for. */
const jointPlaces = (): ReadonlyMap<Bone, Vec3> => new Map<Bone, Vec3>([
  ['pelvis', { x: 0, y: BODY.hip.y, z: 0 }], ['chest', { x: 0, y: BODY.waist, z: 0 }],
  ...SIDES.flatMap((side): (readonly [Bone, Vec3])[] => {
    const sign = signOf(side)
    const [arm, leg] = [sign * BODY.shoulder.x, sign * BODY.hip.x]
    const fingers = Array.from({ length: FINGERS * PHALANGES }, (_, i): readonly [Bone, Vec3] => {
      const [n, joint] = [Math.floor(i / PHALANGES), i % PHALANGES]
      const { base, direction, lengths } = HAND[n]!
      const along = lengths.slice(0, joint).reduce((sum, l) => sum + l, 0)
      return [fingerBone(side, n, joint), { x: arm + sign * (base.x + direction.x * along), y: BODY.wrist + base.y + direction.y * along, z: base.z + direction.z * along }]
    })
    return [
      [`${side}:upperArm`, { x: arm, y: BODY.shoulder.y, z: 0 }], [`${side}:foreArm`, { x: arm, y: BODY.elbow, z: 0 }], [`${side}:hand`, { x: arm, y: BODY.wrist, z: 0 }],
      [`${side}:thigh`, { x: leg, y: BODY.hip.y, z: 0 }], [`${side}:shin`, { x: leg, y: BODY.knee, z: 0 }], [`${side}:foot`, { x: leg, y: BODY.ankle, z: 0 }],
      ...fingers,
    ]
  }),
])

const buildGeometry = (parts: readonly Part[]): THREE.BufferGeometry => {
  const count = parts.reduce((sum, { surface }) => sum + surface.position.length / 3, 0)
  const [position, normal, cloth] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count)]
  const [bones, shares] = [new Uint16Array(count * 4), new Float32Array(count * 4)]
  const index = new Uint32Array(parts.reduce((sum, { surface }) => sum + surface.index.length, 0))
  const numberOf = new Map(BONES.map((bone, i) => [bone, i]))
  let [corner, triangle] = [0, 0]
  for (const { surface, cloth: kind, follow } of parts) {
    const { position: p } = surface
    position.set(p, corner * 3)
    normal.set(surface.normal, corner * 3)
    index.set(surface.index.map((i) => i + corner), triangle)
    for (let i = 0; i < p.length / 3; i++) {
      const [bone, next, share] = follow(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)
      bones.set([numberOf.get(bone)!, numberOf.get(next)!], (corner + i) * 4)
      shares.set([1 - share, share], (corner + i) * 4)
    }
    cloth.fill(kind, corner, corner + p.length / 3)
    corner += p.length / 3
    triangle += surface.index.length
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('aCloth', new THREE.BufferAttribute(cloth, 1))
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4))
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(shares, 4))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return geometry
}

/** Waxed jacket, brown trousers, rubber boots and leather gloves. All patterns stick to the upright shape. */
const createMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'body', {
    unshaded: true,
    vertexHead: 'attribute float aCloth; varying vec3 vRest; varying float vCloth;',
    vertexLocal: 'vRest = position; vCloth = aCloth;',
    fragmentHead: /* glsl */ `
      varying vec3 vRest; varying float vCloth;
      uniform float uWet;
      ${GLSL_NOISE}
      float cloth(float fine){ return vnoise(vRest.xy * fine) * 0.5 + vnoise(vRest.zy * fine + 7.3) * 0.5; }`,
    surface: /* glsl */ `
      float worn = cloth(9.0) * 0.6 + cloth(31.0) * 0.4;
      float grain = cloth(230.0);
      float bump = 0.05;
      if (vCloth < ${CLOTH.jacket}.5) {
        sAlbedo = mix(vec3(0.078, 0.084, 0.046), vec3(0.135, 0.138, 0.082), worn);
        // A flap with a seam covers the zip.
        float seam = (smoothstep(0.0022, 0.0008, abs(vRest.x + 0.017)) + smoothstep(0.0022, 0.0008, abs(vRest.x - 0.019))) * step(vRest.z, 0.0);
        sAlbedo *= 1.0 - 0.6 * min(seam, 1.0);
        sRough = 0.78;
      } else if (vCloth < ${CLOTH.trousers}.5) {
        sAlbedo = mix(vec3(0.085, 0.066, 0.046), vec3(0.14, 0.112, 0.08), worn);
        // Knees and shins of somebody who digs beside a stream.
        float mud = smoothstep(0.55, 0.8, cloth(14.0) + 0.35 * smoothstep(0.62, 0.36, vRest.y));
        sAlbedo = mix(sAlbedo, vec3(0.07, 0.05, 0.034), mud * 0.7);
        sRough = 0.92; bump = 0.09;
      } else if (vCloth < ${CLOTH.boots}.5) {
        sAlbedo = mix(vec3(0.034, 0.052, 0.036), vec3(0.055, 0.076, 0.052), worn);
        sAlbedo = mix(sAlbedo, vec3(0.016), smoothstep(0.026, 0.022, vRest.y));
        float mud = smoothstep(0.5, 0.75, cloth(22.0) + 0.5 * smoothstep(0.13, 0.02, vRest.y));
        sAlbedo = mix(sAlbedo, vec3(0.075, 0.055, 0.038), mud * 0.85);
        sRough = mix(0.36, 0.9, mud); bump = 0.0;
      } else if (vCloth < ${CLOTH.gloves}.5) {
        sAlbedo = mix(vec3(0.2, 0.125, 0.062), vec3(0.33, 0.22, 0.118), worn);
        sAlbedo *= 0.86 + 0.28 * cloth(150.0);
        sRough = 0.72; bump = 0.07;
      } else {
        sAlbedo = vec3(0.03, 0.028, 0.026) * (0.8 + 0.5 * step(0.5, fract(vRest.y * 260.0)));
        sRough = 0.85;
      }
      sNormal = normalize(gNormal + (vec3(grain, cloth(210.0), cloth(260.0)) - 0.5) * bump * 2.0);
      float soaked = uWet * (vCloth > ${CLOTH.trousers}.5 && vCloth < ${CLOTH.boots}.5 ? 0.4 : 1.0);
      sAlbedo *= mix(1.0, 0.68, soaked);
      sRough *= mix(1.0, 0.72, soaked);`,
  })

/** The body of the player: one skinned mesh that is posed bone by bone, and the shadow of what they cannot see. */
export class PlayerBody {
  readonly group = new THREE.Group()
  private readonly bones = BONES.map(() => new THREE.Bone())
  private readonly meshes: readonly THREE.SkinnedMesh[]
  private readonly turn = new THREE.Quaternion()
  private readonly place = new THREE.Vector3()
  private readonly size = new THREE.Vector3(1, 1, 1)

  constructor() {
    const places = jointPlaces()
    const inverses = BONES.map((bone) => { const { x, y, z } = places.get(bone)!; return new THREE.Matrix4().makeTranslation(-x, -y, -z) })
    // The bones are placed in the world one by one: there is no chain of parents to follow.
    for (const bone of this.bones) bone.matrixAutoUpdate = bone.matrixWorldAutoUpdate = false
    const skeleton = new THREE.Skeleton(this.bones, inverses)
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    this.meshes = [[bodyParts(), createMaterial()], [shadowParts(), unseen]].map(([parts, material]) => {
      const mesh = new THREE.SkinnedMesh(buildGeometry(parts as readonly Part[]), material as THREE.Material)
      mesh.bind(skeleton, new THREE.Matrix4())
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      this.group.add(mesh)
      return mesh
    })
  }

  /** `shadow` of the sun: only while it is drawn often enough to follow the movement. The shade under an open sky is always there. */
  update(pose: FigurePose, shadow: boolean): void {
    BONES.forEach((name, i) => {
      const { position: p, rotation: q } = pose.get(name)!
      this.bones[i]!.matrixWorld.compose(this.place.set(p.x, p.y, p.z), this.turn.set(q.x, q.y, q.z, q.w), this.size)
    })
    for (const mesh of this.meshes) mesh.castShadow = shadow
    if (this.group.visible) castSkyShade(pose)
    else clearSkyShade()
  }

  placeOf(bone: Bone): THREE.Vector3 { return new THREE.Vector3().setFromMatrixPosition(this.bones[BONES.indexOf(bone)]!.matrixWorld) }

  dispose(): void {
    clearSkyShade()
    this.meshes[0]!.skeleton.dispose()
  }
}
