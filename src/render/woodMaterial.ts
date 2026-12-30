import * as THREE from 'three'
import { GLSL_BENDING, GLSL_CLOSE } from './bending'
import { GLSL_BOOT_MARKS } from './bootMarkMap'
import { float } from './glsl'
import { GLSL_RUBBED } from './rubbedBark'
import { GLSL_MUD, GLSL_NOISE, patchMaterial, type Patch } from './shaderKit'
import { GLSL_SKIN, glslLayers } from './surfaceShader'
import { GLSL_TREE_DETAIL, versionUniforms, type Version, type VersionUniforms } from './treeDetail'
import { FRUIT, GLSL_FREEDOM } from './tubes'
import { GLSL_SPILLED } from './wetMap'

/**
 * Attributes shared by trees, fallen wood, sticks and branches (per instance or per vertex):
 *   aShake = sway x, sway z, jitter, snow load (below 0: as much as lies on the ground there)
 *   aLook  = texture layer, own wetness, tree height (0 = does not sway), moss
 * Things that can be carried do not sway: their aShake starts with the direction of the snowy side.
 * aTwig = radius, how freely it moves (see `freedomOf`; below 0: this corner shows another texture layer, see `faceOf`), phase and how much it matters (see `phaseOf`), height above the foot (below 0: a berry)
 */
const VERTEX_HEAD = /* glsl */ `
attribute vec4 aTwig, aShake, aLook;
varying vec4 vLook, vSpot; varying vec3 vSky; varying vec2 vBarkUv; varying float vLoad, vCover, vRadius, vRise, vFace;
uniform float uTime, uWind, uPixel, uHides; uniform vec2 uLeafing;
${GLSL_TREE_DETAIL}
`

/** Added to the number of the layer: wood that lost its bark years ago, bleached by sun and rain. */
export const PALE = 0.4

/** Movement of a point on a tree, in the wind and out of somebody's way; also used by leaves and droplets, so they stay attached. */
export const SWAY = /* glsl */ `
${GLSL_BENDING}
${GLSL_FREEDOM}
vec3 sway(vec3 at, vec2 freedom, float phase, vec4 shake, float height, vec3 root){
  if (height <= 0.0) return vec3(0.0);
  float flex = freedom.x;
  float h = clamp((at.y - root.y) / height, 0.0, 1.2);
  float seed = root.x * 1.7 + root.z * 2.3;
  float gust = 0.6 + 0.4 * sin(uTime * 0.31 + root.x * 0.08) * sin(uTime * 0.17 + root.z * 0.11);
  float bend = pow(h, 1.7) * uWind * gust * height * 0.012;
  vec3 move = vec3(sin(uTime * 0.9 + seed), 0.0, cos(uTime * 0.77 + seed * 1.3)) * bend;
  move.xz += shake.xy * pow(h, 1.5);
  float f = flex * flex;
  move += vec3(sin(uTime * 2.6 + phase * 3.0), 0.5 * sin(uTime * 3.3 + phase * 2.0), cos(uTime * 2.2 + phase * 4.0)) * f * uWind * gust * 0.045;
  move += vec3(sin(uTime * 23.0 + phase * 5.0), sin(uTime * 27.0 + phase * 3.0), cos(uTime * 21.0 + phase * 7.0)) * flex * shake.z * 0.05;
  return move + bentAside(at, root, freedom.y);
}
`

const ORIGIN = /* glsl */ `
  #ifdef USE_INSTANCING
    vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float size = length(instanceMatrix[1].xyz);
  #else
    vec3 root = vec3(0.0); float size = 1.0;
  #endif
`

/** What is not there at this distance costs next to nothing. In its shadow a piece of wood is there or not. */
const vertexLocal = (thicken: boolean): string => /* glsl */ `
  ${ORIGIN}
  float there = 1.0;
  if (uVersion > -0.5) {
    there = woodAt(awayFrom(root, aLook.z), aLook.z, aTwig.z, uHides * (aLook.w >= 2.0 ? uLeafing.y : uLeafing.x));
    if (there <= ${thicken ? '0.0' : '0.5'}) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  }
`

const vertexWorld = (thicken: boolean): string => /* glsl */ `
  float real = aTwig.x * size;
  vCover = 1.0;
  #ifdef USE_INSTANCING
    vec3 outward = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
  #else
    vec3 outward = mat3(modelMatrix) * normal;
  #endif
  if (dot(normal, normal) > 2.0) {
    vec3 toEye = normalize(cameraPosition - world.xyz);
    outward = cross(outward, toEye);
    // Whoever looks along a twig sees next to nothing of it.
    outward /= max(length(outward), 1e-4);
    world.xyz += outward * real;
    ${thicken ? '// Light falls on it as on a round twig.\n    transformedNormal = mat3(viewMatrix) * normalize(toEye + outward * 0.8);' : ''}
  }
  outward = normalize(outward);
  ${thicken ? /* glsl */ `
  // Never thinner than a pixel: fade it instead, or distant twigs flicker.
  float least = length(cameraPosition - world.xyz) * uPixel;
  if (real < least) { world.xyz += outward * (least - real); vCover = max(0.28, real / least); }
  vCover = min(1.0, vCover * there);` : ''}
  world.xyz += sway(world.xyz, freedomOf(aTwig.y), aTwig.z, aShake, aLook.z, root);
  vLook = aLook; vBarkUv = uv; vLoad = aShake.w; vRadius = real; vRise = aTwig.w * size; vFace = aTwig.y;
  // Moss, snow and stains stick to things that move; w tells them apart.
  bool loose = aLook.z <= 0.0 && dot(aShake.xyz, aShake.xyz) > 0.01;
  vSky = loose ? aShake.xyz : vec3(0.0, 1.0, 0.0);
  vSpot = loose ? vec4(position * size, 1.0) : vec4(world.xyz, 0.0);
`

const SURFACE = /* glsl */ `
  float face = step(vFace, -0.5);
  float layer = floor(mix(vLook.x, -1.0 - vFace, face) + 0.5);
  // Boards in the ruins: snow lies on them where the roof is gone.
  float load = vLoad < 0.0 ? uSnow * snowReaches(vWorldPos) : vLoad;
  float far = length(vViewPosition);
  Skin bark = skinAt(vBarkUv, layer);
  vec3 tex = bark.color, relief = vec3(bark.lean * 0.5 + 0.5, bark.height);
  vec3 spot = vSpot.xyz;
  float skyward = dot(gNormal, normalize(vSky));
  float broad = fbm(spot.xz * 0.9 + spot.y * 0.7);
  vec3 color = tex * (0.75 + 0.55 * broad);
  // Thin twigs: dark, purple-brown and smooth, as in the photos.
  float thin = 1.0 - smoothstep(0.006, 0.03, vRadius);
  color = mix(color, uTwig * (0.7 + tex.g), thin);
  // Trees and bushes are drawn in different sizes, but never at a tenth.
  bool isFruit = vRise < ${float(FRUIT * 0.1)};
  if (isFruit) color = uFruit.rgb * (0.75 + 0.5 * fract(vBarkUv.y * 7.3));
  // The fraction of the layer tells how much of the bark is gone.
  float pale = clamp((vLook.x - layer) * ${float(1 / 0.4)}, 0.0, 1.0) * (1.0 - face);
  color = mix(color, vec3(0.47, 0.41, 0.33) * (0.45 + 0.55 * relief.z + 0.35 * broad), pale * 0.9);

  // Bark relief from screen-space derivatives of the surface.
  if (vRadius > 0.02 && far < 30.0) {
    vec3 q0 = dFdx(vFromEye), q1 = dFdy(vFromEye);
    vec2 st0 = dFdx(vBarkUv), st1 = dFdy(vBarkUv);
    vec3 q1p = cross(q1, gNormal), q0p = cross(gNormal, q0);
    vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float s = det == 0.0 ? 0.0 : inversesqrt(det);
    vec2 m = (relief.xy * 2.0 - 1.0) * 1.35 * (1.0 - smoothstep(12.0, 30.0, far));
    sNormal = normalize(gNormal + T * m.x * s + B * m.y * s);
  }
  float cavity = mix(1.0, 0.5 + 0.65 * relief.z, (1.0 - thin) * 0.8);

  // Moss: on the foot, on top of lying wood and on one side of trunks.
  float foot = exp(-max(vRise, 0.0) * 1.4) * step(0.001, vLook.z);
  float side = dot(gNormal, normalize(vec3(-0.5, 0.35, -0.7)));
  float mossy = vLook.w * (0.35 + 0.65 * smoothstep(-0.2, 0.7, vLook.z > 0.0 ? side : skyward)) + foot * 0.45 * (0.5 + vLook.w);
  // Old stumps are green on top, fresh cuts are not.
  mossy = smoothstep(0.42, 0.62, mossy + (broad - 0.5) * 1.1 + (relief.z - 0.5) * 0.25) * smoothstep(0.008, 0.03, vRadius) * (1.0 - face * step(vLook.w, 0.5));
  float wet = max(uWet, vLook.y);
  // Splashes show on top of wood that lies where it fell. Trees are too tall for a map of the ground, and loose things move.
  bool lies = vLook.z <= 0.0 && vSpot.w < 0.5;
  float spill = lies ? spilledAt(vWorldPos.xz) : 0.0;
  if (spill > 0.0) wet = max(wet, soakedBy(spill, vWorldPos.xz) * smoothstep(0.1, 0.6, skyward));
  color *= mix(vec3(1.0), vec3(0.76, 0.69, 0.63), wet * 0.85);
  // Around the wood like its bark: laid on from above, moss was drawn out to long streaks on the sides.
  if (mossy > 0.01) color = mix(color, texture(uAlbedo, vec3(vBarkUv + 0.37, MOSS)).rgb * vec3(0.66, 0.64, 0.42), mossy * 0.85);
  sRough = mix(mix(0.95, 0.64 + 0.28 * (1.0 - relief.z), wet * 0.8), 1.0, mossy);
  // Boars that come out of their wallow rub themselves on the trees beside it.
  float rubbed = vLook.z > 0.0 && vRise < RUBBED_MOST ? rubbedOn(vWorldPos, gNormal, vRise, relief.z) : 0.0;
  if (rubbed > 0.0) {
    // Where it is thick it has dried to a pale crust.
    color = mix(color, mix(RUBBED_DRY, RUBBED_WET, wet) * (0.7 + 0.6 * relief.z) * (0.7 + 0.4 * rubbed), rubbed * 0.92);
    sRough = mix(sRough, 0.95 - 0.35 * wet, rubbed);
    sNormal = normalize(mix(sNormal, gNormal, rubbed * 0.55));
    cavity = mix(cavity, 1.0, rubbed * 0.6);
  }

  // Snow lies on whatever faces up, and thinner on the weather side of trunks.
  float lie = skyward + (fbm(spot.xz * 5.0 + spot.y * 3.0) - 0.47) * 0.5;
  float stuck = smoothstep(0.55, 0.8, side + (relief.z - 0.5) * 0.5) * 0.65 * step(0.03, vRadius) * (1.0 - vSpot.w);
  float snow = max(smoothstep(0.62 - load * 0.55, 0.8 - load * 0.45, lie), stuck * load) * smoothstep(0.03, 0.25, load);
  color = mix(color, vec3(0.83, 0.86, 0.91), snow);
  sRough = mix(sRough, 0.85, snow);
  sNormal = normalize(mix(sNormal, gNormal, snow * 0.8));
  sAlbedo = color * mix(1.0, cavity, 0.7 * (1.0 - snow));
  // Whoever steps onto it with muddy boots leaves prints. Mud fills the cracks.
  if (lies && skyward > 0.25) {
    float mud = mudOnTop(vWorldPos, far) * smoothstep(0.25, 0.5, skyward);
    sAlbedo = mix(sAlbedo, MUD_COLOR * (0.9 + 0.4 * relief.z), mud * 0.92);
    sRough = mix(sRough, 0.75, mud);
    sNormal = normalize(mix(sNormal, gNormal, mud * 0.6));
    cavity = mix(cavity, 1.0, mud);
  }
  sOcclusion = mix(cavity, 1.0, snow) * (0.62 + 0.38 * smoothstep(-0.8, 0.5, gNormal.y));
  // Whoever holds a stick has it close to the eyes. A tree only when they walk through its twigs.
  sAlpha = vCover * (isFruit ? uFruit.a : 1.0) * (vLook.z > 0.0 ? seenFrom(far) : 1.0);
`

const FRAGMENT_HEAD = /* glsl */ `
${glslLayers({ MOSS: 'moss' })}
varying vec4 vLook, vSpot; varying vec3 vSky; varying vec2 vBarkUv; varying float vLoad, vCover, vRadius, vRise, vFace;
uniform float uWet, uSnow; uniform vec3 uTwig; uniform vec4 uFruit;
${GLSL_SKIN}
${GLSL_NOISE}
${GLSL_SPILLED}
${GLSL_MUD}${GLSL_BOOT_MARKS}
${GLSL_RUBBED}
${GLSL_CLOSE}
`

/** The finest twigs are a pixel wide and there are 100 000 of them: bark, moss and stains would cost much and show nothing. */
const TWIG_SURFACE = /* glsl */ `
  float skyward = dot(gNormal, vec3(0.0, 1.0, 0.0));
  vec3 color = uTwig * (0.95 + 0.25 * fract(vRise * 1.7 + vBarkUv.y)) * mix(vec3(1.0), vec3(0.76, 0.69, 0.63), uWet * 0.85);
  float snow = smoothstep(0.62 - vLoad * 0.55, 0.8 - vLoad * 0.45, skyward) * smoothstep(0.03, 0.25, vLoad);
  sAlbedo = mix(color, vec3(0.83, 0.86, 0.91), snow);
  sRough = 0.9;
  sOcclusion = 0.62 + 0.38 * smoothstep(-0.8, 0.5, gNormal.y);
  sAlpha = vCover * seenFrom(length(vViewPosition));
`

/** What thin wood looks like: its colour, and that of berries on it with how ripe they are, 0..1. */
export interface TwigLook {
  readonly uTwig: THREE.IUniform<THREE.Color>
  readonly uFruit: THREE.IUniform<THREE.Vector4>
  /** 1: far away its leaves hide the twigs. */
  readonly uHides: THREE.IUniform<number>
}
/** Purple-brown twigs without any berries. */
const PLAIN: TwigLook = { uTwig: { value: new THREE.Color(0.105, 0.082, 0.07) }, uFruit: { value: new THREE.Vector4() }, uHides: { value: 1 } }

const patch = (thicken: boolean, uniforms: TwigLook & VersionUniforms): Patch => ({
  uniforms: { ...uniforms },
  vertexHead: VERTEX_HEAD + SWAY, vertexLocal: vertexLocal(thicken), vertexWorld: vertexWorld(thicken), fragmentHead: FRAGMENT_HEAD, surface: SURFACE,
})

/** Kinds of trees with twigs of their own colour share the program with all others. */
export const createWoodMaterial = (ribbons = false, look = PLAIN, version?: Version): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ metalness: 0, side: ribbons ? THREE.DoubleSide : THREE.FrontSide })
  material.alphaToCoverage = true
  return patchMaterial(material, `wood-${ribbons}`, patch(true, { ...look, ...versionUniforms(version) }))
}

/** For ribbons only. They always turn their front to the eye. */
export const createTwigMaterial = (version: Version): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ metalness: 0 })
  material.alphaToCoverage = true
  return patchMaterial(material, 'wood-twigs', { ...patch(true, { ...PLAIN, ...versionUniforms(version) }), surface: TWIG_SURFACE })
}

/** Shadow pass: same movement, true thickness. */
export const createWoodDepthMaterial = (version?: Version, { uHides } = PLAIN): THREE.MeshDepthMaterial =>
  patchMaterial(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), 'wood-depth', {
    uniforms: { uHides, ...versionUniforms(version) }, vertexHead: VERTEX_HEAD + SWAY, vertexLocal: vertexLocal(false), vertexWorld: vertexWorld(false),
  })

export const SWAY_ORIGIN = ORIGIN
