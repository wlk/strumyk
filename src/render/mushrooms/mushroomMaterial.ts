import * as THREE from 'three'
import { MUSHROOMS } from '../../config/mushrooms'
import { GROWS_OVER } from '../../world/mushrooms'
import { float } from '../glsl'
import { GLSL_DUG, GLSL_NOISE, patchMaterial } from '../shaderKit'
import { PART } from './sheets'

/** Beyond this distance they are too small to be seen, metres. */
export const SEEN_FROM = 34

/** A mushroom grows from nothing while its season comes, and shrinks away with it, in the distance and where somebody dug. */
const vertexLocal = (fading: boolean): string => /* glsl */ `
  float grown = smoothstep(aRoot.w, aRoot.w + ${GROWS_OVER}, uUp[int(aKind.x + 0.5)]);
  vec2 stands = (modelMatrix * vec4(aRoot.xyz, 1.0)).xz;
  ${fading ? `grown *= 1.0 - smoothstep(${float(SEEN_FROM * 0.75)}, ${float(SEEN_FROM)}, distance(stands, cameraPosition.xz));` : ''}
  if (aKind.z > 0.5) grown *= step(abs(dugAt(stands)), 0.01);
  transformed = aRoot.xyz + (transformed - aRoot.xyz) * grown;`

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aRoot, aSkin; attribute vec3 aColour, aKind;
varying vec4 vSkin; varying vec3 vColour; varying vec2 vKind;
uniform float uUp[${MUSHROOMS.length}];
${GLSL_DUG}`

const DEFINES = [
  ...MUSHROOMS.map((kind, n) => `#define ${kind} ${n}`),
  ...Object.entries(PART).map(([part, n]) => `#define ON_${part.toUpperCase()} ${n}`),
].join('\n')

const FRAGMENT_HEAD = /* glsl */ `
${DEFINES}
varying vec4 vSkin; varying vec3 vColour; varying vec2 vKind;
uniform float uWet, uSnow;
${GLSL_NOISE}
/** The surface with a relief of this height in metres on it. */
vec3 raised(vec3 normal, float height){
  vec3 dx = dFdx(vFromEye), dy = dFdy(vFromEye);
  vec3 a = cross(dy, normal), b = cross(normal, dx);
  float area = dot(dx, a);
  return normalize(abs(area) * normal - sign(area) * (dFdx(height) * a + dFdy(height) * b));
}
/** Round flakes scattered over the cap: 1 in the middle of one, 0 between them. */
float flakes(vec2 p, float seed, float share, vec2 size){
  float most = 0.0;
  for (int i = -1; i <= 1; i++) for (int k = -1; k <= 1; k++) {
    vec2 cell = floor(p) + vec2(i, k);
    vec2 dice = hash22(cell + seed);
    if (hash12(cell + seed * 3.0) > share) continue;
    float r = mix(size.x, size.y, dice.x);
    float ragged = 0.75 + 0.5 * vnoise(p * 5.0 + seed);
    most = max(most, 1.0 - smoothstep(r * 0.6, r, length(p - cell - 0.2 - 0.6 * dice) * ragged));
  }
  return most;
}`

const SURFACE = /* glsl */ `
  int kind = int(vKind.x + 0.5), part = int(vSkin.z + 0.5);
  float seed = vKind.y * 91.0;
  vec2 p = vSkin.xy;
  float r = length(p);
  vec2 dir = p / max(r, 0.001);
  // Fine details end where they would only flicker.
  float close = 1.0 - smoothstep(2.5, 7.0, length(vFromEye));
  vec3 color = vColour;
  float rough = 0.7, height = 0.0, thin = 0.05;

  if (part == ON_TOP) {
    float fibres = vnoise(dir * 13.0 + seed + r * 1.7);
    float cloudy = vnoise(p * 3.3 + seed);
    color *= mix(1.0, 0.8 + 0.22 * fibres + 0.2 * cloudy, 0.85);
    height = 0.0004 * vnoise(p * 17.0 + seed) * close;
    if (kind == flyAgaric) {
      float wart = flakes(p * 4.6 + seed, seed, 0.72, vec2(0.12, 0.34)) * smoothstep(1.02, 0.9, r);
      color = mix(color, vec3(0.74, 0.7, 0.58), wart);
      height += 0.0016 * wart * close;
      rough = mix(0.34, 0.85, wart);
    } else if (kind == honeyFungus) {
      float scale = flakes(p * 9.0 + seed, seed, 0.75, vec2(0.14, 0.32)) * (1.0 - smoothstep(0.35, 0.95, r));
      color = mix(color, color * 0.42, scale * 0.8);
      // Fine lines at the edge, where the gills shine through.
      color *= 1.0 - 0.22 * smoothstep(0.7, 1.0, r) * vnoise(dir * 34.0) * close;
      rough = 0.55;
    } else if (kind == velvetShank) {
      rough = 0.24; thin = 0.1;
    } else if (kind == pennyBun) {
      height += 0.0011 * vnoise(p * 6.0 + seed) * close;
      rough = 0.46;
    } else if (kind == cloudedFunnel) {
      // A bloom like that on plums.
      color = mix(color, vec3(0.27, 0.265, 0.255), 0.4 * smoothstep(0.45, 0.8, vnoise(p * 4.0 + seed * 2.0)));
      rough = 0.8;
    } else if (kind == chanterelle) {
      rough = 0.72; thin = 0.1;
    } else if (kind == morel) {
      color = vColour * (0.85 + 0.3 * cloudy);
      rough = 0.85;
    } else if (kind == elfCup) {
      color = vColour * (0.9 + 0.15 * cloudy);
      rough = 0.5; thin = 0.12;
    } else if (kind == oysterMushroom) {
      rough = 0.5;
    } else if (kind == tinderFungus) {
      float wavy = r + 0.05 * (vnoise(dir * 2.6 + seed) - 0.5) + 0.02 * (vnoise(dir * 9.0 + seed) - 0.5);
      float zones = vnoise(vec2(wavy * 11.0, seed)), lines = vnoise(vec2(wavy * 46.0, seed + 5.0));
      color = vColour * (0.22 + 1.15 * zones) * (0.7 + 0.6 * lines) * (0.8 + 0.4 * vnoise(p * 21.0));
      // Older parts are crusted and nearly black in the furrows, the youngest ring is cream-coloured with a brown line before it.
      color = mix(color, vec3(0.035, 0.031, 0.03), smoothstep(0.62, 0.86, vnoise(vec2(wavy * 17.0, seed + 9.0) + dir * 0.6)) * 0.75);
      float crust = vnoise(p * 38.0 + seed);
      color = mix(color, vec3(0.2, 0.115, 0.055) * (0.5 + 0.7 * lines), smoothstep(0.87, 0.92, wavy) * 0.75);
      color = mix(color, vec3(0.55, 0.45, 0.28) * (0.62 + 0.3 * lines + 0.3 * crust), smoothstep(0.93, 0.955, wavy));
      height = (0.0035 * zones + 0.0018 * lines + 0.0014 * crust) * close;
      rough = 0.82; thin = 0.0;
    }
    rough = mix(rough, rough * 0.55, uWet);
    color *= mix(1.0, 0.86, uWet);
  } else if (part == ON_UNDER) {
    if (kind == pennyBun || kind == tinderFungus || kind == elfCup) {
      color *= 0.8 + 0.35 * vnoise(p * 42.0) * close;
    } else {
      float many = kind == chanterelle ? 24.0 : kind == honeyFungus || kind == velvetShank ? 38.0 : 74.0;
      float wave = kind == chanterelle ? 1.6 * vnoise(p * 4.0 + seed) : 0.0;
      // As soon as a gill is thinner than a pixel only the mean of light and dark is left.
      float sharp = close * (1.0 - smoothstep(0.6, 2.2, length(fwidth(p)) / max(r, 0.05) * many));
      float gill = mix(0.5, 0.5 + 0.5 * cos(atan(p.y, p.x) * many + wave), sharp);
      color *= mix(0.45, 1.0, gill);
      height = 0.0009 * gill * sharp;
      thin = 0.12;
    }
  } else {
    float fibres = vnoise(vec2(p.x * 7.0 + seed, p.y * 2.2 + seed));
    color *= 0.78 + 0.4 * fibres;
    height = 0.0006 * fibres * close;
    if (kind == pennyBun) color = mix(color, vec3(0.7, 0.62, 0.48), 0.5 * smoothstep(0.35, 0.9, p.y) * smoothstep(0.55, 0.75, vnoise(vec2(p.x * 11.0, p.y * 26.0) + seed)));
    // Earth sticks to the foot.
    if (kind != honeyFungus && kind != velvetShank) color *= mix(vec3(0.5, 0.42, 0.34), vec3(1.0), smoothstep(0.05, 0.4, p.y + 0.15 * fibres));
  }

  sNormal = raised(gNormal, height);
  // Only a dusting: under the cover of snow nobody would see them at all, and lying trunks carry little of it too.
  float snow = part == ON_TOP ? uSnow * snowReaches(vWorldPos) * smoothstep(0.7, 1.0, gNormal.y) * smoothstep(0.5, 0.68, vnoise(vWorldPos.xz * 70.0 + seed)) * 0.85 : 0.0;
  sAlbedo = mix(color, vec3(0.83, 0.86, 0.91), snow);
  sRough = mix(rough, 0.85, snow);
  sNormal = normalize(mix(sNormal, gNormal, snow));
  sOcclusion = vSkin.w;
  // Thin flesh lets some light through.
  sGlow = sAlbedo * thin * vSkin.w;`

/** `up` is how many of each kind are up, see `EnvironmentState.mushrooms`. */
export const createMushroomMaterial = (up: THREE.IUniform<readonly number[]>): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 }), 'mushroom', {
    uniforms: { uUp: up }, vertexHead: VERTEX_HEAD, vertexLocal: vertexLocal(true),
    vertexWorld: 'vSkin = aSkin; vColour = aColour; vKind = aKind.xy;', fragmentHead: FRAGMENT_HEAD, surface: SURFACE,
  })

/** For shadows. There the camera is the sun, so nothing may depend on the distance from it. */
export const createMushroomDepthMaterial = (up: THREE.IUniform<readonly number[]>): THREE.MeshDepthMaterial =>
  patchMaterial(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), 'mushroom-depth', { uniforms: { uUp: up }, vertexHead: VERTEX_HEAD, vertexLocal: vertexLocal(false) })
