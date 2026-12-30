import * as THREE from 'three'
import { DROP } from '../sim/spatter'
import { changing, manyOf, square } from './geometry'
import { float } from './glsl'
import { SEE_THROUGH } from './seeThrough'
import { shared } from './shaderKit'

/** `spray` is the water of a splash: drops like those from the trees, but seen from close by, where they are no streaks. */
export type ParticleKind = 'drop' | 'snow' | 'powder' | 'soil' | 'ice' | 'spray'
const KIND: Record<ParticleKind, number> = { drop: 0, snow: 1, powder: 2, soil: 3, ice: 4, spray: 5 }
const KINDS = Object.keys(KIND) as readonly ParticleKind[]
/** Seconds of its way that a drop is drawn as, from far and from close by. */
const STREAK = { drop: 0.011, spray: 0.0045 } as const
/**
 * Water in the air of a splash glints and smears: it is drawn `wider` than it is and never thinner than `pixels`,
 * and takes `sun` of the light of the sun on top of the colour of the sky.
 */
const GLINT = { wider: 1.6, pixels: 2, sun: 0.9 } as const
const [WIDER, PIXELS, SUN] = [float(GLINT.wider), float(GLINT.pixels), float(GLINT.sun)]

export interface ParticleSpawn {
  readonly kind: ParticleKind
  readonly x: number; readonly y: number; readonly z: number
  readonly vx?: number; readonly vy?: number; readonly vz?: number
  readonly size: number
  /** Height at which it lands. */
  readonly floor: number
  readonly delay?: number
  readonly life?: number
}

export interface Landing { readonly kind: ParticleKind; readonly x: number; readonly y: number; readonly z: number; readonly size: number }

/** Drops fall as the simulation says, which knows where each one of a splash comes down. */
const GRAVITY: Record<number, number> = { 0: DROP.gravity, 1: -5.2, 2: -0.35, 3: -9.8, 4: -9.8, 5: DROP.gravity }
const DRAG: Record<number, number> = { 0: DROP.drag, 1: 0.9, 2: 1.6, 3: 0.1, 4: 0.1, 5: DROP.drag }

const VERTEX = /* glsl */ `attribute vec4 aPlace, aMotion; // position + size, velocity + kind
varying vec2 vUv; varying float vKind, vFade, vSeed;
uniform float uPixel;
#include <fog_pars_vertex>
void main(){
  vUv = uv; vKind = aMotion.w; vSeed = fract(aPlace.w * 917.3 + aMotion.x * 3.1);
  vec3 center = aPlace.xyz;
  float away = length(cameraPosition - center);
  vec3 eye = normalize(cameraPosition - center);
  float size = aPlace.w; vec3 at; vFade = 1.0;
  if (vKind < 0.5 || vKind > 4.5) {
    vec3 along = normalize(aMotion.xyz + vec3(0.0, -0.001, 0.0));
    vec3 side = normalize(cross(along, eye));
    bool splash = vKind > 4.5;
    float width = splash ? max(size * ${WIDER}, away * uPixel * ${PIXELS}) : max(size, away * uPixel * 1.2);
    vFade = clamp(size * (splash ? ${WIDER} : 1.0) / width, splash ? 0.4 : 0.25, 1.0);
    float stretch = width + length(aMotion.xyz) * (vKind < 0.5 ? ${STREAK.drop} : ${STREAK.spray});
    at = center + side * position.x * width * 2.0 + along * position.y * stretch * 2.0;
  } else {
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), eye)), u = cross(eye, r);
    float s = max(size, away * uPixel);
    at = center + (r * position.x + u * position.y) * s * 2.0;
  }
  vec4 mvPosition = vec4(mat3(viewMatrix) * (at - cameraPosition), 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`

const FRAGMENT = /* glsl */ `uniform float uSunPower, uTime;
varying vec2 vUv; varying float vKind, vFade, vSeed;
#include <common>
#include <fog_pars_fragment>
void main(){
  vec2 q = vUv * 2.0 - 1.0; float r = dot(q, q);
  vec4 c;
  if (vKind < 0.5 || vKind > 4.5) {
    c = vec4(mix(vec3(0.35), fogColor * 1.35 + 0.12, 0.35 + 0.65 * (1.0 - abs(q.x))), (1.0 - smoothstep(0.35, 1.0, r)) * 0.75 * vFade);
    if (vKind > 4.5) c = vec4(c.rgb * (1.0 + ${SUN} * uSunPower) + 0.1, min(1.0, c.a * 1.25));
  }
  else if (vKind > 3.5) {
    // Splinters: three straight cuts through a piece of clear ice, tumbling.
    float turn = vSeed * 40.0 + uTime * (vSeed - 0.5) * 22.0;
    vec2 s = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
    float cut = max(max(s.x * 0.9 + s.y * 0.35, -s.x * 0.5 + s.y * (0.6 + vSeed)), -s.y * 1.1 - s.x * 0.3);
    float shine = pow(0.5 + 0.5 * sin(turn * 2.0), 6.0);
    c = vec4(mix(vec3(0.5, 0.58, 0.64), vec3(0.95, 0.98, 1.0), 0.25 + 0.6 * shine + 0.25 * smoothstep(0.3, 0.5, cut)), (1.0 - smoothstep(0.5, 0.58, cut)) * 0.85);
  } else if (vKind > 2.5) {
    float lump = 1.0 - smoothstep(0.5, 0.75, r + 0.3 * sin(q.x * 5.0 + vSeed * 30.0) * sin(q.y * 4.0 + vSeed * 11.0));
    c = vec4(mix(vec3(0.085, 0.058, 0.036), vec3(0.2, 0.145, 0.09), vSeed) * (0.75 + 0.45 * q.y), lump);
  } else {
    float lump = 1.0 - smoothstep(0.25, 1.0, r + 0.35 * sin(q.x * 7.0 + vSeed * 30.0) * sin(q.y * 6.0 + vSeed * 11.0));
    c = vec4(vec3(0.84, 0.87, 0.92) * (0.82 + 0.3 * uSunPower + 0.12 * q.y), lump * (vKind < 1.5 ? 0.95 : 0.28));
  }
  if (c.a < 0.01) discard;
  gl_FragColor = c;
  #include <fog_fragment>
}`

/** Everything small that falls: drops and snow shaken from trees, earth and splashes. */
export class Particles {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private readonly place: THREE.InstancedBufferAttribute
  private readonly motion: THREE.InstancedBufferAttribute
  private readonly floor: Float32Array
  private readonly delay: Float32Array
  private readonly life: Float32Array
  private count = 0

  constructor(private readonly capacity: number) {
    this.place = changing(capacity, 4)
    this.motion = changing(capacity, 4)
    this.floor = new Float32Array(capacity)
    this.delay = new Float32Array(capacity)
    this.life = new Float32Array(capacity)
    this.mesh = new THREE.Mesh(manyOf(square(), { aPlace: this.place, aMotion: this.motion }), new THREE.ShaderMaterial({
      ...SEE_THROUGH, side: THREE.DoubleSide, fog: true, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: shared.uTime, uPixel: shared.uPixel, uSunPower: shared.uSunPower },
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 8
  }

  get active(): number { return this.count }

  countOf(kind: ParticleKind): number {
    const motion = this.motion.array as Float32Array
    let n = 0
    for (let i = 0; i < this.count; i++) if (motion[i * 4 + 3] === KIND[kind]) n++
    return n
  }

  spawn(p: ParticleSpawn): void {
    if (this.count >= this.capacity) return
    const i = this.count++
    this.place.setXYZW(i, p.x, p.y, p.z, p.size)
    this.motion.setXYZW(i, p.vx ?? 0, p.vy ?? 0, p.vz ?? 0, KIND[p.kind])
    this.floor[i] = p.floor
    this.delay[i] = p.delay ?? 0
    this.life[i] = p.life ?? 14
  }

  update(dt: number, windX: number, windZ: number): readonly Landing[] {
    const landings: Landing[] = []
    const v = this.motion.array as Float32Array
    const p = this.place.array as Float32Array
    for (let i = 0; i < this.count; ) {
      const at = i * 4
      if (this.delay[i]! > 0) { this.delay[i]! -= dt; i++; continue }
      const kind = v[at + 3]!
      const drag = Math.exp(-DRAG[kind]! * dt)
      const push = kind === 0 ? 0.15 : kind >= KIND.soil ? 0 : 1 // the wind takes nothing of a splash along: its drops come down where the simulation says
      v[at] = (v[at]! - windX * push) * drag + windX * push
      v[at + 1] = v[at + 1]! * drag + GRAVITY[kind]! * dt
      v[at + 2] = (v[at + 2]! - windZ * push) * drag + windZ * push
      p[at]! += v[at]! * dt
      p[at + 1]! += v[at + 1]! * dt
      p[at + 2]! += v[at + 2]! * dt
      this.life[i]! -= dt
      // The water of a splash may be bound for ground above the stream: it lands on its way down, not before.
      const landed = p[at + 1]! <= this.floor[i]! && (kind !== KIND.spray || v[at + 1]! <= 0)
      if (landed || this.life[i]! <= 0) {
        if (this.life[i]! > 0) {
          landings.push({ kind: KINDS[kind]!, x: p[at]!, y: this.floor[i]!, z: p[at + 2]!, size: p[at + 3]! })
        }
        this.remove(i)
      } else i++
    }
    this.place.needsUpdate = this.motion.needsUpdate = true
    this.mesh.geometry.instanceCount = this.count
    return landings
  }

  private remove(i: number): void {
    const last = --this.count
    if (i === last) return
    for (const attribute of [this.place, this.motion]) (attribute.array as Float32Array).copyWithin(i * 4, last * 4, last * 4 + 4)
    this.floor[i] = this.floor[last]!
    this.delay[i] = this.delay[last]!
    this.life[i] = this.life[last]!
  }
}
