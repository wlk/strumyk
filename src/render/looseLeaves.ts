import * as THREE from 'three'
import { fbm2 } from '../core/noise'
import { between, createRandom, type Random } from '../core/random'
import { Rolling } from '../core/rolling'
import { kindOf } from '../sim/leafKinds'
import { stayingShare } from '../world/litter'
import { halfWidth, meadowWeight, ravineWeight, WORLD, zAt } from '../world/stream'
import { terrainHeight } from '../world/terrain'
import { judgedByBox } from './geometry'
import { float } from './glsl'
import { GLSL_FLOOR, GLSL_LEAF } from './leafShader'
import { layOnGround } from './onGround'
import { GLSL_DUG, GLSL_NOISE, patchMaterial } from './shaderKit'
import { GLSL_SPILLED } from './wetMap'

const CHUNK = 8
/** Leaves lie this far to both sides of the stream, and are drawn this far along it, metres. */
const REACH = 7.5
const VIEW = 30
/** With this much snow no loose leaf can be seen. */
export const SNOWED_UNDER = 0.92
const AT_ONCE = 60
/** Where still leaves take the place of those that boots can move, in parts of their reach. */
const COMES = [0.6, 1] as const
/** They get smaller toward the end of what is drawn of them, metres: a whole piece would come at once. */
const GOES = [VIEW - 12, VIEW] as const
const span = ([from, to]: readonly [number, number]): string => `${float(from)}, ${float(to)}`

/** A leaf as a bent sheet lying in the xz plane, stem at -z. */
export const leafGeometry = (across: number, along: number): THREE.BufferGeometry => {
  const geometry = new THREE.PlaneGeometry(0.62, 1, across, along)
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

/**
 * The part of the shader that puts a leaf in its place, and `place`, which says where that is on the ground. It may set `light`, the share of the
 * light that reaches the leaf.
 */
export interface LeafPlacing { readonly key: string; readonly vertexHead: string; readonly place: string; readonly vertexLocal: string }

/** Leaves that lie still. Within `uReach` of the player those that boots can move are there instead, except in the stream. */
const STILL: LeafPlacing = {
  key: 'ground-leaf',
  vertexHead: `attribute float aStays;\n${GLSL_DUG}`,
  place: 'instanceMatrix[3].xz',
  vertexLocal: /* glsl */ `
      float away = distance(cameraPosition.xz, place);
      transformed *= step(abs(dugAt(place)), 0.006) * max(aStays, smoothstep(${span(COMES)}, away / uReach)) * (1.0 - smoothstep(${span(GOES)}, away));`,
}

export const createLeafMaterial = (texture: THREE.Texture, reach: number, { key, vertexHead, place, vertexLocal }: LeafPlacing): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 })
  material.alphaToCoverage = true
  patchMaterial(material, key, {
    uniforms: { uLeaves: { value: texture }, uReach: { value: reach } },
    vertexHead: `attribute vec4 aLeaf; varying vec2 vLeafUv; varying vec3 vLeaf; uniform float uSnow, uReach;\n${GLSL_NOISE}\n${GLSL_FLOOR}\n${GLSL_LEAF}\n${vertexHead}`,
    vertexLocal: /* glsl */ `
      vec2 place = ${place};
      float curl = aLeaf.y, light = 1.0;
      transformed.y += leafBend(position.xz, curl, aLeaf.w);
      transformed *= 1.0 - smoothstep(aLeaf.w * 0.75, aLeaf.w * 0.75 + 0.2, uSnow);
      ${vertexLocal}`,
    vertexWorld: /* glsl */ `
      vLeafUv = leafUv(aLeaf.x, uv);
      vLeaf = vec3(aLeaf.z, aLeaf.w, light * patchy(place));`,
    fragmentHead: `uniform sampler2D uLeaves; uniform float uWet, uSnow; uniform vec3 uLitterTint; varying vec2 vLeafUv; varying vec3 vLeaf;\n${GLSL_NOISE}\n${GLSL_SPILLED}`,
    surface: /* glsl */ `
      vec4 tex = texture2D(uLeaves, vLeafUv);
      sAlpha = clamp((tex.a - 0.5) / max(fwidth(tex.a), 0.02) + 0.5, 0.0, 1.0);
      if (sAlpha < 0.1) discard;
      vec3 tone = mix(vec3(0.72, 0.66, 0.64), vec3(1.06, 0.97, 0.86), vLeaf.x) * vLeaf.z;
      vec3 color = tex.rgb * tone * uLitterTint * (0.62 + 0.5 * vLeaf.y);
      // The atlas shows them fresh. Here most have lain for a while, like those in the pictures below them.
      color = mix(vec3(dot(color, vec3(0.3, 0.59, 0.11))), color, mix(0.72, 0.95, vLeaf.x));
      // A leaf in a splash of water is as wet as the ground around it.
      float spill = spilledAt(vWorldPos.xz), spilled = 0.0;
      if (spill > 0.0) spilled = soakedBy(spill, vWorldPos.xz);
      float wet = max(uWet, spilled);
      color *= mix(1.0, 0.72, wet) * (1.0 - 0.3 * spilled);
      sAlbedo = mix(color, vec3(0.82, 0.86, 0.91), uSnow * 0.55 * smoothstep(0.3, 0.8, vnoise(vWorldPos.xz * 40.0) * gNormal.y + 0.2));
      sRough = mix(0.82, mix(0.3, 0.16, spilled), wet);
      sOcclusion = 0.72 + 0.28 * vLeaf.y;`,
  })
  return material
}

/** Whether a leaf stays where it fell: few do in the stream, in the meadow, and where people walk. */
const settles = (x: number, z: number, inBed: boolean, random: Random): boolean => {
  if ((inBed && random() > 0.07) || random() < meadowWeight(x) * 0.9 || (fbm2(x * 0.9, z * 0.9, 2) < -0.28 && random() < 0.7)) return false
  const share = stayingShare(x, z)
  // Elsewhere no random number is used up, so that all other leaves lie where they always did.
  return share === 1 || random() < share
}

/** Loose leaves on top of the litter texture: they give the forest floor its depth where the player cannot reach it. */
export class LooseLeaves {
  readonly group = new THREE.Group()
  readonly rows: readonly [Rolling<THREE.InstancedMesh>]
  private readonly material: THREE.MeshStandardMaterial
  private readonly shape = leafGeometry(2, 3)

  /** Closer than `reach` to the player lie leaves that boots can move. */
  constructor(texture: THREE.Texture, private readonly density: number, reach: number) {
    this.material = createLeafMaterial(texture, reach, STILL)
    const from = WORLD.playMinX - 12
    this.rows = [new Rolling<THREE.InstancedMesh>({
      from, size: CHUNK, count: Math.ceil((WORLD.playMaxX + 12 - from) / CHUNK), reach: VIEW, keep: VIEW + 16,
      make: (n) => this.make(from + n * CHUNK, createRandom(31 + n * 7919)),
      drop: (mesh) => { this.group.remove(mesh); mesh.geometry.dispose(); mesh.dispose() },
    })]
  }

  private *make(from: number, random: Random): Generator<void, THREE.InstancedMesh> {
    const tries = Math.floor(CHUNK * REACH * 2 * this.density)
    const geometry = this.shape.clone()
    const look = new Float32Array(tries * 4)
    const stays = new Float32Array(tries)
    const mesh = new THREE.InstancedMesh(geometry, this.material, tries)
    const [matrix, place, scale] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3()]
    let n = 0
    for (let i = 0; i < tries; i++) {
      if (i % AT_ONCE === 0) yield
      const x = from + random() * CHUNK
      const d = between(random, -1, 1) * REACH
      const z = zAt(x, d)
      const inBed = Math.abs(d) < halfWidth(x) + 0.05
      if (!settles(x, z, inBed, random)) continue
      const lift = inBed ? 0.004 : between(random, 0.004, 0.022)
      place.set(x, terrainHeight(x, z) + lift, z)
      mesh.setMatrixAt(n, matrix.compose(place, layOnGround(x, z, random, inBed ? 0.05 : 0.38), scale.setScalar(between(random, 0.065, 0.115))))
      stays[n] = inBed ? 1 : 0
      look.set([kindOf(random()), between(random, -0.35, 0.75), Math.min(1, random() * (1.2 - ravineWeight(x) * 0.5)), random()], n * 4)
      n++
    }
    mesh.count = n
    geometry.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(look, 4))
    geometry.setAttribute('aStays', new THREE.InstancedBufferAttribute(stays, 1))
    mesh.receiveShadow = true
    this.group.add(judgedByBox(mesh))
    return mesh
  }

  dispose(): void { this.shape.dispose(); this.material.dispose() }

  update(snowCover: number): void { this.group.visible = snowCover < SNOWED_UNDER }
}
