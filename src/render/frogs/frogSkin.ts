import * as THREE from 'three'
import { GLSL_NOISE, patchMaterial } from '../shaderKit'
import { EYE, LOOK_CODE, REGION } from './frogBody'

const fixed = (v: number): string => v.toFixed(5)

/*
 * Places are those of the stretched body, metres: x from -0.031 at the end of the back to 0.031 at the snout.
 * `soft` is the width of a pixel there, so that no line is thinner than what the picture can show.
 */
const HEAD = /* glsl */ `
varying vec4 vCoat, vSelf; varying vec3 vRest, vRestN; varying vec2 vKind;
${GLSL_NOISE}
float line(float off, float wide, float soft){ return 1.0 - smoothstep(wide - soft * 0.5, wide + soft, abs(off)); }
float within(float v, float from, float to, float soft){ return smoothstep(from - soft, from + soft, v) * (1.0 - smoothstep(to - soft, to + soft, v)); }
/** Dark blots of all sizes, 0..1. */
float blots(vec2 p, float soft, float much){
  float n = vnoise(p * 175.0) * 0.62 + vnoise(p * 410.0 + 17.0) * 0.38;
  return smoothstep(0.66 - 0.12 * much, 0.71 - 0.12 * much + soft * 160.0, n);
}
`

const SURFACE = /* glsl */ `
  vec3 p = vRest;
  float soft = clamp(length(fwidth(p)) * 0.7, 0.0001, 0.004);
  float aside = abs(p.z), up = normalize(vRestN).y, upper = smoothstep(-0.15, 0.4, up);
  int region = int(vKind.x + 0.5), look = int(vKind.y + 0.5);
  bool isGreen = look == ${LOOK_CODE.waterFrog};
  // Every frog has its spots in other places.
  vec2 own = vSelf.w * vec2(3.7, 8.3);
  vec3 skin = vCoat.rgb;
  // Some of the brown is left under the blue.
  if (look == ${LOOK_CODE.moorFrogBlue}) skin = mix(skin, vec3(0.15, 0.115, 0.09), upper * 0.75 * smoothstep(0.35, 0.8, vnoise(p.xz * 95.0 + own + 5.0)));
  vec3 dark = skin * (isGreen ? vec3(0.16, 0.13, 0.3) : look == ${LOOK_CODE.moorFrogBlue} ? vec3(0.5, 0.52, 0.62) : vec3(0.3, 0.28, 0.28));
  float rise = 0.0;
  sRough = 0.4;
  if (region == ${REGION.trunk}) {
    float behindEyes = 1.0 - smoothstep(0.0115, 0.0145, p.x), side = smoothstep(0.8, 0.35, abs(up));
    // Nothing on a frog has a straight edge.
    float waver = (vnoise(p.xy * 620.0 + own) - 0.5) * 0.0013, curl = vnoise(p.xz * 260.0 + own);
    skin = mix(skin, dark, blots(p.xz + own, soft, isGreen ? 0.55 + 0.45 * vSelf.z : vSelf.z) * upper * mix(0.25, 1.0, behindEyes) * (isGreen ? 0.95 : 0.8));
    // A dark arrow head between the shoulders.
    if (!isGreen) skin = mix(skin, dark, line(p.x + aside * 0.85 - 0.0088 + (curl - 0.5) * 0.004, 0.0004 + 0.0009 * vnoise(p.zx * 330.0 + own), soft) * within(aside, -1.0, 0.0062, soft) * upper * 0.65);
    // Two pale ridges along the back, and with green frogs and some brown ones a light line in the middle.
    float ridge = line(vCoat.a - 0.647, 0.05, soft * 80.0) * within(p.x, -0.025, 0.0125, 0.0015) * smoothstep(0.1, 0.5, up);
    skin = mix(skin, isGreen ? vec3(0.22, 0.155, 0.065) : skin * 1.6 + 0.025, ridge * 0.6);
    rise += smoothstep(0.17, 0.0, abs(vCoat.a - 0.647)) * within(p.x, -0.025, 0.0125, 0.002) * smoothstep(0.1, 0.5, up) * 0.0003;
    float striped = isGreen ? 1.0 : step(vSelf.w, 0.35);
    skin = mix(skin, isGreen ? vec3(0.23, 0.33, 0.09) : vCoat.rgb * 1.7 + 0.025, striped * line(p.z, 0.00055, soft) * within(p.x, -0.029, 0.026, 0.002) * smoothstep(0.2, 0.6, up) * 0.65);
    // Side of the head: dark from the snout through the eye to the shoulder, which hides the eye, and a pale lip below it.
    float back = clamp((p.x - 0.003) / 0.0135, 0.0, 1.0), front = clamp((p.x - 0.0205) / 0.009, 0.0, 1.0), jaw = clamp((p.x - 0.006) / 0.023, 0.0, 1.0);
    float mask = within(p.y + waver, mix(-0.0026, -0.0014, back), mix(-0.0006, 0.0048, back), soft + 0.0004) * within(p.x, 0.003, 0.0185, 0.0009) * smoothstep(0.95, 0.75, up);
    float stripe = line(p.y + waver * 0.7 - mix(0.0029, 0.0004, front), 0.00075, soft + 0.0002) * within(p.x, 0.0195, 0.0292, 0.0006);
    skin = mix(skin, dark * (isGreen ? 1.6 : 0.6), max(mask, stripe) * (isGreen ? 0.3 : 0.9));
    float mouth = mix(-0.0049, -0.0024, jaw);
    skin = mix(skin, skin * 0.25 + vec3(0.33, 0.285, 0.21), line(p.y + waver * 0.4 - mouth - 0.00085, 0.0006, soft) * within(p.x, 0.0045, 0.05, 0.001) * side * 0.7);
    skin *= 1.0 - 0.7 * line(p.y - mouth, 0.00015, soft) * within(p.x, 0.0075, 0.05, 0.0006) * side;
    // Ear drum and nostrils.
    float drum = length(vec2(p.x - 0.0112, p.y - 0.0007));
    skin = mix(skin, vCoat.rgb * vec3(0.72, 0.56, 0.42), (1.0 - smoothstep(0.0013, 0.0017 + soft, drum)) * side * 0.6);
    skin *= 1.0 - 0.45 * line(drum - 0.0018, 0.00018, soft) * side;
    skin *= 1.0 - 0.85 * (1.0 - smoothstep(0.00025, 0.0005 + soft, length(vec2(p.x - 0.0268, p.y - 0.0016)))) * step(0.002, aside);
  } else if (region == ${REGION.leg} || region == ${REGION.arm}) {
    // Bars across the legs: when they are folded, those of all parts lie in one line.
    float bars = sin(p.x * 800.0 + vnoise(p.xz * 260.0 + own) * 2.2);
    skin = mix(skin, dark, smoothstep(0.25, 0.5 + soft * 350.0, bars) * upper * (region == ${REGION.leg} ? 0.8 : 0.5));
  } else if (region == ${REGION.eye}) {
    vec2 e = vec2(p.x - ${fixed(EYE.at[0])}, p.y - ${fixed(EYE.at[1])}) / ${fixed(EYE.radius)};
    float w = soft / ${fixed(EYE.radius)};
    // Gold around a pupil that lies on its side; below, the mask goes on through the eye.
    vec3 iris = mix(vec3(0.24, 0.135, 0.035), vec3(0.34, 0.245, 0.095), smoothstep(0.1, 0.6, e.y)) * (0.6 + 0.8 * vnoise(e * 9.0));
    iris *= mix(1.0, isGreen ? 0.55 : 0.25, smoothstep(0.15, -0.4, e.y));
    skin = mix(vec3(0.006), iris, smoothstep(1.0 - w, 1.0 + w * 2.0, length(e / vec2(0.58, 0.4))));
    skin *= 1.0 - 0.85 * smoothstep(0.72, 0.92, length(e));
    sRough = 0.08;
  } else if (region == ${REGION.web}) skin = mix(skin, dark, 0.35 * blots(p.xz + own, soft, 0.6));
  if (region != ${REGION.eye}) {
    // Small warts, and a wet skin between them.
    float close = 1.0 - smoothstep(0.0003, 0.0009, soft);
    if (close > 0.0) {
      float warts = vnoise(p.xz * 700.0 + p.y * 300.0);
      rise += close * upper * 0.00022 * warts * warts;
      sRough += 0.16 * close * (warts - 0.4);
    }
    vec3 dx = dFdx(vFromEye), dy = dFdy(vFromEye), ax = cross(dy, gNormal), ay = cross(gNormal, dx);
    float area = dot(dx, ax);
    sNormal = normalize(abs(area) * gNormal - sign(area) * (dFdx(rise) * ax + dFdy(rise) * ay));
    skin *= vSelf.x * vec3(1.0 + 0.2 * vSelf.y, 1.0, 1.0 - 0.22 * vSelf.y);
    sRough = clamp(sRough - 0.1 * uWet, 0.2, 0.7);
  }
  sAlbedo = skin;
  sOcclusion = 0.6 + 0.4 * smoothstep(-0.9, 0.3, gNormal.y);
`

/** Wet skin with the pattern of each kind. */
export const createFrogSkin = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0, side: THREE.DoubleSide }), 'frog', {
    vertexHead: 'attribute vec4 aCoat; attribute vec2 aFur; attribute vec4 aSelf; varying vec4 vCoat, vSelf; varying vec3 vRest, vRestN; varying vec2 vKind;',
    vertexLocal: 'vCoat = aCoat; vSelf = aSelf; vRest = position; vRestN = normal; vKind = aFur;',
    fragmentHead: `uniform float uWet;\n${HEAD}`,
    surface: SURFACE,
  })
