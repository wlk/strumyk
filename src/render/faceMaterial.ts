import * as THREE from 'three'
import type { Look } from '../player/look'
import { EYE } from '../player/skeleton'
import { GLSL_CLOTH, type Clothes } from './bodyMaterial'
import { CLOTH } from './bodyShape'
import { LID } from './eyeShape'
import { patchMaterial } from './shaderKit'

const number = (value: number): string => value.toFixed(5)

const TOOLS = /* glsl */ `
uniform vec3 uSkin, uHair, uEyes, uHat, uScarf;
/** Seen from between the eyes: to the side, up, and ahead from the middle of the neck. Metres. */
vec3 onFace(){ return vec3(abs(vRest.x), vRest.y - ${number(EYE.y)}, -vRest.z); }
/** The same from the middle of the eye. */
vec3 onEye(){ return onFace() - vec3(${number(EYE.x)}, 0.0, ${number(EYE.ahead)}); }
/** Softly round: 1 in the middle. */
float spot(vec2 off, float wide){ return exp(-dot(off, off) / (wide * wide)); }
/** 1 while details of this size are larger than two pixels: smaller ones would flicker. Metres. */
float near(float size){ return smoothstep(size * 0.5, size * 0.2, length(fwidth(vRest))); }
`

/** Reddened by cold air where the blood is close: cheeks, nose, ears and chin. Lips and eyebrows are painted on. */
const SKIN = /* glsl */ `
void lips(inout Cloth c, vec3 p, float close){
  float wide = p.x / 0.0255, t = min(1.0, wide), round = sqrt(1.0 - t * t);
  // The corners are as high as the middle: neither sad nor amused.
  float middle = -0.0678 + 0.0008 * cos(t * 4.4);
  float top = middle + (0.0072 - 0.0016 * line(p.x, 0.0035)) * round * (1.0 - 0.25 * t), low = middle - 0.0098 * pow(1.0 - t * t, 0.62);
  float lip = smoothstep(low - 0.0009, low + 0.0009, p.y) * smoothstep(top + 0.0009, top - 0.0009, p.y) * step(wide, 1.0);
  c.color = mix(c.color, uSkin * vec3(0.8, 0.52, 0.55), lip * 0.72);
  c.rough = mix(c.rough, 0.42, lip);
  c.height -= 0.0003 * lip * vnoise(vec2(p.x * 900.0, p.y * 120.0)) * close;
  float closed = smoothstep(1.05, 0.93, wide) * line(p.y - middle, 0.0009);
  c.color = mix(c.color, uSkin * vec3(0.17, 0.09, 0.09), closed * 0.85);
}
void brows(inout Cloth c, vec3 p, float close){
  float along = (p.x - 0.0105) / 0.0365, b = clamp(along, 0.0, 1.0);
  float middle = 0.0158 + 0.0062 * sin(b * 2.3) - 0.0035 * b;
  float thick = 0.0046 * (1.0 - 0.55 * b) * smoothstep(-0.08, 0.1, along) * smoothstep(1.06, 0.8, along);
  float hairs = mix(0.85, vnoise(vec2(p.x * 900.0 - p.y * 500.0, p.y * 300.0)) * 1.3 + 0.25, close);
  float brow = thick > 0.0002 ? smoothstep(thick, thick * 0.35, abs(p.y - middle)) * min(hairs, 1.0) : 0.0;
  c.color = mix(c.color, uHair * 1.05, brow * 0.9);
  c.rough = mix(c.rough, 0.7, brow);
}
Cloth skin(){
  vec3 p = onFace();
  Cloth c = Cloth(uSkin * (0.92 + 0.16 * cloth(38.0)), 0.56, (cloth(620.0) * 0.00016 + cloth(260.0) * 0.00016) * near(0.0026));
  float front = smoothstep(0.045, 0.07, p.z);
  float red = 0.5 * front * spot(p.xy - vec2(0.043, -0.03), 0.02) + 0.55 * spot(p.xy + vec2(0.0, 0.034), 0.016) * smoothstep(0.1, 0.112, p.z)
    + 0.22 * front * spot(p.xy + vec2(0.0, 0.098), 0.014) + 0.5 * smoothstep(0.066, 0.074, p.x) * smoothstep(0.035, 0.02, p.z) * smoothstep(-0.055, -0.04, p.y);
  c.color = mix(c.color, uSkin * vec3(0.96, 0.62, 0.6), min(red, 1.0));
  // Thin and darker around the eyes.
  c.color = mix(c.color, uSkin * vec3(0.76, 0.64, 0.65), 0.3 * front * spot(vec2((p.x - 0.03) / 1.5, p.y + 0.004), 0.0115));
  c.rough = mix(c.rough, 0.46, front * spot(p.xy, 0.03));
  // How large a pixel is can only be asked outside of a branch that its neighbours may not take.
  float close = near(0.0013);
  if (p.z > 0.06) { lips(c, p, close); brows(c, p, close); }
  return c;
}
/** Lids are skin with a dark line of lashes along the edge. */
Cloth lid(){
  vec3 e = onEye();
  float up = atan(e.y * ${number(Math.cos(LID.askew))} - e.x * ${number(Math.sin(LID.askew))}, e.z);
  bool upper = up > 0.0;
  float off = upper ? up - ${number(LID.upper.edge)} : ${number(LID.lower.edge)} - up;
  Cloth c = Cloth(uSkin * vec3(0.92, 0.82, 0.82), 0.5, 0.0);
  float lashes = upper ? 0.85 * smoothstep(0.1, 0.02, off) : 0.2 * smoothstep(0.08, 0.0, off);
  bool inside = length(e) < ${number(LID.r - 0.0006)};
  c.color = inside ? (upper ? uHair * 0.7 : uSkin * vec3(0.8, 0.6, 0.62)) : mix(c.color, uHair * 0.8, lashes);
  return c;
}`

/** Wet and smooth. The iris is darker at its rim and has threads that run to the middle. */
const EYES = /* glsl */ `
Cloth eye(){
  vec3 e = onEye() / ${number(EYE.r)};
  float off = acos(clamp(e.z / length(e), -1.0, 1.0));
  float threads = vnoise(normalize(e.xy + 1e-5) * 11.0 + off * 1.5);
  vec3 iris = uEyes * (0.55 + 0.9 * threads) * mix(1.25, 0.45, smoothstep(0.3, 0.47, off));
  vec3 color = mix(iris, mix(vec3(0.58, 0.54, 0.5), uSkin * vec3(0.95, 0.75, 0.72), 0.3 * smoothstep(0.6, 1.3, off)), smoothstep(0.455, 0.49, off));
  return Cloth(mix(vec3(0.006), color, smoothstep(0.15, 0.18, off)), 0.1, 0.0);
}`

/** Stitches of hat and scarf: how many ribs go up around the hat, how many rows go around the scarf, and their size along the wool, metres. */
const KNIT = { ribs: 90, row: 0.0046, rib: 0.0075, rows: 108 } as const
/** Ribbed knitting: columns of small V-shaped stitches that run up the hat, and along the scarf. */
const WOOL = /* glsl */ `
/** at counts ribs and rows. size: the smaller side of a stitch, metres. */
Cloth knitted(vec3 color, vec2 at, float size){
  float rib = abs(fract(at.x) - 0.5) * 2.0;
  float row = fract(at.y + rib * 0.55);
  float close = near(size);
  float round = sqrt(max(0.0, 1.0 - rib * rib)), knot = 1.0 - abs(row - 0.5) * 2.0;
  float height = (round * 0.0011 + knot * round * 0.0005) * close + cloth(75.0) * 0.0007;
  float deep = mix(0.8, (0.5 + 0.5 * round) * (0.72 + 0.28 * knot), close);
  return Cloth(color * deep * (0.85 + 0.4 * cloth(210.0)) * 1.2, 0.95, height);
}
/** The fibres that stand out from wool catch the light where one looks along it. */
vec3 fluffy(vec3 color, vec3 n){ return color * (1.0 + 0.55 * pow(max(0.0, 1.0 - abs(dot(n, normalize(vFromEye)))), 3.0)); }
/** 0..1 around the head, with the ends of the knitting at the back. */
float around(){ return atan(vRest.x, -vRest.z) / 6.28319; }
Cloth hat(){
  // The ribs meet at the top, and the rows are counted along the wool: down the sides, and then level toward the middle.
  float out_ = max(length(vRest.xz), 0.0001), down = atan(out_, vRest.y - ${number(EYE.y + 0.045)}) * 0.098;
  return knitted(uHat, vec2(around() * ${KNIT.ribs}.0, (down + 0.2 * vRest.z * smoothstep(0.05, 0.09, out_)) / ${number(KNIT.row)}), min(${number(KNIT.row)}, out_ * ${number((2 * Math.PI) / KNIT.ribs)}));
}
Cloth scarf(){ return knitted(uScarf, vec2((vRest.y - 0.25 * vRest.z) / ${number(KNIT.rib)}, around() * ${KNIT.rows}.0), 0.0058); }`

const HAIR = /* glsl */ `
Cloth hair(){
  float strands = vnoise(vec2((vRest.x + vRest.z * 0.9) * 1500.0, vRest.y * 45.0)) * 0.6 + vnoise(vec2((vRest.x - vRest.z) * 700.0, vRest.y * 30.0)) * 0.4;
  float close = near(0.0016);
  return Cloth(uHair * mix(1.0, 0.55 + 0.9 * strands, max(close, 0.4)), 0.52, strands * 0.0007 * close);
}`

/** What others see of a walker above the collar: face, hair, hat and scarf. As with the clothes, everybody has a material of their own. */
export const createFace = (look: Look): Clothes => {
  const [skin, hair, eyes, hat, scarf] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const wear = ({ face, wool }: Look): void => { skin.set(...face.skin); hair.set(...face.hair); eyes.set(...face.eyes); hat.set(...wool.hat); scarf.set(...wool.scarf) }
  wear(look)
  const material = patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'face', {
    unshaded: true,
    uniforms: { uSkin: { value: skin }, uHair: { value: hair }, uEyes: { value: eyes }, uHat: { value: hat }, uScarf: { value: scarf } },
    vertexHead: 'attribute float aCloth, aOpen; varying vec3 vRest; varying float vCloth, vOpen; varying vec4 vDetail;',
    vertexLocal: 'vRest = position; vCloth = aCloth; vOpen = aOpen; vDetail = vec4(0.0);',
    fragmentHead: `${GLSL_CLOTH}${TOOLS}${SKIN}${EYES}${WOOL}${HAIR}`,
    surface: /* glsl */ `
      Cloth c;
      if (vCloth < ${CLOTH.skin}.5) c = skin();
      else if (vCloth < ${CLOTH.hat}.5) c = hat();
      else if (vCloth < ${CLOTH.hair}.5) c = hair();
      else if (vCloth < ${CLOTH.scarf}.5) c = scarf();
      else if (vCloth < ${CLOTH.eyes}.5) c = eye();
      else c = lid();
      bool wool = (vCloth > ${CLOTH.skin}.5 && vCloth < ${CLOTH.hat}.5) || (vCloth > ${CLOTH.hair}.5 && vCloth < ${CLOTH.scarf}.5);
      bool isEye = vCloth > ${CLOTH.scarf}.5 && vCloth < ${CLOTH.eyes}.5;
      sNormal = relief(gNormal, c.height);
      float open = smoothstep(0.1, 0.95, vOpen);
      // Brows and lids keep the light of the sky away from the upper half of an eye.
      sOcclusion = isEye ? mix(1.0, 0.4, smoothstep(-0.1, 0.45, gNormal.y)) : mix(wool ? 0.25 : 0.45, 1.0, open);
      // Skin is never quite dark in its folds: light comes through it.
      sAlbedo = (wool ? fluffy(c.color, gNormal) : c.color) * mix(wool ? vec3(0.55) : vec3(0.85, 0.66, 0.62), vec3(1.0), open);
      sRough = c.rough;
      // Wool and hair get darker in the rain, a face gets shiny.
      sAlbedo *= wool || abs(vCloth - ${CLOTH.hair}.0) < 0.5 ? mix(1.0, 0.7, uWet) : 1.0;
      sRough *= isEye ? 1.0 : mix(1.0, 0.72, uWet);`,
  })
  return { material, wear }
}
