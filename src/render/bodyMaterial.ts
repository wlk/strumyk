import * as THREE from 'three'
import type { Look } from '../player/look'
import { BODY } from '../player/skeleton'
import { CLOTH } from './bodyShape'
import { GLSL_NOISE, patchMaterial } from './shaderKit'

const number = (value: number): string => value.toFixed(4)
/** Cloth is this much darker in its folds than where it is worn. */
const IN_FOLDS = 0.44

/** What all parts of a body share. Patterns are drawn on the place in the upright body, `vRest`, and so stick to it. */
export const GLSL_CLOTH = /* glsl */ `
varying vec3 vRest; varying float vCloth, vOpen; varying vec4 vDetail;
uniform float uWet;
${GLSL_NOISE}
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

/** Waxed cotton: crumpled, lighter where it is worn, with a hemmed cuff that closes with a press stud. */
const JACKET = /* glsl */ `
uniform vec3 uJacket;
Cloth jacket(float worn){
  float crumpled = cloth(52.0), fine = cloth(150.0);
  Cloth c = Cloth(mix(uJacket * ${number(IN_FOLDS)}, uJacket, worn * 0.7 + crumpled * 0.3), 0.7, crumpled * 0.0017 + fine * 0.0005);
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

/** Heavy cotton trousers with a seam down the outside, muddy from the knees downward. */
const TROUSERS = /* glsl */ `
uniform vec3 uTrousers;
Cloth trousers(float worn){
  float crumpled = cloth(46.0), twill = sin((vRest.y + (abs(vRest.x) + vRest.z) * 0.9) * 1500.0);
  Cloth c = Cloth(mix(uTrousers * ${number(IN_FOLDS)}, uTrousers, worn * 0.75 + crumpled * 0.25), 0.94, crumpled * 0.0022 + cloth(130.0) * 0.0007);
  float near = smoothstep(0.0016, 0.0006, length(fwidth(vRest)));
  c.color *= 1.0 + 0.1 * twill * near;
  float seam = line(vRest.z - 0.004, 0.0016) * step(${number(BODY.hip.x)}, abs(vRest.x));
  c.height -= 0.0011 * seam;
  c.color *= 1.0 - 0.3 * seam;
  float mud = smoothstep(0.52, 0.78, cloth(14.0) * 0.8 + cloth(70.0) * 0.2 + 0.34 * smoothstep(0.62, 0.36, vRest.y));
  c.color = mix(c.color, vec3(0.074, 0.053, 0.036) * (0.8 + 0.4 * cloth(90.0)), mud * 0.75);
  c.height += mud * cloth(110.0) * 0.0006;
  return c;
}`

/** Rubber: smooth and a little shiny where no mud has dried. */
const BOOTS = /* glsl */ `
Cloth boots(float worn){
  Cloth c = Cloth(mix(vec3(0.026, 0.042, 0.028), vec3(0.05, 0.07, 0.047), worn), 0.4, cloth(38.0) * 0.0009);
  c.color = mix(c.color, vec3(0.017), smoothstep(0.026, 0.022, vRest.y));
  c.height -= 0.0009 * line(vRest.y - 0.031, 0.0012) + 0.0008 * line(vRest.y - 0.338, 0.0011);
  float mud = smoothstep(0.48, 0.72, cloth(21.0) * 0.75 + cloth(85.0) * 0.25 + 0.5 * smoothstep(0.13, 0.02, vRest.y));
  c.color = mix(c.color, vec3(0.082, 0.06, 0.041) * (0.75 + 0.5 * cloth(120.0)), mud * 0.88);
  c.height += mud * (0.0006 + cloth(95.0) * 0.0009);
  c.rough = mix(c.rough, 0.93, mud);
  return c;
}`

/** Leather: creases at every joint, stitched seams along the fingers and three on the back, dark where it is handled most. */
const GLOVES = /* glsl */ `
Cloth gloves(float worn){
  float grain = cloth(430.0), wrinkled = cloth(105.0), along = vDetail.x, down = ${number(BODY.wrist)} - vRest.y;
  Cloth c = Cloth(mix(vec3(0.135, 0.079, 0.038), vec3(0.285, 0.18, 0.092), worn * 0.8 + wrinkled * 0.2), 0.62, wrinkled * 0.0008 + grain * 0.00022);
  c.color *= 0.88 + 0.24 * grain;
  float finger = smoothstep(0.002, 0.008, along);
  for (int i = 0; i < 2; i++) {
    float d = along - (i == 0 ? vDetail.y : vDetail.z);
    float crease = (line(d, 0.0011) + 0.7 * line(d - 0.0036, 0.001) + 0.7 * line(d + 0.0036, 0.001)) * finger * (0.6 + 0.8 * wrinkled);
    c.height -= 0.0008 * crease;
    c.color *= 1.0 - 0.28 * min(crease, 1.0);
  }
  float seam = line(vDetail.w - 0.0042, 0.0009) * smoothstep(0.03, 0.045, down);
  c.height += 0.0007 * seam;
  c.color *= 1.0 - 0.35 * seam;
  // Three ridges on the back, from the knuckles toward the wrist.
  float back = smoothstep(0.006, 0.01, abs(vRest.x) - ${number(BODY.shoulder.x)}) * smoothstep(0.032, 0.042, down) * smoothstep(0.086, 0.078, down);
  float spread = 0.72 + 0.28 * smoothstep(0.03, 0.09, down);
  float ridges = line(vRest.z + 0.0205 * spread, 0.0011) + line(vRest.z, 0.0011) + line(vRest.z - 0.021 * spread, 0.0011);
  c.height += 0.0009 * ridges * back;
  c.color *= 1.0 - 0.25 * min(ridges * back, 1.0);
  // Gathered by an elastic band at the wrist.
  float gathered = smoothstep(0.022, 0.006, abs(down - 0.002));
  c.height += gathered * (0.0009 * vnoise(vec2(vRest.z * 260.0, vRest.y * 30.0)) - 0.001 * line(down - 0.004, 0.0016));
  float handled = smoothstep(0.35, 0.75, cloth(24.0) * 0.6 + 0.5 * smoothstep(0.05, 0.085, along)) + 0.5 * smoothstep(-0.006, -0.013, abs(vRest.x) - ${number(BODY.shoulder.x)});
  c.color = mix(c.color, vec3(0.062, 0.041, 0.024), min(handled, 1.0) * 0.5);
  c.rough = mix(c.rough, 0.5, min(handled, 1.0));
  return c;
}`

const STRAPS = /* glsl */ `
Cloth straps(){
  float woven = sin(vRest.y * 1900.0);
  return Cloth(vec3(0.03, 0.028, 0.026) * (0.9 + 0.3 * woven), 0.86, woven * 0.00025);
}`

/** The material of a part of a walker, and a way to give it the colours of a look. */
export interface Clothes { readonly material: THREE.MeshStandardMaterial; readonly wear: (look: Look) => void }

/**
 * Waxed jacket, cotton trousers, rubber boots and leather gloves. All patterns stick to the upright shape.
 * Every walker has a material of their own: the colours are theirs, the program is the same for all.
 */
export const createClothes = (look: Look): Clothes => {
  const [jacket, trousers] = [new THREE.Vector3(...look.jacket), new THREE.Vector3(...look.trousers)]
  const material = patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'body', {
    unshaded: true,
    uniforms: { uJacket: { value: jacket }, uTrousers: { value: trousers } },
    vertexHead: 'attribute float aCloth, aOpen; attribute vec4 aDetail; varying vec3 vRest; varying float vCloth, vOpen; varying vec4 vDetail;',
    vertexLocal: 'vRest = position; vCloth = aCloth; vOpen = aOpen; vDetail = aDetail;',
    fragmentHead: `${GLSL_CLOTH}${JACKET}${TROUSERS}${BOOTS}${GLOVES}${STRAPS}`,
    surface: /* glsl */ `
      float worn = cloth(9.0) * 0.6 + cloth(31.0) * 0.4;
      Cloth c;
      if (vCloth < ${CLOTH.jacket}.5) c = jacket(worn);
      else if (vCloth < ${CLOTH.trousers}.5) c = trousers(worn);
      else if (vCloth < ${CLOTH.boots}.5) c = boots(worn);
      else if (vCloth < ${CLOTH.gloves}.5) c = gloves(worn);
      else c = straps();
      sNormal = relief(gNormal, c.height);
      // Little light, and all the dirt, is in the folds and between the fingers.
      float open = smoothstep(0.1, 0.95, vOpen);
      sOcclusion = mix(0.22, 1.0, open);
      sAlbedo = c.color * mix(0.5, 1.0, open);
      sRough = c.rough;
      bool rubber = vCloth > ${CLOTH.trousers}.5 && vCloth < ${CLOTH.boots}.5;
      float soaked = uWet * (rubber ? 0.4 : 1.0);
      sAlbedo *= mix(1.0, 0.68, soaked);
      sRough *= mix(1.0, 0.72, soaked);`,
  })
  return { material, wear: (next) => { jacket.set(...next.jacket); trousers.set(...next.trousers) } }
}
