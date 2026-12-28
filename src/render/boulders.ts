import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ITEM_SHAPES, type ItemShape } from '../world/itemShapes'
import type { BoulderPlacement } from '../world/layout'
import { GLSL_BOOT_MARKS } from './bootMarkMap'
import { GLSL_MUD, GLSL_NOISE, patchMaterial } from './shaderKit'
import { GLSL_COVER, GLSL_SKIN, glslLayers } from './surfaceShader'
import { isInSight, type Sight } from './sight'
import { GLSL_SPILLED } from './wetMap'

type RockShape = Extract<ItemShape, { kind: 'rock' }>

/**
 * How finely boulders are drawn up to a distance of `until` times their scale; the radius is about 0.13 m times
 * the scale. On a 4K screen the edges then move by a pixel or so when the level changes.
 */
const LEVELS = [{ detail: 22, until: 6 }, { detail: 10, until: 16 }, { detail: 4, until: 250 }] as const
/** Boulders out of sight are still drawn this close: they cast shadows. */
const ALWAYS = 20
const REASSIGN_DISTANCE = 0.8
const REASSIGN_ANGLE = 0.1

export const rockGeometry = (shape: RockShape, detail: number): THREE.BufferGeometry => {
  const raw = new THREE.IcosahedronGeometry(1, detail)
  raw.deleteAttribute('normal')
  raw.deleteAttribute('uv')
  // Shared corners: smooth light over the whole stone, and far fewer of them.
  const geometry = mergeVertices(raw, 1e-5)
  const position = geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const d = { x: position.getX(i), y: position.getY(i), z: position.getZ(i) }
    const r = shape.surface(d)
    position.setXYZ(i, d.x * r, d.y * r, d.z * r)
  }
  geometry.computeVertexNormals()
  return geometry
}

/** Metres of stone that one picture covers. */
const STONE_TILE = 0.5
/** Stones of the ravine: grey-green slate, dark speckled ones, and buff sandstone. Tints for the picture, from the photos of locations 1 and 9. */
const STONE_TINTS = { slate: [0.92, 0.94, 0.88], dark: [0.56, 0.52, 0.47], buff: [1.32, 1.02, 0.7] } as const
const tint = (name: keyof typeof STONE_TINTS): string => `vec3(${STONE_TINTS[name].map((v) => v.toFixed(2)).join()})`

export const createRockMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'rock', {
    // aShake = direction of the snowy side in the world (zero for fixed boulders), snow load
    vertexHead: 'attribute vec4 aLook, aShake; varying vec3 vLocal, vLocalN, vSky; varying vec4 vLook; varying float vLoad; flat varying mat3 vTurn;',
    vertexLocal: /* glsl */ `
      float size = length(instanceMatrix[1].xyz);
      vLocal = position * size; vLocalN = normal; vLook = aLook; vLoad = aShake.w; vTurn = mat3(modelMatrix) * mat3(instanceMatrix) / size;
      vSky = dot(aShake.xyz, aShake.xyz) > 0.01 ? aShake.xyz : vec3(0.0, 1.0, 0.0);`,
    fragmentHead: /* glsl */ `
      varying vec3 vLocal, vLocalN, vSky; varying vec4 vLook; varying float vLoad; flat varying mat3 vTurn;
      uniform float uWet, uSnow;
      ${glslLayers({ ROCK: 'rock', MOSS: 'moss' })}
      ${GLSL_SKIN}
      ${GLSL_COVER}
      ${GLSL_NOISE}
      ${GLSL_SPILLED}
      ${GLSL_MUD}${GLSL_BOOT_MARKS}`,
    surface: /* glsl */ `
      vec3 upright = normalize(vLocalN);
      // Whole pictures are left out: far from zero the numbers are too coarse to choose the right level of detail.
      vec3 q = vLocal / ${STONE_TILE.toFixed(2)} + fract(vLook.z * vec3(1.0, 1.7, 2.9));
      Cover stone = coverAt(q, upright, ROCK);
      float pick = fract(vLook.z * 3.7);
      vec3 color = stone.color * (pick < 0.5 ? ${tint('slate')} : pick < 0.82 ? ${tint('dark')} : ${tint('buff')}) * (0.8 + 0.4 * fract(vLook.z * 11.3));
      float wet = max(uWet, vLook.y);
      // Splashes show on fixed boulders, where they face the sky. A rock in the hand is not the ground below it.
      float spill = vLoad < 0.0 ? spilledAt(vWorldPos.xz) : 0.0;
      if (spill > 0.0) wet = max(wet, soakedBy(spill, vWorldPos.xz) * smoothstep(0.1, 0.6, gNormal.y));
      color *= mix(1.0, 0.58, wet);
      float moss = smoothstep(0.55, 0.75, upright.y * 0.5 + 0.35 * vnoise(vLocal.xz * 7.0 + vLook.z * 9.0) + vLook.w * 0.35 + (stone.height - 0.5) * 0.2);
      color = mix(color, texture(uAlbedo, vec3(q.xz * 0.9, MOSS)).rgb * vec3(0.8, 0.8, 0.74), moss * 0.85);
      sNormal = normalize(gNormal + vTurn * stone.lean * (1.0 - 0.6 * moss));
      sRough = mix(0.92, 0.32 + 0.3 * (1.0 - stone.height), wet * (1.0 - moss));
      float load = vLoad < 0.0 ? uSnow : vLoad; // fixed boulders follow the ground cover
      // On things that move the pattern sticks to the thing.
      vec2 grain = vLoad < 0.0 ? vWorldPos.xz * 20.0 : vLocal.xz * 20.0 + vLook.z;
      float snow = smoothstep(0.35, 0.65, dot(gNormal, normalize(vSky)) + (vnoise(grain) - 0.5) * 0.4) * smoothstep(0.1, 0.5, load);
      float cavity = 0.62 + 0.5 * stone.height;
      sAlbedo = mix(color * mix(cavity, 1.0, moss), vec3(0.83, 0.86, 0.91), snow);
      sRough = mix(sRough, 0.85, snow);
      // Only fixed boulders keep the prints of muddy boots: a rock that is carried away takes none along.
      if (vLoad < 0.0 && gNormal.y > 0.25) {
        float mud = mudOnTop(vWorldPos, length(vFromEye)) * smoothstep(0.25, 0.5, gNormal.y);
        sAlbedo = mix(sAlbedo, MUD_COLOR * (0.9 + 0.4 * stone.height), mud * 0.92);
        sRough = mix(sRough, 0.75, mud);
      }
      sOcclusion = 0.6 + 0.4 * smoothstep(-0.8, 0.4, gNormal.y);`,
  })

interface Level { readonly mesh: THREE.InstancedMesh; readonly look: THREE.InstancedBufferAttribute; readonly until: number }
interface Variant { readonly levels: readonly Level[]; readonly stones: readonly { readonly place: BoulderPlacement; readonly matrix: THREE.Matrix4; readonly look: number }[] }

/** Fixed blocks. They share shapes and material with the rocks one can carry. */
export class Boulders {
  readonly group = new THREE.Group()
  private readonly variants: readonly Variant[]
  private readonly last = { x: Infinity, z: 0, yaw: 0 }

  constructor(boulders: readonly BoulderPlacement[]) {
    const material = createRockMaterial()
    this.variants = ITEM_SHAPES.rock.flatMap((shape, variant): Variant[] => {
      const own = boulders.filter((b) => b.variant === variant)
      if (shape.kind !== 'rock' || own.length === 0) return []
      return [{ levels: LEVELS.map(({ detail, until }) => this.createLevel(rockGeometry(shape, detail), material, own.length, until)), stones: own.map((place, i) => ({
        place, look: i * 0.71 + place.scale,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(place.x, place.y, place.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), place.yaw), new THREE.Vector3().setScalar(place.scale),
        ),
      })) }]
    })
  }

  private createLevel(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, until: number): Level {
    const mesh = new THREE.InstancedMesh(geometry, material, count)
    const look = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)
    geometry.setAttribute('aLook', look)
    // A negative load: snow settles on them like on the ground, see the shader.
    geometry.setAttribute('aShake', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 3 ? -1 : 0)), 4))
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    this.group.add(mesh)
    return { mesh, look, until }
  }

  /** Choose which stones are drawn, and how finely. */
  assign(sight: Sight): void {
    const { last } = this
    if (Math.hypot(sight.x - last.x, sight.z - last.z) < REASSIGN_DISTANCE && Math.abs(sight.yaw - last.yaw) < REASSIGN_ANGLE) return
    Object.assign(last, { x: sight.x, z: sight.z, yaw: sight.yaw })
    for (const { levels, stones } of this.variants) {
      for (const { mesh } of levels) mesh.count = 0
      for (const { place, matrix, look } of stones) {
        const distance = Math.hypot(place.x - sight.x, place.z - sight.z)
        const level = levels.find(({ until }) => distance < until * place.scale)
        if (!level || !isInSight(sight, place.x, place.z, ALWAYS)) continue
        const at = level.mesh.count++
        level.mesh.setMatrixAt(at, matrix)
        level.look.setXYZW(at, 0, 0.15, look, 0.85)
      }
      for (const { mesh, look } of levels) {
        mesh.visible = mesh.count > 0
        mesh.instanceMatrix.needsUpdate = look.needsUpdate = true
      }
    }
  }
}
