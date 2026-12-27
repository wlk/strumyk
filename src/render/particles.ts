import * as THREE from 'three'
import { DROP } from '../sim/spatter'
import { SHELTERED } from '../world/daylight'
import { GLSL_DAYLIGHT } from './daylightShader'
import { shared } from './shaderKit'

/** `spray` is the water of a splash: drops like those from the trees, but seen from close by, where they are no streaks. */
export type ParticleKind = 'drop' | 'snow' | 'powder' | 'leaf' | 'soil' | 'ice' | 'spray'
const KIND: Record<ParticleKind, number> = { drop: 0, snow: 1, powder: 2, leaf: 3, soil: 4, ice: 5, spray: 6 }
/** Seconds of its way that a drop is drawn as, from far and from close by. */
const STREAK = { drop: 0.011, spray: 0.0045 } as const
/**
 * Water in the air of a splash glints and smears: it is drawn `wider` than it is and never thinner than `pixels`,
 * and takes `sun` of the light of the sun on top of the colour of the sky.
 */
const GLINT = { wider: 1.6, pixels: 2, sun: 0.9 } as const
const [WIDER, PIXELS, SUN] = [GLINT.wider.toFixed(2), GLINT.pixels.toFixed(2), GLINT.sun.toFixed(2)]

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
const GRAVITY: Record<number, number> = { 0: DROP.gravity, 1: -5.2, 2: -0.35, 3: -1.1, 4: -9.8, 5: -9.8, 6: DROP.gravity }
const DRAG: Record<number, number> = { 0: DROP.drag, 1: 0.9, 2: 1.6, 3: 1.5, 4: 0.1, 5: 0.1, 6: DROP.drag }

/** Everything small that falls: drops and snow shaken from trees, splashes and leaves. */
export class Particles {
  readonly mesh: THREE.Mesh
  private readonly place: THREE.InstancedBufferAttribute
  private readonly motion: THREE.InstancedBufferAttribute
  private readonly px: Float32Array
  private readonly floor: Float32Array
  private readonly delay: Float32Array
  private readonly life: Float32Array
  private count = 0

  constructor(private readonly capacity: number, leaves: THREE.Texture) {
    const quad = new THREE.PlaneGeometry(1, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', quad.getAttribute('position'))
    geometry.setAttribute('uv', quad.getAttribute('uv'))
    geometry.setIndex(quad.getIndex())
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    this.motion = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    geometry.setAttribute('aPlace', this.place)
    geometry.setAttribute('aMotion', this.motion)
    this.px = this.place.array as Float32Array
    this.floor = new Float32Array(capacity)
    this.delay = new Float32Array(capacity)
    this.life = new Float32Array(capacity)
    geometry.instanceCount = 0
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uLeaves: { value: leaves }, uTime: shared.uTime,
        uLeafA: shared.uLeafA, uLeafB: shared.uLeafB, uPixel: shared.uPixel, uSunPower: shared.uSunPower,
      },
      vertexShader: /* glsl */ `
        attribute vec4 aPlace, aMotion; // position + size, velocity + kind
        varying vec2 vUv; varying float vKind, vFade, vSeed, vLit;
        uniform float uTime, uPixel;
        #include <fog_pars_vertex>
        void main(){
          vUv = uv; vKind = aMotion.w; vSeed = fract(aPlace.w * 917.3 + aMotion.x * 3.1);
          vec3 center = aPlace.xyz;
          float away = length(cameraPosition - center);
          vec3 eye = normalize(cameraPosition - center);
          float size = aPlace.w; vec3 at; vFade = 1.0; vLit = 1.0;
          if (vKind < 0.5 || vKind > 5.5) {
            vec3 along = normalize(aMotion.xyz + vec3(0.0, -0.001, 0.0));
            vec3 side = normalize(cross(along, eye));
            bool splash = vKind > 5.5;
            float width = splash ? max(size * ${WIDER}, away * uPixel * ${PIXELS}) : max(size, away * uPixel * 1.2);
            vFade = clamp(size * (splash ? ${WIDER} : 1.0) / width, splash ? 0.4 : 0.25, 1.0);
            float stretch = width + length(aMotion.xyz) * (vKind < 0.5 ? ${STREAK.drop} : ${STREAK.spray});
            at = center + side * position.x * width * 2.0 + along * position.y * stretch * 2.0;
          } else if (vKind < 2.5 || vKind > 3.5) {
            vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), eye)), u = cross(eye, r);
            float s = max(size, away * uPixel);
            at = center + (r * position.x + u * position.y) * s * 2.0;
          } else {
            float a = uTime * (2.0 + vSeed * 3.0) + vSeed * 40.0, b = uTime * (1.3 + vSeed * 2.0) + vSeed * 17.0;
            vec3 r = vec3(cos(a), sin(b) * 0.5, sin(a)), u = normalize(cross(r, vec3(sin(b), cos(b), 0.3)));
            r = normalize(r); vLit = 0.6 + 0.4 * abs(cross(r, u).y);
            at = center + (r * position.x * 0.62 + u * position.y) * size;
          }
          vec4 mvPosition = vec4(mat3(viewMatrix) * (at - cameraPosition), 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uLeaves; uniform vec3 uLeafA, uLeafB; uniform float uSunPower, uTime;
        varying vec2 vUv; varying float vKind, vFade, vSeed, vLit;
        #include <common>
        #include <fog_pars_fragment>
        void main(){
          vec2 q = vUv * 2.0 - 1.0; float r = dot(q, q);
          vec4 c;
          if (vKind < 0.5 || vKind > 5.5) {
            c = vec4(mix(vec3(0.35), fogColor * 1.35 + 0.12, 0.35 + 0.65 * (1.0 - abs(q.x))), (1.0 - smoothstep(0.35, 1.0, r)) * 0.75 * vFade);
            if (vKind > 5.5) c = vec4(c.rgb * (1.0 + ${SUN} * uSunPower) + 0.1, min(1.0, c.a * 1.25));
          }
          else if (vKind > 4.5) {
            // Splinters: three straight cuts through a piece of clear ice, tumbling.
            float turn = vSeed * 40.0 + uTime * (vSeed - 0.5) * 22.0;
            vec2 s = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
            float cut = max(max(s.x * 0.9 + s.y * 0.35, -s.x * 0.5 + s.y * (0.6 + vSeed)), -s.y * 1.1 - s.x * 0.3);
            float shine = pow(0.5 + 0.5 * sin(turn * 2.0), 6.0);
            c = vec4(mix(vec3(0.5, 0.58, 0.64), vec3(0.95, 0.98, 1.0), 0.25 + 0.6 * shine + 0.25 * smoothstep(0.3, 0.5, cut)), (1.0 - smoothstep(0.5, 0.58, cut)) * 0.85);
          } else if (vKind > 3.5) {
            float lump = 1.0 - smoothstep(0.5, 0.75, r + 0.3 * sin(q.x * 5.0 + vSeed * 30.0) * sin(q.y * 4.0 + vSeed * 11.0));
            c = vec4(mix(vec3(0.085, 0.058, 0.036), vec3(0.2, 0.145, 0.09), vSeed) * (0.75 + 0.45 * q.y), lump);
          } else if (vKind < 2.5) {
            float lump = 1.0 - smoothstep(0.25, 1.0, r + 0.35 * sin(q.x * 7.0 + vSeed * 30.0) * sin(q.y * 6.0 + vSeed * 11.0));
            c = vec4(vec3(0.84, 0.87, 0.92) * (0.82 + 0.3 * uSunPower + 0.12 * q.y), lump * (vKind < 1.5 ? 0.95 : 0.28));
          } else {
            vec2 cell = vec2(mod(floor(vSeed * 6.0), 4.0), floor(vSeed * 6.0 / 4.0));
            vec4 t = texture2D(uLeaves, (cell + vUv * 0.96 + 0.02) / vec2(4.0, 2.0));
            if (t.a < 0.5) discard;
            float tone = dot(t.rgb, vec3(0.4, 0.5, 0.1));
            c = vec4(mix(uLeafA, uLeafB, vSeed) * (0.5 + tone * 1.6) * vLit, 1.0);
          }
          if (c.a < 0.01) discard;
          gl_FragColor = c;
          #include <fog_fragment>
        }`,
    })
    this.mesh = new THREE.Mesh(geometry, material)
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
    const p = this.px
    for (let i = 0; i < this.count; ) {
      const at = i * 4
      if (this.delay[i]! > 0) { this.delay[i]! -= dt; i++; continue }
      const kind = v[at + 3]!
      const drag = Math.exp(-DRAG[kind]! * dt)
      const push = kind === 0 ? 0.15 : kind >= 4 ? 0 : 1 // the wind takes nothing of a splash along: its drops come down where the simulation says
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
          landings.push({ kind: (Object.keys(KIND) as ParticleKind[])[kind]!, x: p[at]!, y: this.floor[i]!, z: p[at + 2]!, size: p[at + 3]! })
        }
        this.remove(i)
      } else i++
    }
    this.place.needsUpdate = this.motion.needsUpdate = true
    ;(this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count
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

const BOX = { x: 20, y: 11, z: 20 }

/** Rain and snowfall around the camera, moved entirely on the GPU. */
export class Precipitation {
  readonly rain: THREE.Mesh
  readonly snow: THREE.Mesh

  constructor(amount: number) {
    this.rain = this.make(Math.floor(14000 * amount), true)
    this.snow = this.make(Math.floor(26000 * amount), false)
  }

  private make(count: number, rain: boolean): THREE.Mesh {
    const quad = new THREE.PlaneGeometry(1, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', quad.getAttribute('position'))
    geometry.setAttribute('uv', quad.getAttribute('uv'))
    geometry.setIndex(quad.getIndex())
    const seeds = new Float32Array(count * 4)
    let seed = rain ? 3 : 8
    for (let i = 0; i < seeds.length; i++) seeds[i] = (seed = (seed * 16807) % 2147483647) / 2147483647
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, defines: rain ? { RAIN: 1 } : {},
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: shared.uTime, uWind: shared.uWind, uPixel: shared.uPixel, uAmount: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; varying vec2 vUv; varying float vAlpha;
        uniform float uTime, uWind, uPixel, uAmount;
        ${GLSL_DAYLIGHT}
        #include <fog_pars_vertex>
        void main(){
          vUv = uv;
          vec3 box = vec3(${BOX.x}.0, ${BOX.y}.0, ${BOX.z}.0);
          #ifdef RAIN
            vec3 fall = vec3(uWind * 2.2, -8.6 - aSeed.w * 1.6, uWind * 1.1);
          #else
            vec3 fall = vec3(uWind * 1.6, -0.75 - aSeed.w * 0.55, uWind * 0.8);
          #endif
          vec3 p = aSeed.xyz * box + fall * uTime;
          #ifndef RAIN
            p += vec3(sin(uTime * (0.7 + aSeed.x) + aSeed.y * 40.0), 0.0, cos(uTime * (0.6 + aSeed.z) + aSeed.x * 40.0)) * 0.28;
          #endif
          p = cameraPosition + mod(p - cameraPosition, box) - box * 0.5;
          vec3 eye = normalize(cameraPosition - p);
          float away = length(cameraPosition - p);
          vAlpha = step(fract(aSeed.w * 7.7), uAmount) * smoothstep(0.35, 1.2, away) * smoothstep(9.9, 6.0, away);
          // It stays outside where a floor is above.
          vAlpha *= step(${SHELTERED}, daylight(p));
          #ifdef RAIN
            vec3 along = normalize(fall), side = normalize(cross(along, eye));
            float width = max(0.0013, away * uPixel * 0.8);
            vAlpha *= clamp(0.0013 / width, 0.3, 1.0);
            p += side * position.x * width * 2.0 + along * position.y * 0.2;
          #else
            vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), eye)), u = cross(eye, r);
            float s = max(0.005 + aSeed.x * 0.0065, away * uPixel * 0.9);
            p += (r * position.x + u * position.y) * s * 2.0;
          #endif
          vec4 mvPosition = vec4(mat3(viewMatrix) * (p - cameraPosition), 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vAlpha;
        #include <common>
        #include <fog_pars_fragment>
        void main(){
          vec2 q = vUv * 2.0 - 1.0;
          #ifdef RAIN
            float a = (1.0 - abs(q.x)) * (1.0 - q.y * q.y) * 0.6;
            vec3 c = fogColor * 1.25 + 0.08;
          #else
            float a = 1.0 - smoothstep(0.2, 1.0, dot(q, q));
            vec3 c = vec3(0.95, 0.97, 1.0);
          #endif
          gl_FragColor = vec4(c, a * vAlpha);
          if (gl_FragColor.a < 0.01) discard;
          #include <fog_fragment>
        }`,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 9
    return mesh
  }

  update(rainRate: number, snowRate: number): void {
    for (const [mesh, rate] of [[this.rain, rainRate], [this.snow, snowRate]] as const) {
      mesh.visible = rate > 0.01
      ;(mesh.material as THREE.ShaderMaterial).uniforms.uAmount!.value = rate
    }
  }
}
