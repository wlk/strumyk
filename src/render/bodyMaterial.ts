import * as THREE from 'three'
import type { Clothing } from '../player/clothing'
import { WALKED, type Dirt } from '../player/dirt'
import type { Look } from '../player/look'
import { BODY } from '../player/skeleton'
import { CLOTH, SOLE_PLATE } from './bodyShape'
import { DOWN, GLSL_COATS, IN_FOLDS, SHIRT } from './clothShader'
import { GLOVE_HEM } from './handShape'
import { GLSL_MUD, GLSL_NOISE, patchMaterial } from './shaderKit'
import { BARE_SKIN, GLSL_SKIN_LIGHT } from './skinShader'

const number = (value: number): string => value.toFixed(4)

/** What tells the parts of one mesh from each other. */
export const GLSL_PARTS = 'varying float vCloth, vOpen; varying vec4 vDetail;'
/** What all parts of a body share. Patterns are drawn on the place in the upright body, `vRest`, and so stick to it. */
export const GLSL_CLOTH = /* glsl */ `
varying vec3 vRest;
uniform float uWet;
${GLSL_MUD}${GLSL_NOISE}
float cloth(float fine){ return vnoise(vRest.xy * fine) * 0.5 + vnoise(vRest.zy * fine + 7.3) * 0.5; }
/** A soft line where d is 0, as wide as given. Metres. */
float line(float d, float wide){ return exp(-d * d / (wide * wide)); }
/** The same, but interrupted like a thread that goes in and out of the cloth. */
float stitches(float d, float along, float each){ return line(d, 0.0008) * smoothstep(0.2, 0.35, abs(fract(along / each) - 0.5) * 2.0); }
/** Light on a relief whose height is h metres. */
vec3 relief(vec3 n, float h){
  vec3 qx = dFdx(vFromEye), qy = dFdy(vFromEye);
  vec3 rx = cross(qy, n), ry = cross(n, qx);
  float det = dot(qx, rx);
  return normalize(abs(det) * n - sign(det) * (dFdx(h) * rx + dFdy(h) * ry));
}
struct Cloth { vec3 color; float rough; float height; };
`

/** Crumpled, lighter where it is worn, with a hemmed cuff that closes with a press stud. */
const JACKET = /* glsl */ `
Cloth jacket(float worn){
  Cloth c = coat(worn);
  float cuff = vRest.y - ${number(BODY.wrist + 0.012)};
  bool sleeve = abs(vRest.x) > 0.115 && vRest.y < ${number(BODY.shoulder.y - 0.1)};
  if (sleeve) {
    float around = atan(vRest.z, abs(vRest.x) - ${number(BODY.shoulder.x)}) * 0.045;
    float thread = stitches(cuff - 0.0265, around, 0.0042) + stitches(cuff - 0.0045, around, 0.0042);
    c.height -= 0.0012 * line(cuff - 0.0305, 0.0012) + 0.0004 * thread;
    c.color = mix(c.color, vec3(0.2, 0.19, 0.13), min(thread, 1.0) * 0.6);
    // The stud is on the outside of the wrist.
    float stud = length(vec2(cuff - 0.0155, vRest.z + 0.006)) * step(${number(BODY.shoulder.x)}, abs(vRest.x));
    float isStud = smoothstep(0.0058, 0.0052, stud) * step(${number(BODY.shoulder.x)}, abs(vRest.x));
    c.height += 0.0011 * isStud - 0.0005 * smoothstep(0.0034, 0.003, stud) * isStud;
    c.color = mix(c.color, vec3(0.16, 0.13, 0.09), isStud);
    c.rough = mix(c.rough, 0.38, isStud);
  } else if (vRest.z < 0.0) {
    // A flap with a seam on each side covers the zip.
    float seams = stitches(vRest.x + 0.02, vRest.y, 0.0045) + stitches(vRest.x - 0.021, vRest.y, 0.0045);
    c.height += 0.0016 * smoothstep(0.024, 0.0225, abs(vRest.x)) - 0.0004 * seams;
    c.color = mix(c.color, vec3(0.2, 0.19, 0.13), min(seams, 1.0) * 0.5);
  }
  return c;
}`

/** The cloth of the jacket, sewn from two sides and a strip between them. The edge around the face is turned in twice, with a cord inside. */
const HOOD = /* glsl */ `
uniform float uScarfOn;
Cloth hood(float worn){
  float edge = vDetail.x;
  Cloth c = coat(worn);
  // The down in it is drawn, not a part of the shape.
  if (uCoat.y > 0.5) c.height += 0.0075 * quilt().x * smoothstep(0.012, 0.03, edge);
  float seam = abs(vRest.x) - 0.041;
  float thread = stitches(edge - 0.0175, vRest.y - vRest.z + abs(vRest.x), 0.0042) + stitches(seam - 0.0045, vRest.y - vRest.z, 0.0042);
  c.height -= 0.0011 * line(seam, 0.0011) + 0.0009 * line(edge - 0.0195, 0.0012) + 0.0004 * thread;
  c.color = mix(c.color, vec3(0.2, 0.19, 0.13), min(thread, 1.0) * 0.55);
  return c;
}`

/**
 * Mud on boots (x) and trousers (y), and how high the cloth is wet (z, metres), as in `Dirt`. A pattern of 0..1 and a little more
 * near the ground tells where mud sticks first: `mudFrom(share)` is how much of the pattern it takes at least.
 */
const DIRT = /* glsl */ `
uniform vec3 uDirt;
float mudFrom(float share){ return share < 0.35 ? mix(1.6, 0.5, share / 0.35) : mix(0.5, 0.34, (share - 0.35) / 0.65); }
`

/** Heavy cotton trousers with a seam down the outside, muddy from the knees downward. */
const TROUSERS = /* glsl */ `
uniform vec3 uTrousers;
/** 1 in summer: thinner cotton that the sun has bleached. */
uniform float uLight;
Cloth trousers(float worn){
  float crumpled = cloth(46.0), twill = sin((vRest.y + (abs(vRest.x) + vRest.z) * 0.9) * 1500.0);
  vec3 dyed = uTrousers * mix(1.0, 1.35, uLight) + 0.03 * uLight;
  Cloth c = Cloth(mix(dyed * ${number(IN_FOLDS)}, dyed, worn * 0.75 + crumpled * 0.25), 0.94, crumpled * 0.0022 + cloth(130.0) * 0.0007);
  float near = smoothstep(0.0016, 0.0006, length(fwidth(vRest)));
  c.color *= 1.0 + 0.1 * twill * near;
  float seam = line(vRest.z - 0.004, 0.0016) * step(${number(BODY.hip.x)}, abs(vRest.x));
  c.height -= 0.0011 * seam;
  c.color *= 1.0 - 0.3 * seam;
  // Splashes: the more of them, the higher they got.
  float low = smoothstep(0.62 + 0.2 * uDirt.y, 0.36, vRest.y), least = mudFrom(uDirt.y);
  float mud = smoothstep(least, least + 0.26, cloth(14.0) * 0.8 + cloth(70.0) * 0.2 + 0.34 * low);
  c.color = mix(c.color, MUD_COLOR * 0.9 * (0.8 + 0.4 * cloth(90.0)), mud * 0.75);
  c.height += mud * cloth(110.0) * 0.0006;
  return c;
}`

/**
 * Rubber: smooth and a little shiny where no mud sticks. That is thick around the sole and only in patches on top of the foot:
 * a foot that was all mud looked like the end of a stump among the leaves. Only whoever comes out of deep mud has it up to the ankles.
 */
const BOOTS = /* glsl */ `
Cloth boots(float worn){
  Cloth c = Cloth(mix(vec3(0.026, 0.042, 0.028), vec3(0.05, 0.07, 0.047), worn), 0.4, cloth(38.0) * 0.0009);
  c.color = mix(c.color, vec3(0.017), smoothstep(${number(SOLE_PLATE.top + 0.002)}, ${number(SOLE_PLATE.top - 0.002)}, vRest.y));
  c.height -= 0.0009 * line(vRest.y - ${number(SOLE_PLATE.top + 0.007)}, 0.0012) + 0.0008 * line(vRest.y - 0.338, 0.0011);
  float least = mudFrom(uDirt.x), deep = smoothstep(0.35, 1.0, uDirt.x);
  float mud = smoothstep(least, least + 0.24, cloth(21.0) * 0.75 + cloth(85.0) * 0.25 + 0.5 * smoothstep(0.065, 0.02, vRest.y) + 0.7 * deep * smoothstep(0.23, 0.08, vRest.y));
  c.color = mix(c.color, MUD_COLOR * (0.75 + 0.5 * cloth(120.0)), mud * 0.88);
  c.height += mud * (0.0006 + cloth(95.0) * 0.0009);
  c.rough = mix(c.rough, 0.93, mud);
  return c;
}`

/**
 * Work gloves of goatskin: tan where they are worn, dark and smooth where they are handled, with earth on the fingertips. Leather
 * shows its age in three sizes: patches of colour, wrinkles across the fingers, and grain, which only close eyes see. A knitted
 * cuff goes on into the sleeve.
 */
const GLOVES = /* glsl */ `
/** Welt of a seam with the thread beside it: x is its height in metres, y is 0..1 where the thread is. */
vec2 sewn(float d, float along, float close){
  return vec2(0.0008 * line(d, 0.0011) - 0.0004 * line(abs(d) - 0.0022, 0.0009), stitches(d - 0.0024, along, 0.0034) * close);
}
Cloth knitted(float around, float down, float close){
  float ribs = sin(around * 38.0), loops = sin(down * 2600.0 + ribs);
  float open = 0.5 + 0.5 * ribs * close;
  return Cloth(vec3(0.052, 0.05, 0.043) * (0.45 + 0.65 * open + 0.12 * loops * close) * (0.8 + 0.4 * cloth(60.0)), 0.96, (open + 0.12 * loops * close) * 0.0009);
}
Cloth gloves(float worn){
  float along = vDetail.x, aside = vDetail.w, down = ${number(BODY.wrist)} - vRest.y, x = abs(vRest.x) - ${number(BODY.shoulder.x)};
  float pixel = length(fwidth(vRest)), close = smoothstep(0.0019, 0.0007, pixel), middling = smoothstep(0.0032, 0.0012, pixel);
  if (down < ${number(-GLOVE_HEM)}) return knitted(atan(vRest.z * 0.84, x), down, close);
  float patches = cloth(34.0), wrinkled = cloth(105.0), grain = cloth(430.0) * close + 0.5 * (1.0 - close);
  float finger = smoothstep(0.002, 0.01, along), back = smoothstep(-0.0045, 0.0045, aside);
  Cloth c = Cloth(mix(vec3(0.13, 0.086, 0.045), vec3(0.32, 0.232, 0.128), worn * 0.45 + patches * 0.55), 0.74, wrinkled * 0.0007 + grain * 0.0002);
  c.color *= 0.9 + 0.2 * grain;

  // Wrinkles run across a finger. On the back they are fine and the leather over the bone is rubbed pale, inside they are deep and few.
  float across = vRest.z * 95.0 + vRest.x * 70.0;
  float fine = 1.0 - abs(vnoise(vec2(along * 620.0, across)) * 2.0 - 1.0);
  float shifted = along + (vnoise(vec2(along * 90.0, across * 1.7)) - 0.5) * 0.0055;
  for (int i = 0; i < 2; i++) {
    float joint = i == 0 ? vDetail.y : vDetail.z;
    float near = line(along - joint, 0.0085) * finger * middling;
    c.height -= 0.00055 * near * fine * fine * (0.35 + 0.65 * back);
    c.color *= 1.0 + near * (back * 0.16 - 0.24 * fine * fine * fine);
    float d = shifted - joint;
    float folds = max(line(d, 0.0012), max(0.7 * line(d - 0.0052, 0.0009), 0.6 * line(d + 0.0049, 0.0009))) * finger * (1.0 - back) * (0.45 + 0.8 * wrinkled) * middling;
    c.height -= 0.0009 * folds;
    c.color *= 1.0 - 0.42 * min(folds, 1.0);
  }
  // Loose leather over the hand itself.
  float ridge = 1.0 - abs(vnoise(vec2(vRest.y * 210.0 + vRest.z * 60.0, vRest.z * 60.0 + x * 70.0)) * 2.0 - 1.0);
  float creased = ridge * ridge * ridge * smoothstep(0.35, 0.7, patches) * (1.0 - finger) * middling;
  c.height -= 0.0008 * creased;
  c.color *= 1.0 - 0.16 * creased;

  // Seams: down the sides of the fingers, three tucks on the back, and the hem.
  vec2 side = sewn(aside - 0.0052, along, close) * smoothstep(0.008, 0.02, along);
  float onBack = smoothstep(0.004, 0.009, x) * smoothstep(0.036, 0.044, down) * smoothstep(0.088, 0.078, down);
  float spread = 0.72 + 0.28 * smoothstep(0.03, 0.09, down);
  vec2 tucks = (sewn(vRest.z + 0.0205 * spread, down, close) + sewn(vRest.z, down, close) + sewn(vRest.z - 0.021 * spread, down, close)) * onBack;
  float around = atan(vRest.z * 0.84, x) * 0.027;
  float hem = stitches(down - ${number(-GLOVE_HEM + 0.0045)}, around, 0.0034) * close;
  c.height += side.x + tucks.x - 0.0005 * hem;
  float thread = min(side.y + tucks.y + hem, 1.0);

  // What hands take hold with gets dark and smooth, and earth stays on the fingertips and in the wrinkles.
  float inside = smoothstep(0.004, -0.009, x) * (1.0 - finger) + (1.0 - back) * finger;
  float tip = smoothstep(vDetail.z - 0.004, vDetail.z + 0.012, along) * finger;
  float handled = clamp(inside * 0.6 + tip * 0.45 + (patches - 0.5) * 0.9, 0.0, 1.0);
  c.color = mix(c.color, c.color * vec3(0.42, 0.37, 0.33), handled * 0.8);
  c.rough = mix(c.rough, 0.54, handled);
  float earth = smoothstep(0.6, 0.85, (1.0 - patches) * 0.5 + wrinkled * 0.3 + tip * 0.32 + inside * 0.1);
  c.color = mix(c.color, vec3(0.06, 0.042, 0.028), earth * 0.7);
  c.rough = mix(c.rough, 0.95, earth);
  c.color = mix(c.color, vec3(0.42, 0.36, 0.25) * (1.0 - 0.5 * earth), thread * 0.7);
  return c;
}`

const STRAPS = /* glsl */ `
Cloth straps(){
  float woven = sin(vRest.y * 1900.0);
  return Cloth(vec3(0.03, 0.028, 0.026) * (0.9 + 0.3 * woven), 0.86, woven * 0.00025);
}`

/** The backpack is of waxed cotton in any weather. */
const PACK = /* glsl */ `
Cloth pack(float worn){ return Cloth(mix(uJacket * ${number(IN_FOLDS)}, uJacket, worn * 0.7 + cloth(52.0) * 0.3), 0.7, cloth(52.0) * 0.0017 + cloth(150.0) * 0.0005); }`

/** The material of a part of a walker, and a way to give it the colours of a look and what the clothes are made of. */
export interface Clothes { readonly material: THREE.MeshStandardMaterial; readonly wear: (look: Look, clothing: Clothing) => void }
/** Clothes that get dirty and wet. */
export interface WornClothes extends Clothes { readonly dirty: (dirt: Dirt) => void }

/**
 * Everything below the neck: jackets, shirt, trousers, rubber boots, gloves and bare arms. All patterns stick to the upright shape.
 * Every walker has a material of their own: the colours are theirs. The program is the same for all and for every weather, so nobody
 * has to wait for a shader when the season changes.
 */
export const createClothes = (): WornClothes => {
  const [jacket, trousers, skin, coat, light, scarfOn] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector2(), { value: 0 }, { value: 0 }]
  const dirt = new THREE.Vector3(WALKED.boots, WALKED.trousers, WALKED.soaked)
  const material = patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'body', {
    unshaded: true,
    uniforms: { uJacket: { value: jacket }, uTrousers: { value: trousers }, uSkin: { value: skin }, uCoat: { value: coat }, uLight: light, uScarfOn: scarfOn, uDirt: { value: dirt } },
    vertexHead: 'attribute float aCloth, aOpen; attribute vec4 aDetail; varying vec3 vRest; varying float vCloth, vOpen; varying vec4 vDetail;',
    vertexLocal: 'vRest = position; vCloth = aCloth; vOpen = aOpen; vDetail = aDetail;',
    fragmentHead: `${GLSL_SKIN_LIGHT}${GLSL_PARTS}${GLSL_CLOTH}${GLSL_COATS}${JACKET}${DOWN}${HOOD}${SHIRT}${PACK}${DIRT}${TROUSERS}${BOOTS}${GLOVES}${STRAPS}${BARE_SKIN}`,
    surface: /* glsl */ `
      float worn = cloth(9.0) * 0.6 + cloth(31.0) * 0.4;
      Cloth c;
      if (vCloth < ${CLOTH.jacket}.5) c = jacket(worn);
      else if (vCloth < ${CLOTH.trousers}.5) c = trousers(worn);
      else if (vCloth < ${CLOTH.boots}.5) c = boots(worn);
      else if (vCloth < ${CLOTH.gloves}.5) c = gloves(worn);
      else if (vCloth < ${CLOTH.straps}.5) c = straps();
      else if (vCloth < ${CLOTH.hood}.5) c = hood(worn);
      else if (vCloth < ${CLOTH.shirt}.5) c = shirt(worn);
      else if (vCloth < ${CLOTH.down}.5) c = down(worn);
      else if (vCloth < ${CLOTH.skin}.5) c = bareSkin();
      else c = pack(worn);
      gSkin = vCloth > ${CLOTH.down}.5 && vCloth < ${CLOTH.skin}.5 ? 1.0 : 0.0;
      sNormal = relief(gNormal, c.height);
      // Little light, and all the dirt, is in the folds and between the fingers.
      bool shaded = uScarfOn > 0.5 && vCloth > ${CLOTH.straps}.5 && vCloth < ${CLOTH.hood}.5;
      float open = smoothstep(0.1, 0.95, vOpen * (shaded ? vDetail.y : 1.0));
      sOcclusion = mix(0.22, 1.0, open);
      // Skin is never quite dark in its folds: red light comes through it.
      sAlbedo = c.color * mix(mix(vec3(0.5), vec3(0.95, 0.74, 0.68), gSkin), vec3(1.0), open);
      sRough = c.rough;
      bool rubber = vCloth > ${CLOTH.trousers}.5 && vCloth < ${CLOTH.boots}.5;
      float soaked = uWet * (rubber || gSkin > 0.5 ? 0.4 : 1.0);
      // Up to where the water was, legs are wet through. The edge is ragged like that of any stain.
      if (uDirt.z > 0.0 && vCloth > ${CLOTH.jacket}.5 && vCloth < ${CLOTH.boots}.5) soaked = max(soaked, smoothstep(0.02, -0.02, vRest.y - uDirt.z - (cloth(23.0) - 0.5) * 0.09));
      sAlbedo *= mix(1.0, 0.68, soaked);
      sRough *= mix(1.0, 0.72, soaked);`,
  })
  return {
    material,
    wear: (look, { top, trousers: kind, scarf }) => {
      jacket.set(...look.jacket)
      trousers.set(...look.trousers)
      skin.set(...look.face.skin)
      coat.set(Number(top === 'raincoat'), Number(top === 'down'))
      light.value = Number(kind === 'light')
      scarfOn.value = Number(scarf)
    },
    dirty: ({ boots, trousers: legs, soaked }) => { dirt.set(boots, legs, soaked) },
  }
}
