import * as THREE from 'three'
import { clamp } from '../core/math'
import type { WaterSim } from '../sim/waterSim'
import type { Ground } from '../world/ground'
import type { EnvironmentState } from '../config/environment'
import { rippleTile } from '../core/rippleTile'
import { ICE_GLSL } from '../sim/ice'
import type { IceSheet } from '../sim/iceSheet'
import type { RainPools } from '../sim/rainPools'
import type { Silt } from '../sim/silt'
import { mapOf, tileOf } from './dataTextures'
import { float, vec } from './glsl'
import { GLSL_BROKEN_ICE, IceMap } from './iceMap'
import type { QualityPreset } from './quality'
import { SEE_THROUGH } from './seeThrough'
import { GLSL_DUG, GLSL_NOISE, noiseUniforms, shared } from './shaderKit'
import { SiltMap } from './siltMap'
import { GLSL_STILL, StillMirror } from './stillMirror'
import { GLSL_SUN_AT, shadowUniforms, sunUniforms } from './sunShadow'
import { SeenWater } from './seenWater'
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
const WAVES = { resting: 0.018, slow: 0.07, fast: 0.345, moves: 0.012 } as const
const DRY = -999
/** Slopes that no wave of ours has, and which blur the mirror image all the same: the foam and the smallest waves of fast water, and rough ice. */
const ROUGH = { busy: 0.012, ice: 0.03 } as const
/** How sharp the light of the sun is on smooth water, and how strong. */
const GLITTER = { sharp: 420, strong: 14 } as const
/** The height of the water is written so many rows beyond it, where the shore is drawn. */
const SHORE = 2

/** Whether there is water in the picture is looked up for every so many columns: no puddle is as short. Where its level is not known it is taken to be so far below the eyes, metres. */
const LOOK_EVERY = 3
const ABOVE_WATER = 2
const [VIEW, TO_VIEW, PIECE] = [new THREE.Frustum(), new THREE.Matrix4(), new THREE.Sphere()]

/** Texels per side of the tile of small waves. */
const RIPPLE_SIZE = 256

/** Mostly seen at a slant. */
const ripples = (): THREE.DataTexture => {
  const tile = tileOf(rippleTile(RIPPLE_SIZE), RIPPLE_SIZE, true)
  tile.anisotropy = 8
  return tile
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

/** A mirrored ray looks for the banks at so many places: the first is so far away, metres, and each of the others so many times as far as the one before. */
const BANKS = { first: 0.4, further: 1.9, times: 6 } as const

const FRAGMENT = /* glsl */ `
uniform sampler2D uRipple, uBed;
uniform float uCell;
uniform vec3 uSun, uSunColor, uLight, fogColor;
uniform float uTime, uSunPower, uRain, uIce, uSnowfall, fogDensity, uMiddle;
uniform sampler2D uSiltMap;
uniform float uMuddy, uRunoff;
uniform vec4 uRings[${RINGS}];
${GLSL_DUG}
varying vec3 vPos; varying vec2 vVel, vGrad; varying float vEta, vBed, vFogDepth;
${GLSL_NOISE}
${ICE_GLSL}
${GLSL_BROKEN_ICE}
${GLSL_SUN_AT}
${GLSL_STILL}
// Slope to both sides, height, and the square of all the slopes that are too small for this pixel: what the tile knows of them less what is left in the mean.
vec4 ripple(vec2 p){
  vec4 a = texture2D(uRipple, p * 0.62), b = texture2D(uRipple, p * 1.83 + 0.37);
  return vec4(a.xy + b.xy * 0.8, (a.z + b.z) * 0.5, max(0.0, a.w - dot(a.xy, a.xy)) + max(0.0, b.w - dot(b.xy, b.xy)) * 0.64);
}
// How far a ray from the water goes until it meets the ground, metres. 0: it goes over the banks.
float toBank(vec3 ray, float depth){
  float away = ${float(BANKS.first)}, before = 0.0, clear = depth;
  ivec2 size = textureSize(uBed, 0);
  for (int n = 0; n < ${BANKS.times}; n++) {
    vec3 at = vPos + ray * away;
    ivec2 c = ivec2(floor((at.zx - uWaterRect.yx) / uCell));
    if (any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, size))) return 0.0;
    float above = at.y - texelFetch(uBed, c, 0).r - dugAbout(at.xz);
    if (above < 0.0) return mix(before, away, clear / (clear - above));
    before = away; clear = above; away *= ${float(BANKS.further)};
  }
  return 0.0;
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
void main(){
  float depth = vEta - vBed;
  if (depth < 0.0004) discard;
  vec3 view = normalize(cameraPosition - vPos);
  float speed = length(vVel);
  // Ripples travel with the current: two copies fade in and out so they never stretch. Sine and cosine: together they are as strong at any
  // moment. Added up evenly they were a third weaker halfway, and all of the water pulsed.
  float period = 1.3;
  float p0 = fract(uTime / period), p1 = fract(uTime / period + 0.5);
  vec2 q = vPos.xz;
  vec4 r0 = ripple(q - vVel * (p0 - 0.5) * period), r1 = ripple(q - vVel * (p1 - 0.5) * period + 0.43);
  vec2 part = sin(vec2(p0, p1) * ${float(Math.PI)}), share = part * part;
  vec4 waves = vec4(r0.xy * part.x + r1.xy * part.y, r0.zw * share.x + r1.zw * share.y);
  float busy = smoothstep(0.02, 0.75, speed);
  float steep = length(vGrad);
  float far = smoothstep(5.0, 30.0, vFogDepth);
  float moves = smoothstep(0.0, ${float(WAVES.moves)}, speed);
  float strength = (mix(${float(WAVES.resting)}, ${float(WAVES.slow)}, moves) + ${float(WAVES.fast)} * busy) * smoothstep(0.0, 0.03, depth) * (1.0 - 0.7 * far);
  vec2 slope = waves.xy * strength;
  float rough = waves.w * strength * strength * 0.5;
  slope += clamp(vGrad, vec2(-0.9), vec2(0.9)) * 0.85;
  float churned = 0.0;
  for (int i = 0; i < ${RINGS}; i++) {
    float age = uTime - uRings[i].z;
    if (age < 0.0 || age > ${float(RING.seconds)}) continue;
    vec2 d = q - uRings[i].xy;
    float r = length(d);
    float front = age * 0.6;
    slope += d / max(r, 0.01) * sin((r - front) * 48.0) * exp(-abs(r - front) * 11.0) * exp(-age * ${float(RING.fade)}) * uRings[i].w;
    // Air that went under with the thing comes up as froth, which spreads and breaks up.
    churned = max(churned, smoothstep(${float(FROTH.from)}, 1.0, uRings[i].w) * exp(-age * ${float(FROTH.fade)}) * (1.0 - smoothstep(0.0, ${float(FROTH.radius)} + age * ${float(FROTH.spread)}, r)));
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
  // Seen through the mist all the way from the eyes.
  vec3 mirror = stillAlong(vPos, bounce, toBank(bounce, depth), rough + busy * busy * ${float(ROUGH.busy ** 2)} + ice * ice * ${float(ROUGH.ice ** 2)});

  // What the water itself adds and hides: sandy upstream, silty on the floodplain. Rain that stands on old leaves is as dark as that.
  float plain = max(smoothstep(42.0, 56.0, vPos.x), 1.0 - moves);
  vec3 murk = mix(vec3(0.2, 0.158, 0.1), vec3(0.075, 0.064, 0.048), plain) * uLight;
  float path = depth * (1.0 + 0.6 / max(view.y, 0.25));
  float clear = exp(-path * mix(2.6, 3.8, plain) * (1.0 + uRain * 0.8));
  // Silt that something stirred up from the bed: pale billows that hide what lies below them.
  float silt = uRunoff * moves * ${float(SILT.runoff)};
  if (uMuddy > 0.0) silt = max(silt, texture2D(uSiltMap, vec2((q.y - uWaterRect.y) / uWaterRect.w, (q.x - uWaterRect.x) / uWaterRect.z)).r);
  if (silt > 0.0) {
    silt *= 1.0 - ${float(SILT.billows)} * vnoise(q * 9.0 + uTime * 0.15);
    murk = mix(murk, ${vec(...SILT.colour)} * uLight, min(1.0, silt * 2.0));
    clear *= exp(-path * ${float(SILT.dense)} * silt);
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

  // How much of what is seen here is the mirror image. It comes last, because there is mist in it already.
  float shine = fresnel;
  vec3 color = murk * (1.0 - clear) * (1.0 - fresnel);
  float alpha = 1.0 - clear * (1.0 - fresnel);
  vec3 halfway = normalize(view + normalize(uSun));
  // Waves that are too small to be seen spread the light of the sun: otherwise single pixels would flash.
  float sharp = 1.0 / (${float(1 / GLITTER.sharp)} + rough);
  float glitter = pow(max(dot(n, halfway), 0.0), sharp) * sharp * ${float(GLITTER.strong / GLITTER.sharp)} * uSunPower * uSunPower;
  // Nothing glitters in the shade.
  if (glitter > 0.01) color += uSunColor * glitter * sunAt(vPos);
  color = mix(color, vec3(0.8, 0.8, 0.77) * uLight, foam); alpha = mix(alpha, 1.0, foam); shine *= 1.0 - foam;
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
    color = mix(color, frost, thick); alpha = mix(alpha, 1.0, thick); shine = mix(shine, fresnel * 0.5 * (1.0 - dusting), thick);
  }

  float fog = 1.0 - exp(-pow(fogDensity * max(vFogDepth, 0.0), 1.5));
  color = mix(color, fogColor * max(0.0, alpha - shine), fog) + mirror * shine;
  float ends = 1.0 - smoothstep(${float(ENDS.from)}, ${float(ENDS.until)}, abs(vPos.x - uMiddle));
  gl_FragColor = vec4(color, alpha) * edge * ends;
}`

/** Draws the simulated water and shares its state with the terrain shader. */
export class WaterSurface {
  readonly mesh: THREE.Mesh
  readonly texture: THREE.DataTexture
  /** Height of the original ground under the map, the same numbers that the ground itself uses. */
  private readonly bed: THREE.DataTexture
  /** What it mirrors in this very picture. */
  readonly still: StillMirror
  private readonly data: Float32Array<ArrayBuffer>
  private readonly index: THREE.BufferAttribute
  /** Where there is water in the map, and where there was when it was written last. */
  private readonly bands: Bands
  private readonly drawn: Bands
  private readonly seen: SeenWater
  /** In which columns how fast the water flows is known from the map before. */
  private readonly known: Uint8Array
  /** The rows of one column that have to be looked at. */
  private readonly rows = new Bands(1)
  private readonly material: THREE.ShaderMaterial
  /** Velocities of one column, x and z in turn. */
  private readonly velocity: Float32Array
  private sinceUpload = Infinity
  /** Whether the list of triangles is another one than the last. On the lake it has a million numbers, and the same ones for minutes. */
  private isListNew = false
  private readonly columns: number
  /** First column of the ground grid that is in the map. At the beginning it is far from all of them. */
  private first = -WINDOW
  private readonly holes: IceMap
  private readonly mud: SiltMap
  private readonly rings: THREE.Vector4[] = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -100, 0))

  /** `pools`: water that rests beside the stream. The solver does not look at it, so it does not know either where it is. */
  constructor(private readonly sim: WaterSim, private readonly ground: Ground, ice: IceSheet, silt: Silt, private readonly pools: Pick<RainPools, 'eachSpan'>, { mirror }: Pick<QualityPreset, 'mirror'>) {
    const { nx, nz } = sim
    this.columns = Math.min(nx, WINDOW)
    this.data = new Float32Array(this.columns * nz * 4)
    this.texture = mapOf(this.data, nz, 'mixed', 4)
    this.holes = new IceMap(ice, sim, this.columns, nz)
    this.mud = new SiltMap(silt, this.columns, nz)
    this.velocity = new Float32Array(nz * 2)
    this.bands = new Bands(this.columns)
    this.drawn = new Bands(this.columns)
    this.seen = new SeenWater(sim, this.columns)
    this.known = new Uint8Array(this.columns)
    this.still = new StillMirror(mirror)
    this.bed = mapOf(this.bedFrom(0), nz, 'nearest')
    const geometry = new THREE.BufferGeometry()
    // Room for water from one side to the other: only the part in use goes to the graphics card.
    this.index = new THREE.BufferAttribute(new Uint32Array(this.columns * nz * 6), 1)
    this.index.setUsage(THREE.DynamicDrawUsage)
    geometry.setIndex(this.index)
    geometry.setDrawRange(0, 0)
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, ...SEE_THROUGH, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        uWaterMap: { value: this.texture }, uWaterRect: shared.uWaterRect, uBed: { value: this.bed }, uDugMap: shared.uDugMap, uDugRect: shared.uDugRect, uRipple: { value: ripples() }, ...this.still.uniforms,
        uRows: { value: nz }, uCell: { value: sim.cell }, uRings: { value: this.rings },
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
    this.still.dispose()
    ;(this.material.uniforms.uRipple!.value as THREE.Texture).dispose()
  }

  /** Whether any of the water that is drawn lies in the picture of these eyes, or is only hidden behind something. */
  isInView(eyes: THREE.PerspectiveCamera): boolean {
    const { drawn, seen, first, sim: { minX, minZ, cell } } = this
    VIEW.setFromProjectionMatrix(TO_VIEW.multiplyMatrices(eyes.projectionMatrix, eyes.matrixWorldInverse))
    for (let n = 0; n < this.columns; n += LOOK_EVERY) for (let m = 0; m < (seen.has(n) ? drawn.count(n) : 0); m++) {
      const [from, to] = [drawn.from(n, m), drawn.to(n, m)]
      const level = this.data[(n * this.sim.nz + from) * 4]!
      PIECE.center.set(minX + (first + n) * cell, level === DRY ? eyes.position.y - ABOVE_WATER : level, minZ + ((from + to) / 2) * cell)
      PIECE.radius = ((to - from) / 2 + LOOK_EVERY) * cell
      if (VIEW.intersectsSphere(PIECE)) return true
    }
    return false
  }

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

  /**
   * `ahead`: how much a camera above the stream looks along it, -1 up and 1 down the stream. 0 for somebody who walks. Without `eyes` all of the
   * water in the map is written and drawn. Otherwise only what they may see, and at once if they have turned to something else.
   */
  update(dt: number, cameraX: number, ahead = 0, eyes?: THREE.PerspectiveCamera): void {
    const middle = cameraX + ahead * AHEAD
    this.material.uniforms.uMiddle!.value = middle
    this.sinceUpload += dt
    if (this.sinceUpload < UPLOAD_SECONDS && (!eyes || this.seen.isEnoughFor(eyes))) return
    this.sinceUpload = 0
    const { sim, columns, seen } = this
    const wanted = Math.round(((middle - sim.minX) / sim.cell - columns / 2) / WINDOW_STEP) * WINDOW_STEP
    const first = clamp(wanted, 0, sim.nx - columns)
    if (first !== this.first) this.moveWindow(first)
    this.findWater()
    if (eyes) seen.find(eyes, first, [this.bands, this.drawn])
    else seen.all()
    this.writeState()
    this.extendShores()
    this.writeIndex()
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
    this.drawn.shift(by)
    this.known.copyWithin(Math.max(0, -by), Math.max(0, by), Math.max(0, by) + kept)
    this.known.fill(0, unknown, unknown + columns - kept)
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

  /** The new state of the water that may be seen, and dry ground where there was some before. Its shores are drawn after that of the columns beside them. */
  private writeState(): void {
    const { rows, bands, drawn, seen, known, sim: { nz } } = this
    for (let n = 0; n < this.columns; n++) {
      if (!seen.has(n, 2)) { known[n] = 0; continue }
      rows.clear()
      rows.addAll(0, drawn, n, SHORE)
      rows.addAll(0, bands, n, SHORE)
      for (let m = 0; m < rows.count(0); m++) this.writeRows(n, Math.max(0, rows.from(0, m)), Math.min(nz - 1, rows.to(0, m)))
      drawn.copy(n, bands)
      known[n] = 1
    }
  }

  private writeRows(n: number, from: number, to: number): void {
    const { sim, data, velocity } = this
    const { nz, bed, depth } = sim
    const i = n + this.first
    const usual = this.known[n] === 1 ? VELOCITY_EASE : 1
    sim.columnVelocity(i, from, to, velocity)
    for (let k = from, v = 0, at = (n * nz + from) * 4; k <= to; k++, v += 2, at += 4) {
      const c = i * nz + k
      const d = depth[c]!
      if (d > WET) {
        const ease = data[at + 1] === 0 ? 1 : usual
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
      if (!this.seen.has(n, 1)) continue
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
    const { index, rows, bands, mesh, sim: { nz } } = this
    let count = 0
    this.isListNew = false
    for (let n = 1; n < this.columns - 2; n++) {
      if (!this.seen.has(n)) continue
      rows.clear()
      rows.addAll(0, bands, n, 1)
      rows.addAll(0, bands, n + 1, 1)
      for (let m = 0; m < rows.count(0); m++) count = this.joinRows(n, Math.max(1, rows.from(0, m)), Math.min(nz - 3, rows.to(0, m)), count)
    }
    mesh.geometry.setDrawRange(0, count)
    mesh.visible = count > 0
    if (!this.isListNew) return
    index.clearUpdateRanges()
    index.addUpdateRange(0, count)
    index.needsUpdate = true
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
      this.isListNew ||= out[count] !== a
      out[count] = a; out[count + 1] = a + 1; out[count + 2] = a + nz
      out[count + 3] = a + 1; out[count + 4] = a + nz + 1; out[count + 5] = a + nz
      count += 6
    }
    return count
  }
}
