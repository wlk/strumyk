import * as THREE from 'three'
import type { WaterSim } from '../sim/waterSim'
import type { Ground } from '../world/ground'
import type { EnvironmentState } from '../config/environment'
import { ICE_GLSL } from '../sim/ice'
import type { IceSheet } from '../sim/iceSheet'
import type { RainPools } from '../sim/rainPools'
import type { Silt } from '../sim/silt'
import { GLSL_BROKEN_ICE, IceMap } from './iceMap'
import { GLSL_DUG, GLSL_NOISE, noiseUniforms, shared } from './shaderKit'
import { SiltMap } from './siltMap'
import { StillMirror } from './stillMirror'
import { GLSL_SUN_AT, shadowUniforms, sunUniforms } from './sunShadow'
import { Bands } from './waterBands'

const WET = 0.002
/** Circular waves: how many at once, how fast they fade per second, and after how many seconds nothing is left. */
const RINGS = 20
const RING = { fade: 1.7, seconds: 3, strongest: 1.2 } as const
/** White water where something went in: from this strength of a ring on, how fast it fades per second, and how far it spreads, metres and m/s. */
const FROTH = { from: 0.35, fade: 1.6, radius: 0.12, spread: 0.4 } as const
/**
 * Silt in the water: its colour in the light, how much of the light a metre of the muddiest water swallows (as a
 * power of e), and how much thinner the cloud is between its billows. `runoff`: so much of it the stream carries everywhere
 * while the rain of a heavy shower runs down the slopes, 0..1.
 */
const SILT = { colour: [0.135, 0.092, 0.05], dense: 45, billows: 0.45, runoff: 0.07 } as const
/** Seconds between uploads of the water state. */
const UPLOAD_SECONDS = 1 / 30
const VELOCITY_EASE = 0.25
/** Columns of water that are drawn: about 48 m up and down the stream. */
const WINDOW = 960
const WINDOW_STEP = 40
/** Who looks along the stream from above sees it from far away: the map lies so much further ahead then. Metres. */
const AHEAD = 28
/** The water fades toward the ends of the map, from so far from its middle until there is none, metres. Its last row would jump whenever the map moves on. */
const ENDS = { from: 40, until: 45.5 } as const
/** Slopes of the small waves: on water that rests, on a slow stream, and so much more where it is fast. Above `moves`, m/s, water does not rest. */
const WAVES = { resting: 0.022, slow: 0.085, fast: 0.42, moves: 0.012 } as const
const DRY = -999
/**
 * How far away things are taken to be that the water mirrors, metres, and how blurred they are: on water that rests, on fast water
 * and on ice, in levels of detail. `walking`: the cube around somebody who walks. `flying`: the mirror image for a camera above.
 */
const MIRRORS = { walking: { away: 13, still: 0.6, busy: 1.6, ice: 3 }, flying: { away: 15, still: 1, busy: 2.2, ice: 3.6 } } as const
/** The height of the water is written so many rows beyond it, where the shore is drawn. */
const SHORE = 2

/** Tiling slope map of small waves, made from a few hundred random directions. */
const makeRippleTexture = (): THREE.DataTexture => {
  const size = 256
  let seed = 9
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const waves = Array.from({ length: 46 }, () => {
    const [fx, fz] = [Math.round((random() - 0.5) * 26), Math.round((random() - 0.5) * 26)]
    const k = Math.max(1, Math.hypot(fx, fz))
    return { fx, fz, phase: random() * 6.28, amplitude: 1 / k ** 0.9 }
  })
  const data = new Float32Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let [sx, sz, h] = [0, 0, 0]
    for (const w of waves) {
      const a = ((w.fx * x + w.fz * y) / size) * Math.PI * 2 + w.phase
      h += Math.sin(a) * w.amplitude
      sx += Math.cos(a) * w.amplitude * w.fx
      sz += Math.cos(a) * w.amplitude * w.fz
    }
    data.set([sx * 0.06, sz * 0.06, h * 0.25 + 0.5, 1], (y * size + x) * 4)
  }
  const half = Uint16Array.from(data, THREE.DataUtils.toHalfFloat)
  const texture = new THREE.DataTexture(half, size, size, THREE.RGBAFormat, THREE.HalfFloatType)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

const VERTEX = /* glsl */ `
uniform sampler2D uWaterMap, uBed;
uniform vec4 uWaterRect;
uniform int uRows;
uniform float uCell;
${GLSL_DUG}
varying vec3 vPos; varying vec2 vVel, vGrad; varying float vEta, vBed, vFogDepth;
float eta(ivec2 c, float fallback){ vec4 w = texelFetch(uWaterMap, clamp(c, ivec2(0), textureSize(uWaterMap, 0) - 1), 0); return w.r > -900.0 ? w.r : fallback; }
void main(){
  // The points have no data of their own: their number tells the cell.
  ivec2 c = ivec2(gl_VertexID % uRows, gl_VertexID / uRows);
  vec2 place = uWaterRect.xy + (vec2(c.yx) + 0.5) * uCell;
  vec4 w = texelFetch(uWaterMap, c, 0);
  vEta = w.r; vBed = texelFetch(uBed, c, 0).r + dugAt(place); vVel = w.ba;
  vGrad = vec2(eta(c + ivec2(0, 1), w.r) - eta(c - ivec2(0, 1), w.r), eta(c + ivec2(1, 0), w.r) - eta(c - ivec2(1, 0), w.r)) / (2.0 * uCell);
  // Where it falls the sheet of water is much thinner than the steps of the grid: draw it a little further out,
  // or it disappears in the rock behind.
  float above = max(max(eta(c + ivec2(0, 1), w.r), eta(c - ivec2(0, 1), w.r)), max(eta(c + ivec2(1, 0), w.r), eta(c - ivec2(1, 0), w.r))) - w.r;
  vPos = vec3(place.x, w.r + above * 0.55 * smoothstep(0.1, 0.25, above), place.y);
  vec4 mv = vec4(mat3(viewMatrix) * (vPos - cameraPosition), 1.0);
  vFogDepth = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`

const FRAGMENT = /* glsl */ `
uniform sampler2D uRipple;
uniform samplerCube uReflection;
uniform sampler2D uStill;
uniform mat4 uStillView;
uniform float uFromAbove;
uniform vec3 uProbe, uSun, uSunColor, uLight, fogColor;
uniform float uTime, uSunPower, uRain, uIce, uSnowfall, fogDensity, uMiddle;
uniform sampler2D uSiltMap;
uniform float uMuddy, uRunoff;
uniform vec4 uRings[${RINGS}];
varying vec3 vPos; varying vec2 vVel, vGrad; varying float vEta, vBed, vFogDepth;
${GLSL_NOISE}
${ICE_GLSL}
${GLSL_BROKEN_ICE}
${GLSL_SUN_AT}
vec3 ripple(vec2 p){
  vec3 a = texture2D(uRipple, p * 0.62).xyz, b = texture2D(uRipple, p * 1.83 + 0.37).xyz;
  return vec3(a.xy + b.xy * 0.8, (a.z + b.z) * 0.5);
}
vec2 rainRings(vec2 p){
  vec2 sum = vec2(0.0);
  for (int layer = 0; layer < 2; layer++) {
    vec2 q = p * (6.5 + float(layer) * 3.0) + float(layer) * 3.7;
    vec2 cell = floor(q);
    float rnd = hash12(cell + float(layer) * 19.0);
    float clock = uTime * 1.3 + rnd * 7.0;
    float age = fract(clock);
    vec2 center = 0.3 + 0.4 * hash22(cell + floor(clock) * 3.1);
    vec2 d = fract(q) - center;
    float r = length(d);
    float front = age * 0.55;
    float wave = sin((r - front) * 42.0) * exp(-abs(r - front) * 16.0) * (1.0 - age);
    sum += d / max(r, 0.02) * wave * step(hash12(cell * 1.7 + floor(clock)), uRain);
  }
  return sum;
}
vec3 mirrored(vec3 bounce, float busy, float ice){
  if (uFromAbove < 0.5) return textureLod(uReflection, vPos - uProbe + bounce * ${MIRRORS.walking.away.toFixed(1)}, ${MIRRORS.walking.still.toFixed(1)} + busy * ${MIRRORS.walking.busy.toFixed(1)} + ice * ${MIRRORS.walking.ice.toFixed(1)}).rgb;
  vec4 at = uStillView * vec4(vPos + bounce * ${MIRRORS.flying.away.toFixed(1)}, 1.0);
  return textureLod(uStill, clamp(at.xy / at.w * 0.5 + 0.5, 0.005, 0.995), ${MIRRORS.flying.still.toFixed(1)} + busy * ${MIRRORS.flying.busy.toFixed(1)} + ice * ${MIRRORS.flying.ice.toFixed(1)}).rgb;
}
void main(){
  float depth = vEta - vBed;
  if (depth < 0.0004) discard;
  vec3 view = normalize(cameraPosition - vPos);
  float speed = length(vVel);
  // Ripples travel with the current: two copies fade in and out so they never stretch.
  float period = 1.3;
  float p0 = fract(uTime / period), p1 = fract(uTime / period + 0.5);
  vec2 q = vPos.xz;
  vec3 r0 = ripple(q - vVel * (p0 - 0.5) * period), r1 = ripple(q - vVel * (p1 - 0.5) * period + 0.43);
  vec3 waves = mix(r0, r1, abs(1.0 - 2.0 * p0));
  float busy = smoothstep(0.02, 0.75, speed);
  float steep = length(vGrad);
  float far = smoothstep(5.0, 30.0, vFogDepth);
  float moves = smoothstep(0.0, ${WAVES.moves.toFixed(3)}, speed);
  vec2 slope = waves.xy * (mix(${WAVES.resting.toFixed(3)}, ${WAVES.slow.toFixed(3)}, moves) + ${WAVES.fast.toFixed(2)} * busy) * smoothstep(0.0, 0.03, depth) * (1.0 - 0.7 * far);
  slope += clamp(vGrad, vec2(-0.9), vec2(0.9)) * 0.85;
  float churned = 0.0;
  for (int i = 0; i < ${RINGS}; i++) {
    float age = uTime - uRings[i].z;
    if (age < 0.0 || age > ${RING.seconds.toFixed(1)}) continue;
    vec2 d = q - uRings[i].xy;
    float r = length(d);
    float front = age * 0.6;
    slope += d / max(r, 0.01) * sin((r - front) * 48.0) * exp(-abs(r - front) * 11.0) * exp(-age * ${RING.fade.toFixed(2)}) * uRings[i].w;
    // Air that went under with the thing comes up as froth, which spreads and breaks up.
    churned = max(churned, smoothstep(${FROTH.from.toFixed(2)}, 1.0, uRings[i].w) * exp(-age * ${FROTH.fade.toFixed(2)}) * (1.0 - smoothstep(0.0, ${FROTH.radius.toFixed(2)} + age * ${FROTH.spread.toFixed(2)}, r)));
  }
  if (uRain > 0.01) slope += rainRings(q) * 0.55 * (1.0 - far);
  float ragged = 0.0, cloudy = 0.0;
  if (uIce > 0.0) { ragged = fbm(q * 2.0) - 0.47; cloudy = fbm(q * 6.0); }
  float ice = iceCover(uIce, max(0.0, speed + ragged * 0.3), max(0.0, depth + ragged * 0.2));
  BrokenIce broken = BrokenIce(1.0, 0.0, 0.0, vec2(0.0));
  if (ice > 0.001) broken = brokenIce(q);
  ice *= broken.left;
  slope = slope * (1.0 - 0.95 * ice) + broken.tilt * ice;

  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float facing = max(dot(n, view), 0.02);
  // A little more mirror than physics asks for: that is how the eye remembers a grey day.
  float fresnel = 0.06 + 0.94 * pow(1.0 - facing, 3.2);
  vec3 bounce = reflect(-view, n);
  bounce.y = abs(bounce.y) + 0.02;
  vec3 mirror = mirrored(bounce, busy, ice);

  // What the water itself adds and hides: sandy upstream, silty on the floodplain. Rain that stands on old leaves is as dark as that.
  float plain = max(smoothstep(42.0, 56.0, vPos.x), 1.0 - moves);
  vec3 murk = mix(vec3(0.2, 0.158, 0.1), vec3(0.075, 0.064, 0.048), plain) * uLight;
  float path = depth * (1.0 + 0.6 / max(view.y, 0.25));
  float clear = exp(-path * mix(2.6, 3.8, plain) * (1.0 + uRain * 0.8));
  // Silt that something stirred up from the bed: pale billows that hide what lies below them.
  float silt = uRunoff * moves * ${SILT.runoff.toFixed(3)};
  if (uMuddy > 0.0) silt = max(silt, texture2D(uSiltMap, vec2((q.y - uWaterRect.y) / uWaterRect.w, (q.x - uWaterRect.x) / uWaterRect.z)).r);
  if (silt > 0.0) {
    silt *= 1.0 - ${SILT.billows.toFixed(2)} * vnoise(q * 9.0 + uTime * 0.15);
    murk = mix(murk, vec3(${SILT.colour.map((part) => part.toFixed(3)).join(', ')}) * uLight, min(1.0, silt * 2.0));
    clear *= exp(-path * ${SILT.dense.toFixed(1)} * silt);
  }

  // Falling water tears into white strands and mirrors nothing.
  float falling = smoothstep(0.5, 1.3, steep);
  float across = q.y + q.x * 0.3; // the stream mostly runs along x
  float strands = vnoise(vec2(across * 34.0, vPos.y * 5.0 + uTime * 6.0)) * 0.55 + vnoise(vec2(across * 13.0 + 7.0, vPos.y * 2.0 + uTime * 3.8)) * 0.45;
  fresnel *= 1.0 - 0.8 * falling;

  float white = smoothstep(0.55, 1.5, speed + steep * 1.5);
  float bubbles = smoothstep(0.52, 0.78, waves.z * 0.7 + vnoise((q - vVel * uTime * 0.0) * 34.0 + waves.xy * 2.0) * 0.45);
  float foam = max(white * bubbles * 0.75 * (1.0 - falling), falling * (0.25 + 0.6 * smoothstep(0.3, 0.75, strands)));
  if (churned > 0.01) foam = max(foam, churned * smoothstep(0.38, 0.7, vnoise(q * 67.0 - uTime * 1.3) * 0.55 + vnoise(q * 29.0 + uTime * 0.9) * 0.5) * (1.0 - ice));
  // Scum gathers where the water stands still against something.
  float edge = smoothstep(0.0, 0.007, depth);

  vec3 color = murk * (1.0 - clear) * (1.0 - fresnel) + mirror * fresnel;
  float alpha = 1.0 - clear * (1.0 - fresnel);
  vec3 halfway = normalize(view + normalize(uSun));
  float glitter = pow(max(dot(n, halfway), 0.0), 420.0) * 14.0 * uSunPower * uSunPower;
  // Nothing glitters in the shade.
  if (glitter > 0.01) color += uSunColor * glitter * sunAt(vPos);
  color = mix(color, vec3(0.8, 0.8, 0.77) * uLight, foam); alpha = mix(alpha, 1.0, foam);
  if (ice > 0.001) {
    // Thin ice lets the bed show through; thick ice is milky, with fine cracks, and snow stays on it.
    float crack = smoothstep(0.03, 0.0, abs(vnoise(q * 2.3 + cloudy) - 0.5)) * 0.35;
    vec3 frost = mix(vec3(0.5, 0.57, 0.62), vec3(0.78, 0.82, 0.86), cloudy + crack) * 0.75;
    // Dark ice is thin ice: where it takes less the bed shows through more, and the snow has not stayed on it.
    float patchy = icePatch(q);
    float dusting = smoothstep(0.35, 0.65, cloudy + uSnowfall * 0.55 - 0.15 + (uIce - 0.5) * 0.3 + (patchy - 0.6) * 0.55) * step(0.01, uSnowfall);
    frost = mix(frost, vec3(0.8, 0.84, 0.89), dusting) * uLight;
    float thick = ice * clamp(mix(0.62, 0.94, max(uIce * uIce, dusting * 0.9)) + (patchy - 0.6) * 0.45, 0.3, 0.97);
    // Cracks look white from above; at the edge of a hole the ice shows how thick it is.
    frost = mix(frost, vec3(0.9, 0.94, 0.98) * uLight, broken.crack * 0.7);
    frost = mix(frost, vec3(0.36, 0.48, 0.55) * uLight, broken.rim * 0.8);
    color = mix(color, frost + mirror * fresnel * 0.5 * (1.0 - dusting), thick); alpha = mix(alpha, 1.0, thick);
  }

  color *= edge; alpha *= edge;
  float fog = 1.0 - exp(-pow(fogDensity * max(vFogDepth, 0.0), 1.5));
  float ends = 1.0 - smoothstep(${ENDS.from.toFixed(1)}, ${ENDS.until.toFixed(1)}, abs(vPos.x - uMiddle));
  gl_FragColor = vec4(mix(color, fogColor * alpha, fog), alpha) * ends;
}`

/** Draws the simulated water and shares its state with the terrain shader. */
export class WaterSurface {
  readonly mesh: THREE.Mesh
  readonly texture: THREE.DataTexture
  /** Height of the original ground under the map, the same numbers that the ground itself uses. */
  private readonly bed: THREE.DataTexture
  readonly probe: THREE.WebGLCubeRenderTarget
  /** What it mirrors for a camera that flies. */
  readonly still: StillMirror
  private readonly data: Float32Array
  private readonly index: THREE.BufferAttribute
  /** Where there is water in the map, and where there was when it was written last. */
  private bands: Bands
  private oldBands: Bands
  /** The rows of one column that have to be looked at. */
  private readonly rows = new Bands(1)
  private readonly material: THREE.ShaderMaterial
  /** Velocities of one column, x and z in turn. */
  private readonly velocity: Float32Array
  private sinceUpload = Infinity
  private readonly columns: number
  /** First column of the ground grid that is in the map. At the beginning it is far from all of them. */
  private first = -WINDOW
  private readonly holes: IceMap
  private readonly mud: SiltMap
  private readonly rings: THREE.Vector4[] = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -100, 0))

  /** `pools`: water that rests beside the stream. The solver does not look at it, so it does not know either where it is. */
  constructor(private readonly sim: WaterSim, private readonly ground: Ground, ice: IceSheet, silt: Silt, private readonly pools: Pick<RainPools, 'eachSpan'>, reflectionSize: number) {
    const { nx, nz } = sim
    this.columns = Math.min(nx, WINDOW)
    this.data = new Float32Array(this.columns * nz * 4)
    this.texture = new THREE.DataTexture(this.data, nz, this.columns, THREE.RGBAFormat, THREE.FloatType)
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.holes = new IceMap(ice, sim, this.columns, nz)
    this.mud = new SiltMap(silt, this.columns, nz)
    this.velocity = new Float32Array(nz * 2)
    this.bands = new Bands(this.columns)
    this.oldBands = new Bands(this.columns)
    this.probe = new THREE.WebGLCubeRenderTarget(reflectionSize, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    })
    this.still = new StillMirror(reflectionSize)
    this.bed = new THREE.DataTexture(this.bedFrom(0), nz, this.columns, THREE.RedFormat, THREE.FloatType)
    const geometry = new THREE.BufferGeometry()
    // Room for water from one side to the other: only the part in use goes to the graphics card.
    this.index = new THREE.BufferAttribute(new Uint32Array(this.columns * nz * 6), 1)
    this.index.setUsage(THREE.DynamicDrawUsage)
    geometry.setIndex(this.index)
    geometry.setDrawRange(0, 0)
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        uWaterMap: { value: this.texture }, uWaterRect: shared.uWaterRect, uBed: { value: this.bed }, uDugMap: shared.uDugMap, uDugRect: shared.uDugRect, uRipple: { value: makeRippleTexture() }, uReflection: { value: this.probe.texture }, uStill: { value: this.still.target.texture }, uStillView: { value: this.still.view }, uFromAbove: { value: 0 },
        uRows: { value: nz }, uCell: { value: sim.cell }, uRings: { value: this.rings }, uProbe: { value: new THREE.Vector3() },
        uSun: shared.uSun, uSunPower: shared.uSunPower, uTime: shared.uTime, ...noiseUniforms, uRain: shared.uRain, uIce: shared.uIce, uIceMap: shared.uIceMap, uIcePatches: { value: this.holes.patches.texture }, uIceGrid: { value: this.holes.patches.grid }, uSnowfall: shared.uSnowfall, uSiltMap: { value: this.mud.texture }, uMuddy: { value: 0 }, uRunoff: { value: 0 }, uMiddle: { value: 0 }, ...shadowUniforms, ...sunUniforms,
        uSunColor: { value: new THREE.Color() }, uLight: { value: new THREE.Color() }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 },
      },
    })
    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
    shared.uWaterMap.value = this.texture
    this.moveWindow(0)
  }

  /** Mesh and material belong to the scene; the textures are freed here. */
  dispose(): void {
    this.texture.dispose()
    this.bed.dispose()
    this.holes.dispose()
    this.mud.dispose()
    this.probe.dispose()
    this.still.dispose()
    ;(this.material.uniforms.uRipple!.value as THREE.Texture).dispose()
  }

  get probePosition(): THREE.Vector3 { return this.material.uniforms.uProbe!.value as THREE.Vector3 }

  /** A camera above it looks at it, and not somebody who walks. */
  set fromAbove(is: boolean) { this.material.uniforms.uFromAbove!.value = Number(is) }

  /** How much rain runs down the slopes into the stream, 0..1. */
  set runoff(share: number) { this.material.uniforms.uRunoff!.value = share }

  apply(env: EnvironmentState): void {
    const u = this.material.uniforms
    u.fogColor!.value.setRGB(...env.fogColor)
    u.fogDensity!.value = env.fogDensity
    u.uSunColor!.value.setRGB(...env.sunColor)
    const sun = env.sunIntensity * 0.16
    u.uLight!.value.setRGB(...(env.fogColor.map((c, i) => c * env.ambientIntensity * 0.95 + env.sunColor[i]! * sun) as [number, number, number]))
  }

  /**
   * Circular waves from something that hit the water, now or in `delay` seconds. They take the place of the waves
   * that have faded most, so the drops that fall back into a big splash do not wipe it out.
   */
  addRing(x: number, z: number, strength: number, delay = 0): void {
    const now = shared.uTime.value
    let [slot, least] = [0, Infinity]
    for (let n = 0; n < RINGS; n++) {
      const { z: began, w } = this.rings[n]!
      const left = now - began > RING.seconds ? 0 : w * Math.exp(-RING.fade * Math.max(0, now - began))
      if (left < least) [slot, least] = [n, left]
    }
    if (least < strength) this.rings[slot]!.set(x, z, now + delay, Math.min(RING.strongest, strength))
  }

  /** `ahead`: how much a camera above the stream looks along it, -1 up and 1 down the stream. 0 for somebody who walks. */
  update(dt: number, cameraX: number, ahead = 0): void {
    const middle = cameraX + ahead * AHEAD
    this.material.uniforms.uMiddle!.value = middle
    this.sinceUpload += dt
    if (this.sinceUpload < UPLOAD_SECONDS) return
    this.sinceUpload = 0
    const { sim, columns } = this
    const wanted = Math.round(((middle - sim.minX) / sim.cell - columns / 2) / WINDOW_STEP) * WINDOW_STEP
    const first = Math.min(sim.nx - columns, Math.max(0, wanted))
    if (first !== this.first) this.moveWindow(first)
    this.findWater()
    this.writeState()
    this.extendShores()
    this.writeIndex()
    ;[this.bands, this.oldBands] = [this.oldBands, this.bands]
    this.holes.update(first)
    this.material.uniforms.uMuddy!.value = this.mud.update(first) ? 1 : 0
    this.texture.needsUpdate = true
  }

  /**
   * The map only covers the water around the eyes. When it moves on it keeps what it knows: how fast the water flows is eased from one
   * picture to the next, and if that began anew, all of the water would look different at once.
   */
  private moveWindow(first: number): void {
    const { sim, columns, data } = this
    const by = first - this.first
    const [kept, width] = [Math.max(0, columns - Math.abs(by)), sim.nz * 4]
    this.first = first
    data.copyWithin(Math.max(0, -by) * width, Math.max(0, by) * width, (Math.max(0, by) + kept) * width)
    const unknown = by > 0 ? kept : 0
    for (let at = unknown * width; at < (unknown + columns - kept) * width; at += 4) {
      data[at] = DRY
      data[at + 1] = data[at + 2] = data[at + 3] = 0
    }
    this.oldBands.shift(by)
    this.bed.image = { data: this.bedFrom(first), width: sim.nz, height: columns }
    this.bed.needsUpdate = true
    shared.uWaterRect.value.set(sim.minX + first * sim.cell, sim.minZ, columns * sim.cell, sim.nz * sim.cell)
  }

  private bedFrom(first: number): Float32Array<ArrayBuffer> {
    const { base, nz } = this.ground
    return base.subarray(first * nz, (first + this.columns) * nz) as Float32Array<ArrayBuffer>
  }

  private findWater(): void {
    const { bands, first, columns, sim: { lo, hi } } = this
    bands.clear()
    for (let n = 0; n < columns; n++) bands.add(n, lo[n + first]!, hi[n + first]!)
    this.pools.eachSpan(first, first + columns, (i, from, to) => bands.add(i - first, from, to))
  }

  /** The new state of all water, and dry ground where there was some before. */
  private writeState(): void {
    const { rows, bands, oldBands, sim: { nz } } = this
    for (let n = 0; n < this.columns; n++) {
      rows.clear()
      rows.addAll(0, oldBands, n, SHORE)
      rows.addAll(0, bands, n, SHORE)
      for (let m = 0; m < rows.count(0); m++) this.writeRows(n, Math.max(0, rows.from(0, m)), Math.min(nz - 1, rows.to(0, m)))
    }
  }

  private writeRows(n: number, from: number, to: number): void {
    const { sim, data, velocity } = this
    const { nz, bed, depth } = sim
    const i = n + this.first
    sim.columnVelocity(i, from, to, velocity)
    for (let k = from, v = 0, at = (n * nz + from) * 4; k <= to; k++, v += 2, at += 4) {
      const c = i * nz + k
      const d = depth[c]!
      if (d > WET) {
        const ease = data[at + 1] === 0 ? 1 : VELOCITY_EASE
        const oldX = data[at + 2]!
        const oldZ = data[at + 3]!
        data[at] = bed[c]! + d
        data[at + 1] = d
        data[at + 2] = oldX + (velocity[v]! - oldX) * ease
        data[at + 3] = oldZ + (velocity[v + 1]! - oldZ) * ease
      } else {
        data[at] = DRY
        data[at + 1] = data[at + 2] = data[at + 3] = 0
      }
    }
  }

  /**
   * Continue the surface into dry neighbours. Where the ground is higher the flat extension
   * disappears inside the bank and gives a clean shoreline; where it is lower the edge bends down.
   */
  private extendShores(): void {
    const { rows, bands, sim: { nz } } = this
    for (let n = 1; n < this.columns - 1; n++) {
      rows.clear()
      for (let beside = n - 1; beside <= n + 1; beside++) rows.addAll(0, bands, beside, 1)
      for (let m = 0; m < rows.count(0); m++) this.extendRows(n, Math.max(1, rows.from(0, m)), Math.min(nz - 2, rows.to(0, m)))
    }
  }

  private extendRows(n: number, from: number, to: number): void {
    const { data, sim: { nz, bed } } = this
    const i = n + this.first
    for (let k = from; k <= to; k++) {
      const w = n * nz + k
      if (data[w * 4 + 1]! > 0) continue
      let sum = 0
      let count = 0
      for (let dn = -1; dn <= 1; dn++) for (let dk = -1; dk <= 1; dk++) {
        const at = (w + dn * nz + dk) * 4
        if (data[at + 1]! > 0) { sum += data[at]!; count++ }
      }
      const ground = bed[i * nz + k]!
      const level = count > 0 ? sum / count : DRY
      data[w * 4] = count > 0 && ground < level - 0.004 ? ground - 0.012 : level
    }
  }

  private writeIndex(): void {
    const { index, rows, bands, sim: { nz } } = this
    let count = 0
    for (let n = 1; n < this.columns - 2; n++) {
      rows.clear()
      rows.addAll(0, bands, n, 1)
      rows.addAll(0, bands, n + 1, 1)
      for (let m = 0; m < rows.count(0); m++) count = this.joinRows(n, Math.max(1, rows.from(0, m)), Math.min(nz - 3, rows.to(0, m)), count)
    }
    index.clearUpdateRanges()
    index.addUpdateRange(0, count)
    index.needsUpdate = true
    this.mesh.geometry.setDrawRange(0, count)
  }

  /** Two triangles for every four cells of columns n and n + 1 of which one is wet. Returns how long the index is with them. */
  private joinRows(n: number, from: number, to: number, start: number): number {
    const { data, index, sim: { nz } } = this
    const out = index.array as Uint32Array
    let count = start
    for (let k = from; k <= to; k++) {
      const w = (n * nz + k) * 4
      const wet = data[w + 1]! + data[w + 5]! + data[w + nz * 4 + 1]! + data[w + nz * 4 + 5]!
      if (wet === 0) continue
      const a = n * nz + k
      out[count] = a; out[count + 1] = a + 1; out[count + 2] = a + nz
      out[count + 3] = a + 1; out[count + 4] = a + nz + 1; out[count + 5] = a + nz
      count += 6
    }
    return count
  }
}
