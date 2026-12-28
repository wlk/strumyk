import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { vec3 } from '../core/math'
import type { Simulation } from '../game/simulation'
import { FILTER, type Owner } from '../physics/physicsWorld'
import type { Sole } from '../player/soles'
import type { Below } from '../sim/leafFall/fallingLeaves'
import { LeafFall, type LeafFallPlan } from '../sim/leafFall/leafFall'
import type { Booted } from '../sim/litter/othersInLeaves'
import { shelterHeight } from '../world/ruins'
import { GLSL_LEAF } from './leafShader'
import { leafGeometry } from './looseLeaves'
import { patchMaterial } from './shaderKit'

const DOWN = vec3(0, -1, 0)
/** Ice carries leaves where it covers at least this much of the water. */
const CARRIES = 0.5
/** Leaves come to rest on these; trunks of living trees are too steep. */
const HOLDS: Readonly<Record<Owner['type'], boolean>> = { stone: true, wood: true, planks: true, mud: true, ground: false, tree: false, item: false }
/** However far away, a leaf is drawn at least this wide, pixels: thinner ones would flicker. */
const LEAST_WIDTH = 1.5
/** Width of a leaf as part of its length, as in `leafGeometry`. */
const WIDTH = 0.62
/** A leaf that has come down stops shining against the sun this much sooner than it turns brown. */
const DULLS = 8

const createMaterial = (texture: THREE.Texture): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 })
  material.alphaToCoverage = true
  return patchMaterial(material, 'falling-leaf', {
    uniforms: { uLeaves: { value: texture } },
    // aSpot: place and freshness, aTurn: rotation, aLook: kind, curl, tone, size
    vertexHead: `attribute vec4 aSpot, aTurn, aLook; varying vec2 vLeafUv; varying vec2 vLeaf; uniform float uPixel;\n${GLSL_LEAF}`,
    vertexLocal: /* glsl */ `
      transformed.y += leafBend(position.xz, aLook.y, aLook.z);
      float size = max(aLook.w, distance(cameraPosition, aSpot.xyz) * uPixel * ${((2 * LEAST_WIDTH) / WIDTH).toFixed(3)});
      transformed = aSpot.xyz + turnedBy(aTurn, transformed * size);
      transformedNormal = normalMatrix * turnedBy(aTurn, leafNormal(position.xz, aLook.y, aLook.z));`,
    vertexWorld: 'vLeafUv = leafUv(aLook.x, uv); vLeaf = vec2(aLook.z, aSpot.w);',
    fragmentHead: /* glsl */ `
      uniform sampler2D uLeaves; uniform vec3 uLeafA, uLeafB, uLitterTint, uSun; uniform float uWet, uSunPower;
      varying vec2 vLeafUv, vLeaf;`,
    surface: /* glsl */ `
      vec4 tex = texture2D(uLeaves, vLeafUv);
      sAlpha = clamp((tex.a - 0.5) / max(fwidth(tex.a), 0.02) + 0.5, 0.0, 1.0);
      if (sAlpha < 0.1) discard;
      // First it has the colour of the crowns, later that of the leaves on the ground.
      vec3 fresh = mix(uLeafA, uLeafB, vLeaf.x) * (0.5 + 1.6 * dot(tex.rgb, vec3(0.4, 0.5, 0.1)));
      vec3 old = tex.rgb * uLitterTint * (0.62 + 0.5 * vLeaf.x);
      vec3 color = mix(old, fresh, vLeaf.y);
      sAlbedo = color * mix(1.0, 0.76, uWet);
      sRough = mix(0.8, 0.36, uWet);
      vec3 toEye = normalize(cameraPosition - vWorldPos);
      float back = pow(max(dot(-toEye, normalize(uSun)), 0.0), 3.0);
      sGlow = color * color * 0.9 * uSunPower * (0.12 + back) * pow(vLeaf.y, ${DULLS.toFixed(1)});`,
  })
}

/** What the forest is for a leaf that comes down. */
const forestBelow = (sim: Simulation, loftSeen: (x: number, z: number) => number): Below => {
  const water = sim.water.sim
  const isFrozen = (x: number, z: number): boolean => sim.environment.ice > 0 && sim.ice.coverAt(x, z) > CARRIES
  return {
    bedAt(x, z) {
      const ground = Math.max(sim.ground.nearHeight(x, z), shelterHeight(x, z)) + loftSeen(x, z)
      const surface = water.surfaceAt(x, z)
      return surface !== null && surface > ground && isFrozen(x, z) ? surface : ground
    },
    solidBelow(x, y, z, reach) {
      const hit = sim.physics.castRay(vec3(x, y, z), DOWN, reach, FILTER.solid)
      // A leaf that is blown against the side of a stone is inside of it already.
      return hit && hit.distance > 0 && HOLDS[hit.owner.type] ? hit.point.y : null
    },
    surfaceAt(x, z) {
      const surface = water.surfaceAt(x, z)
      return surface !== null && isFrozen(x, z) ? null : surface
    },
    velocityAt: (x, z) => water.velocityAt(x, z),
  }
}

/** Leaves that fall from the trees, in one draw call. Reads the simulation, and never changes it. */
export class LeafFallView {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>
  readonly fall: LeafFall
  private readonly buffers: readonly THREE.InstancedBufferAttribute[]

  /** `loftSeen` is how high the leaves on the ground look at a place, `onWater` hears where one touches the water. */
  constructor(texture: THREE.Texture, sim: Simulation, plan: LeafFallPlan, loftSeen: (x: number, z: number) => number, onWater: (x: number, z: number) => void) {
    this.fall = new LeafFall(sim.trees, forestBelow(sim, loftSeen), plan, onWater)
    const shape = leafGeometry(2, 2)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(shape.index)
    for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, shape.getAttribute(name))
    const { spots, turns, looks } = this.fall.leaves
    this.buffers = Object.entries({ aSpot: spots, aTurn: turns, aLook: looks }).map(([name, values]) => {
      const buffer = new THREE.InstancedBufferAttribute(values, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
      geometry.setAttribute(name, buffer)
      return buffer
    })
    geometry.instanceCount = 0
    this.mesh = new THREE.Mesh(geometry, createMaterial(texture))
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.receiveShadow = true
  }

  /** `soles` are the own boots, `walkers` the other players of the room. */
  update(dt: number, eye: THREE.Vector3, soles: readonly Sole[], walkers: ReadonlyMap<number, Booted>, env: EnvironmentState): void {
    const { fall, mesh, buffers } = this
    fall.update(dt, eye, env, soles, walkers)
    const { count } = fall.leaves
    mesh.visible = count > 0
    mesh.geometry.instanceCount = count
    if (count === 0) return
    for (const buffer of buffers) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0, count * 4)
      buffer.needsUpdate = true
    }
  }
}
