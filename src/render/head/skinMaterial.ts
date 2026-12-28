import * as THREE from 'three'
import type { Look } from '../../player/look'
import { EYE } from '../../player/skeleton'
import { GLSL_CLOTH, type Clothes } from '../bodyMaterial'
import { patchMaterial } from '../shaderKit'
import { GLSL_FACE, number } from './faceShader'

/**
 * Light goes into skin and comes out again beside the place where it went in, red light furthest of all. So the edge between the
 * sunny and the shady side of a face is soft and reddish. The numbers tell how far each colour gets around that edge.
 */
const LIGHT = /* glsl */ `
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
#define LIT_FROM -0.2
void RE_Direct_Skin(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight){
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  const vec3 around = vec3(0.2, 0.1, 0.07);
  float facing = dot(geometryNormal, directLight.direction);
  vec3 beyond = max(saturate((facing + around) / (1.0 + around)) - saturate(facing), 0.0);
  reflectedLight.directDiffuse += beyond * directLight.color * BRDF_Lambert(material.diffuseContribution);
}
`

/** Everything is painted on the head that all have in common: x to the side, up from the eyes, ahead from the middle of the neck. Metres. */
const PAINT = /* glsl */ `
uniform vec3 uSkin, uHair;
/** How much beard, how thick the brows, how many freckles, and how old. 0..1 each. */
uniform vec4 uFace;
/** Spots and moles are somewhere else on everybody. */
uniform float uSeed;
varying vec4 vMarks;
varying float vHair;

float spot(vec3 off, float wide){ return exp(-dot(off, off) / (wide * wide)); }
float mottled(float fine){ vec3 p = vRest * fine + uSeed * 17.0; return vnoise(p.xy) * 0.5 + vnoise(p.zy + 7.3) * 0.5; }

/** Where the blood is close: cheeks, nose, chin and ears, reddened by cold air. Around the eyes skin is thin and dark, on the forehead yellow. */
vec3 complexion(vec3 p, float fair, float ear){
  vec3 color = uSkin * (0.93 + 0.14 * mottled(33.0));
  float red = 0.5 * spot(p - vec3(0.036, -0.031, 0.1), 0.021) + 0.62 * spot(p - vec3(0.0, -0.038, 0.127), 0.0145) + 0.24 * spot(p - vec3(0.0, -0.099, 0.108), 0.014)
    + 0.3 * spot(p - vec3(0.014, -0.043, 0.115), 0.0075) + 0.55 * ear;
  color = mix(color, uSkin * mix(vec3(0.95, 0.76, 0.74), vec3(0.98, 0.64, 0.6), fair), min(red * (0.7 + 0.6 * mottled(70.0)), 1.0));
  color *= mix(vec3(1.0), vec3(1.03, 1.02, 0.95), 0.8 * spot(p - vec3(0.0, 0.035, 0.112), 0.03));
  float thin = exp(-pow((p.x - 0.03) / 0.0175, 2.0) - pow((p.y + 0.0035) / 0.0105, 2.0)) * smoothstep(0.07, 0.085, p.z);
  color = mix(color, uSkin * vec3(0.78, 0.66, 0.68), (0.3 + 0.25 * uFace.w) * thin);
  // Freckles on nose and cheeks, and two moles that nobody else has.
  vec2 cell = vRest.xy * 330.0 + uSeed * 9.0, middle = hash22(floor(cell)) * 0.6 + 0.2;
  float freckle = hash12(floor(cell) + 5.0), size = 0.12 + 0.24 * fract(freckle * 7.0);
  float freckles = smoothstep(size, size * 0.4, length(fract(cell) - middle)) * step(0.45, freckle) * smoothstep(0.05, 0.022, length(vec2(p.x * 0.8, p.y + 0.024))) * step(0.07, p.z);
  color = mix(color, uSkin * vec3(0.68, 0.48, 0.36), 0.75 * freckles * uFace.z);
  for (int i = 0; i < 2; i++) {
    vec2 at = (hash22(vec2(uSeed * 31.0, float(i) * 3.7)) - 0.5) * vec2(0.095, 0.1) - vec2(0.0, 0.045);
    color = mix(color, uSkin * vec3(0.34, 0.25, 0.22), 0.6 * smoothstep(0.0011, 0.0004, length(vec2(vRest.x, p.y) - at)) * step(0.05, p.z));
  }
  return color;
}

/** mm: how far inside of the lips. The lower one is lighter, and both have fine wrinkles that run up and down. */
void lips(inout Cloth c, vec3 p, float mm, float fair, float close){
  float lip = smoothstep(-1.0, 0.7, mm), lower = smoothstep(-0.0705, -0.073, p.y);
  vec3 upperOne = mix(vec3(0.72, 0.58, 0.6), vec3(0.8, 0.47, 0.47), fair), lowerOne = mix(vec3(1.0, 0.74, 0.76), vec3(0.88, 0.53, 0.52), fair);
  c.color = mix(c.color, uSkin * mix(upperOne, lowerOne, lower) * (0.88 + 0.24 * mottled(150.0)), 0.78 * lip);
  c.rough = mix(c.rough, 0.4, lip);
  c.height -= 0.00028 * lip * vnoise(vec2(vRest.x * 1000.0, p.y * 130.0)) * close;
}

/** Single hairs that stand up beside the nose and lie down toward the temple. */
void brows(inout Cloth c, vec3 p, float close){
  float along = (p.x - 0.0095) / 0.037, b = clamp(along, 0.0, 1.0);
  float middle = 0.0158 - 0.0014 * uFace.y + (0.0048 - 0.0022 * uFace.y) * sin(3.14159 * pow(b, 1.35));
  float thick = mix(0.0034, 0.006, uFace.y) * (1.0 - 0.6 * b * b) * smoothstep(-0.1, 0.16, along) * smoothstep(1.1, 0.75, along);
  float within = thick > 0.0002 ? smoothstep(1.2, 0.2, abs(p.y - middle) / thick) * step(0.07, p.z) : 0.0;
  vec2 way = normalize(mix(vec2(0.5, 1.0), vec2(1.0, -0.1), smoothstep(0.0, 0.45, b)));
  float hairs = vnoise(vec2(dot(p.xy, vec2(-way.y, way.x)) * 1300.0, dot(p.xy, way) * 170.0 + uSeed));
  float brow = within * mix(0.8, smoothstep(0.22, 0.55, hairs * 0.7 + within * 0.4), close);
  c.color = mix(c.color, uHair * 0.8, brow * (0.7 + 0.2 * uFace.y));
  c.rough = mix(c.rough, 0.68, brow);
  c.height += 0.0004 * brow * hairs * close;
}

/** On jaw, chin and upper lip: from the blue shadow of the morning to a short beard. */
void beard(inout Cloth c, vec3 p, float mm, float fair, float close){
  float full = smoothstep(0.55, 1.0, uFace.x);
  float top = mix(mix(-0.034, -0.053, smoothstep(0.025, 0.06, p.z)), -0.0435, smoothstep(0.092, 0.118, p.z)) + 0.011 * (mottled(75.0) - 0.5);
  float grows = smoothstep(0.009, -0.012, p.y - top) * smoothstep(-0.146, -0.118, p.y + 0.25 * min(p.z - 0.055, 0.0)) * smoothstep(-0.004, 0.02, p.z);
  // It is thickest on chin and lip, and hardly grows beside the tuft below the lower lip. On the lips there is none.
  grows *= mix(0.72, 1.0, smoothstep(0.036, 0.022, p.x)) * smoothstep(0.6, -0.6, mm);
  grows *= 1.0 - 0.6 * exp(-pow((p.x - 0.013) / 0.0055, 2.0) - pow((p.y + 0.086) / 0.005, 2.0));
  float some = grows * uFace.x;
  // Counted around the jaw, so that hairs hang down everywhere.
  float around = atan(vRest.x, 0.012 - vRest.z);
  float bristles = vnoise(vec2(around * 105.0, vRest.y * mix(1300.0, 210.0, full))) * 0.6 + vnoise(vec2(around * 47.0 + 3.0, vRest.y * mix(900.0, 90.0, full))) * 0.4;
  c.color = mix(c.color, c.color * mix(vec3(0.74), vec3(0.62, 0.66, 0.7), fair), min(some * 1.4, 0.7));
  float covered = some * mix(mix(0.22, 0.62, full), smoothstep(0.86 - 0.5 * full, 1.1 - 0.35 * full, bristles + some * 0.45), close) * (1.0 + 0.7 * full);
  // Between short bristles skin shows through: grey ones would look like powder.
  c.color = mix(c.color, uHair * (0.65 + 0.7 * bristles) * mix(0.6, 1.0, full), min(covered, 0.94));
  c.rough = mix(c.rough, 0.7, some);
  c.height += 0.0007 * some * bristles * close;
}

/** Hair as a hat leaves it free. It lies in strands that hang down. */
void hair(inout Cloth c, float close){
  float strands = vnoise(vec2((vRest.x + vRest.z * 0.9) * 1700.0, vRest.y * 110.0)) * 0.65 + vnoise(vec2((vRest.x - vRest.z) * 900.0, vRest.y * 70.0)) * 0.35;
  float covered = smoothstep(0.08, 0.62, vHair + (strands - 0.5) * 0.5 * smoothstep(0.0, 0.2, vHair));
  c.color = mix(c.color, uHair * mix(1.0, 0.5 + strands, max(close, 0.4)), covered);
  c.rough = mix(c.rough, 0.5, covered);
  c.height += covered * strands * 0.0008 * close;
}

/** mm: how far outside of the edge of the lids. Lashes make a dark line of it; inside the edge is wet and red. */
void lids(inout Cloth c, vec3 p, float mm){
  vec2 e = p.xy - vec2(${number(EYE.x)}, 0.0);
  float upper = smoothstep(-0.0024, -0.0004, e.y - e.x * 0.09);
  c.color = mix(c.color, uSkin * vec3(0.84, 0.56, 0.54) * mix(1.0, 0.45, upper), smoothstep(0.1, -0.5, mm));
  float lashes = mix(0.4 * smoothstep(0.9, 0.0, mm), 0.92 * smoothstep(1.5, 0.35, mm), upper) * smoothstep(-0.9, -0.2, mm);
  c.color = mix(c.color, uHair * 0.45, lashes * smoothstep(0.0165, 0.021, p.x));
  c.rough = mix(c.rough, 0.42, smoothstep(5.0, 0.0, mm));
}
Cloth skin(){
  vec3 p = onFace();
  // How large a pixel is can only be asked outside of a branch that its neighbours may not take.
  float close = near(0.0013), pores = near(0.0026);
  float fair = smoothstep(0.07, 0.34, dot(uSkin, vec3(0.3, 0.6, 0.1)));
  float edge = vMarks.x * 25.5 - 12.8, lip = vMarks.y * 25.5 - 12.8, ear = smoothstep(0.2, 0.7, vMarks.w);
  // The middle of a face shines a little more than its sides.
  float oily = spot(p - vec3(0.0, 0.0, 0.112), 0.045);
  Cloth c = Cloth(complexion(p, fair, ear), 0.58 - 0.1 * oily, (mottled(640.0) * 0.00015 + mottled(270.0) * 0.00017) * pores);
  // Folds that laughing leaves beside the eyes.
  vec2 corner = p.xy - vec2(0.0435, 0.0);
  float far = length(corner);
  c.height -= 0.0003 * uFace.w * smoothstep(0.45, 0.9, vnoise(vec2(atan(corner.y, corner.x) * 5.0 + uSeed, far * 30.0))) * smoothstep(0.004, 0.009, far) * smoothstep(0.02, 0.01, far) * smoothstep(0.0, 0.003, corner.x) * pores;
  beard(c, p, lip, fair, close);
  lips(c, p, lip, fair, close);
  brows(c, p, close);
  lids(c, p, edge);
  hair(c, near(0.0016));
  return c;
}
`

/** Skin with all that grows on it. Everybody has a material of their own, the program is the same for all. */
export const createSkin = (look: Look, hood: THREE.IUniform<number>): Clothes => {
  const [skin, hair, face, seed] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector4(), { value: 0 }]
  const wear = ({ face: next }: Look): void => {
    skin.set(...next.skin)
    hair.set(...next.hair)
    face.set(next.beard, next.brows, next.freckles, next.age)
    seed.value = next.seed
  }
  wear(look)
  const material = patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'skin', {
    unshaded: true,
    uniforms: { uSkin: { value: skin }, uHair: { value: hair }, uFace: { value: face }, uSeed: seed, uHood: hood },
    vertexHead: 'attribute vec3 aRest; attribute vec4 aMarks; attribute float aHair; varying vec3 vRest; varying vec4 vMarks; varying float vHair;',
    vertexLocal: 'vRest = aRest; vMarks = aMarks; vHair = aHair;',
    fragmentHead: `${LIGHT}${GLSL_CLOTH}${GLSL_FACE}${PAINT}`,
    surface: /* glsl */ `
      Cloth c = skin();
      sNormal = relief(gNormal, c.height);
      // What looks down sees the chest and the scarf instead of the sky.
      float open = smoothstep(0.0, 0.92, vMarks.z) * worn(onFace()) * mix(1.0, 0.62, smoothstep(0.0, -0.8, gNormal.y));
      sOcclusion = mix(0.28, 1.0, open);
      // Skin is never quite dark in its folds: red light comes through it.
      sAlbedo = c.color * mix(vec3(0.95, 0.74, 0.68), vec3(1.0), open);
      sRough = c.rough * mix(1.0, 0.7, uWet);`,
  })
  return { material, wear }
}
