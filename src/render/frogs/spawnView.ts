import * as THREE from 'three'
import { ease } from '../../core/math'
import type { Clump } from '../../sim/frogs/spawn'
import { GLSL_NOISE, patchMaterial } from '../shaderKit'

/** So many clumps are drawn at most, those within this distance, and they fade over the last metres. */
const SHOWN = { most: 64, within: 17, fades: 4 } as const
/** Seconds between two looks at which ones that are, and how high the water stands there. */
const LOOK_EVERY = 0.4
/** The top of a clump floats just below the surface, metres. It is so many times as wide as it is high. */
const BELOW = 0.002
const FLAT = 0.5
/** Points of the dome from the middle to its edge, and around. */
const DOME = { rings: 7, around: 22 } as const
/** One egg with its jelly is this wide, metres, with a dark dot of so much of its half width. */
const EGG = { wide: 0.0082, dot: 0.3 } as const
/** How fast spawn comes and goes with the season, per second. */
const GROWS = 0.5
/** For the first pictures one clump is drawn out of sight: compiling the shader later would stop the picture. */
const REHEARSAL = { frames: 3, below: 40 } as const
/** After the water, whose colour would otherwise hide it, and before the leaves that swim on it. */
const AFTER_WATER = 5.5

export type LevelAt = (x: number, z: number) => number | null

/** A flat dome with its top at 0. */
const dome = (): THREE.BufferGeometry => {
  const cap = new THREE.SphereGeometry(1, DOME.around, DOME.rings, 0, 2 * Math.PI, 0, Math.PI / 2)
  return cap.scale(1, FLAT, 1).translate(0, -FLAT, 0)
}

const HEAD = /* glsl */ `
uniform float uGrown;
varying vec3 vEgg; varying float vSeed;
${GLSL_NOISE}
/** The way to the middle of the nearest egg, and how far away it is, in eggs. */
vec3 egg(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec3 best = vec3(0.0, 0.0, 9.0);
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) {
    vec2 to = vec2(a, b) + 0.5 + (hash22(i + vec2(a, b)) - 0.5) * 0.62 - f;
    float d = length(to);
    if (d < best.z) best = vec3(to, d);
  }
  return best;
}
`

/** Eggs in two layers, the lower one darker: it is seen through the jelly of the upper one. */
const SURFACE = /* glsl */ `
  vec3 away = normalize(vFromEye);
  float facing = max(0.0, -away.y);
  // Light bends at the surface: from the side one still looks down into it.
  vec2 slant = away.xz / sqrt(1.78 - dot(away.xz, away.xz));
  vec2 p = vEgg.xz / ${EGG.wide.toFixed(5)} + vSeed * vec2(37.0, 91.0);
  float soft = length(fwidth(p));
  vec3 upper = egg(p + slant * 0.4), lower = egg(p * 0.94 + 11.0 + slant * 1.5);
  // Too far away for single dots: their average.
  float far = smoothstep(0.35, 1.1, soft), few = 3.14 * ${(EGG.dot / 2).toFixed(4)} * ${(EGG.dot / 2).toFixed(4)};
  float top = mix(1.0 - smoothstep(${(EGG.dot / 2).toFixed(4)} - soft * 0.5, ${(EGG.dot / 2).toFixed(4)} + soft, upper.z), few, far);
  float deep = mix(1.0 - smoothstep(${(EGG.dot / 2).toFixed(4)} - soft * 0.5, ${(EGG.dot / 2 + 0.06).toFixed(4)} + soft, lower.z), few, far);
  float rim = smoothstep(0.34, 0.6, upper.z) * (1.0 - far);
  // Eggs stick out at the edge of a clump, more on one side than on the other.
  float uneven = vnoise(vEgg.xz * 38.0 + vSeed * 50.0) * 0.34 + upper.z * 0.2;
  float edge = smoothstep(1.0, 0.86, length(vEgg.xz) / vEgg.y + uneven);
  vec3 jelly = vec3(0.17, 0.175, 0.145) * (1.0 + 0.45 * rim);
  float dots = max(top, deep * 0.6);
  sAlbedo = mix(jelly, vec3(0.012, 0.01, 0.008), dots);
  sNormal = normalize(gNormal - vec3(upper.x, 0.0, upper.y) * 0.7 * (1.0 - far));
  sRough = 0.16;
  float mirrors = 0.06 + 0.94 * pow(1.0 - facing, 3.2);
  sAlpha = mix(0.3 + 0.1 * rim, 0.92, dots) * edge * (1.0 - mirrors) * uGrown * smoothstep(${SHOWN.within.toFixed(1)}, ${(SHOWN.within - SHOWN.fades).toFixed(1)}, length(vFromEye));
`

/** Clumps of spawn: clear jelly with dark dots, just below the surface. */
export class SpawnView {
  readonly mesh: THREE.InstancedMesh
  private readonly grown = { value: 0 }
  private readonly seeds = new THREE.InstancedBufferAttribute(new Float32Array(SHOWN.most * 2), 2)
  private readonly place = new THREE.Matrix4()
  /** Those of the last spring are kept until they have vanished. */
  private clumps: readonly Clump[] = []
  private untilLook = 0
  private pictures = 0

  constructor(private readonly levelAt: LevelAt) {
    const material = patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0, transparent: true, depthWrite: false }), 'spawn', {
      uniforms: { uGrown: this.grown },
      vertexHead: 'attribute vec2 aClump; varying vec3 vEgg; varying float vSeed;',
      // Its radius goes along: the pattern is as large on every clump.
      vertexLocal: 'vEgg = vec3(position.x * aClump.x, aClump.x, position.z * aClump.x); vSeed = aClump.y;',
      fragmentHead: HEAD, surface: SURFACE,
    })
    this.mesh = new THREE.InstancedMesh(dome().setAttribute('aClump', this.seeds), material, SHOWN.most)
    this.mesh.renderOrder = AFTER_WATER
    this.mesh.frustumCulled = false
    this.mesh.count = 0
  }

  update(clumps: readonly Clump[], dt: number, eye: THREE.Vector3): void {
    if (this.pictures < REHEARSAL.frames) return this.rehearse(eye)
    const isNew = clumps.length > 0 && clumps !== this.clumps
    if (isNew) this.clumps = clumps
    this.grown.value += ((clumps.length > 0 ? 1 : 0) - this.grown.value) * ease(GROWS, dt)
    this.untilLook -= dt
    if (!isNew && this.untilLook > 0) return
    this.untilLook = LOOK_EVERY
    if (this.grown.value < 0.01) this.clumps = []
    this.lay(eye)
  }

  private rehearse(eye: THREE.Vector3): void {
    this.mesh.count = ++this.pictures < REHEARSAL.frames ? 1 : 0
    this.mesh.setMatrixAt(0, this.place.makeTranslation(eye.x, eye.y - REHEARSAL.below, eye.z))
    this.mesh.instanceMatrix.needsUpdate = true
  }

  /** Those around the eyes, at the height of the water. */
  private lay(eye: THREE.Vector3): void {
    let n = 0
    for (const { x, z, radius, seed } of this.clumps) {
      if (n === SHOWN.most || Math.hypot(x - eye.x, z - eye.z) > SHOWN.within) continue
      const level = this.levelAt(x, z)
      if (level === null) continue
      this.mesh.setMatrixAt(n, this.place.makeScale(radius, radius, radius).setPosition(x, level - BELOW, z))
      this.seeds.setXY(n++, radius, seed)
    }
    this.mesh.count = n
    if (n === 0) return
    this.mesh.instanceMatrix.needsUpdate = true
    this.seeds.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
