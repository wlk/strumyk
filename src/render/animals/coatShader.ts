import * as THREE from 'three'
import { float } from '../glsl'
import { GLSL_NOISE, patchMaterial } from '../shaderKit'

/** From here on fur is too fine to be seen, metres. */
export const FUR_UNTIL = 11

/** Noise around a body that is long along the hair, 0..1. */
const STRANDS = /* glsl */ `
float strands(vec3 p, vec3 n, float along){
  vec3 w = pow(abs(n), vec3(3.0)); w /= w.x + w.y + w.z;
  return w.z * vnoise(vec2(p.x * along + 3.1, p.y)) + w.y * vnoise(vec2(p.x * along, p.z + 9.7)) + w.x * vnoise(vec2(p.y * along + 5.3, p.z));
}
`

const SURFACE = /* glsl */ `
  float far = length(vFromEye), fine = 1.0 - smoothstep(4.0, 14.0, far);
  float gloss = max(0.0, vCoat.a);
  bool isSpiny = vCoat.a < -0.5;
  vec3 rn = normalize(vRestN);
  sAlbedo = vCoat.rgb;
  sRough = mix(0.88, 0.2, gloss);
  if (vFur.x > 0.0) {
    float strand = strands(vRest * vFur.y, rn, isSpiny ? 0.22 : 0.3);
    float clump = strands(vRest * vFur.y * 0.16, rn, 0.45) - 0.5;
    // Every hair has its own length; those that end below this layer leave a hole.
    if (vLayer > 0.0) sAlpha = smoothstep(-0.12, 0.12, (strand - 0.5) * 1.5 + 0.62 + clump * 0.5 + 0.22 * (1.0 - smoothstep(0.004, 0.018, vFur.x)) - vLayer * 1.05);
    if (sAlpha < 0.05) discard;
    if (isSpiny) {
      // Every spine: dark at the root, pale, a dark ring, pale tip.
      float bands = mix(0.35, 1.25, smoothstep(0.1, 0.35, vLayer)) * (1.0 - 0.78 * smoothstep(0.52, 0.66, vLayer) * (1.0 - smoothstep(0.8, 0.94, vLayer)));
      sAlbedo *= mix(0.45 + 0.9 * strand, bands * (0.7 + 0.6 * strand), vNear);
    } else {
      sAlbedo *= 1.0 + ((strand - 0.5) * 0.75 * fine + clump * 0.35);
      // Little light gets down between the hairs, tips are bleached.
      sAlbedo *= mix(1.0, mix(0.5, 1.18, vLayer), vNear * smoothstep(0.0, 0.03, vFur.x));
    }
    sOcclusion = mix(1.0, 0.35 + 0.65 * vLayer, vNear * smoothstep(0.0, 0.02, vFur.x));
  } else if (vFur.x < -0.9) {
    // Flight feathers: a pale shaft in the middle, a shadow where the next one lies over it.
    float at = fract(-vFur.x - 1.0), width = clamp(fwidth(vFur.x), 0.0, 0.5);
    float edge = smoothstep(0.0, 0.16 + width, at) * (0.8 + 0.2 * smoothstep(1.0, 0.9 - width, at));
    float shaft = (1.0 - smoothstep(0.02, 0.05 + width, abs(at - 0.42))) * (1.0 - smoothstep(0.1, 0.35, width));
    sAlbedo *= mix(1.0, 0.55 + 0.5 * edge, 1.0 - smoothstep(0.15, 0.45, width)) + shaft * 0.18;
  } else if (vFur.x < -0.1) {
    // Small soft feathers in rows like tiles.
    float barbs = strands(vRest * vFur.y * 1.5, rn, 0.35) - 0.5, rows = strands(vRest * vFur.y * 0.35, rn, 1.0) - 0.5;
    sAlbedo *= 1.0 + (barbs * 0.4 + rows * 0.24) * fine;
  }
  // Nobody looks like the next one: lighter or darker, redder or greyer, and mottled in other places.
  vec3 spot = vRest * vFur.y * 0.028 + vSelf.w * vec3(37.0, 71.0, 53.0);
  float mottled = (strands(spot, rn, 0.7) + 0.5 * strands(spot * 2.7, rn, 0.8)) / 1.5 - 0.5;
  vec3 own = vSelf.x * (1.0 + mottled * 1.5 * vSelf.z) * vec3(1.0 + 0.24 * vSelf.y, 1.0 - 0.02 * vSelf.y, 1.0 - 0.3 * vSelf.y);
  sAlbedo *= mix(vec3(1.0), own, 1.0 - gloss);
  // Light shines through the tips of fur and feathers along the outline.
  float rim = pow(1.0 - abs(dot(gNormal, normalize(vFromEye))), 3.0);
  sGlow = sAlbedo * rim * (0.03 + 0.22 * uSunPower) * (1.0 - gloss) * step(0.001, abs(vFur.x));
  sOcclusion *= 0.55 + 0.45 * smoothstep(-0.9, 0.3, gNormal.y);
`

/** Fur consists of `layers` around the body: the first one is the skin, each further one shows only the hairs that reach it. */
export const createCoat = (layers: number): THREE.MeshStandardMaterial => {
  const material = patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0, side: THREE.DoubleSide }), `animal${layers}`, {
    vertexHead: 'attribute vec4 aCoat; attribute vec2 aFur; attribute vec4 aSelf; varying vec4 vSelf; varying vec4 vCoat; varying vec3 vRest, vRestN; varying vec2 vFur; varying float vLayer, vNear;',
    vertexLocal: /* glsl */ `
      vCoat = aCoat; vRest = position; vRestN = normal; vFur = aFur; vSelf = aSelf;
      float hair = max(0.0, aFur.x), away = length(modelMatrix[3].xyz - cameraPosition);
      vLayer = float(gl_InstanceID) / ${float(Math.max(1, layers - 1))};
      // Without layers of fur the body is that much thicker, so nothing changes when they appear.
      vNear = ${layers > 1 ? `1.0 - smoothstep(${float(FUR_UNTIL * 0.7)}, ${float(FUR_UNTIL)}, away)` : '0.0'};
      // Hair lies back and down along the body.
      vec3 lay = vec3(-1.0, -0.45, 0.0);
      lay -= normal * dot(lay, normal);
      transformed += normal * hair * mix(0.55, 0.7 * vLayer, vNear) + lay * hair * vNear * vLayer * vLayer * (aCoat.a < 0.0 ? 0.45 : 0.85);`,
    fragmentHead: `varying vec4 vCoat, vSelf; varying vec3 vRest, vRestN; varying vec2 vFur; varying float vLayer, vNear; uniform float uSunPower;\n${GLSL_NOISE}\n${STRANDS}`,
    surface: SURFACE,
  })
  material.alphaToCoverage = layers > 1
  return material
}
