import * as THREE from 'three'
import { bendUniforms } from './bending'
import { gapUniforms } from './crownGap'
import { GLSL_DAYLIGHT } from './daylightShader'
import { float } from './glsl'
import { FBM_CELLS, NOISE_CELLS } from './noiseTextures'
import { GLSL_SKY_SHADE, shadeUniforms } from './skyShade'
import { GLSL_SUN_SHADOW, shadowUniforms } from './sunShadow'
import { detailUniforms } from './treeDetail'

/** Uniform objects shared by all materials: set a value once, every shader sees it. */
export const shared = {
  uTime: { value: 0 },
  uWind: { value: 0.2 },
  uSnow: { value: 0 },
  uIce: { value: 0 },
  uSnowfall: { value: 0 },
  uWet: { value: 0.5 },
  uRain: { value: 0 },
  uSun: { value: new THREE.Vector3(0.4, 0.7, 0.3) },
  uSunPower: { value: 0 },
  uLitterTint: { value: new THREE.Color(1, 1, 1) },
  /** How deep loose leaves lie around the player; where that is (x, z), how far they reach, and the share of them in this season. */
  uLitterMap: { value: null as THREE.DataTexture | null },
  uLitterAround: { value: new THREE.Vector4(0, 0, 1, 0) },
  /** How many of them lie above every place where they are deepest, and how bright they are, for the picture of the ground further away. */
  uLitterCover: { value: new THREE.Vector2(0, 1) },
  uHerbs: { value: 0 },
  uFlowers: { value: 0 },
  uLeafA: { value: new THREE.Color(1, 1, 1) },
  uLeafB: { value: new THREE.Color(1, 1, 1) },
  /** Share of their leaves that the crowns (x) and young trees and bushes (y) still have. */
  uLeafing: { value: new THREE.Vector2(1, 1) },
  /** World size of half a pixel at one metre. */
  uPixel: { value: 0.001 },
  uAlbedo: { value: null as THREE.DataArrayTexture | null },
  uRelief: { value: null as THREE.DataArrayTexture | null },
  uNoise: { value: null as THREE.DataTexture | null },
  uFbm: { value: null as THREE.DataTexture | null },
  uWaterMap: { value: null as THREE.DataTexture | null },
  /** Height change by digging, for the ground around the player: min x, min z, size x, size z. */
  uDugMap: { value: null as THREE.DataTexture | null },
  uDugRect: { value: new THREE.Vector4() },
  /** Part of the water grid around the player: min x, min z, size x, size z. */
  uWaterRect: { value: new THREE.Vector4() },
  /** How badly the ice is broken, for the same part of the grid. */
  uIceMap: { value: null as THREE.DataTexture | null },
  /** Boot marks: which ones touch a small piece of ground, and the list of them. */
  uMarkCells: { value: null as THREE.DataTexture | null },
  uMarks: { value: null as THREE.DataTexture | null },
  /** Prints of animals: which ones touch a small piece of ground, and after that the list of them. */
  uTracks: { value: null as THREE.DataTexture | null },
  /** Water that splashed onto the ground around the player: when each small piece of it is dry, where the map begins (x, z), and how much has dried. */
  uWetMap: { value: null as THREE.DataTexture | null },
  uWetCorner: { value: new THREE.Vector2() },
  uWetDried: { value: 0 },
  /** How high mud lies above the ground around the camera, and where that map begins (x, z). */
  uRoofMap: { value: null as THREE.DataTexture | null },
  uRoofCorner: { value: new THREE.Vector2() },
  ...bendUniforms,
  ...gapUniforms,
  ...shadeUniforms,
  ...shadowUniforms,
  ...detailUniforms,
}

/** Draws something with other values than the forest has, which gets its own ones back. */
export const withShared = (values: Readonly<Partial<Record<keyof typeof shared, unknown>>>, act: () => void): void => {
  const uniforms: Readonly<Record<string, THREE.IUniform>> = shared
  const names = Object.keys(values)
  const before = names.map((name) => uniforms[name]!.value)
  for (const name of names) uniforms[name]!.value = values[name as keyof typeof shared]
  try {
    act()
  } finally {
    names.forEach((name, n) => { uniforms[name]!.value = before[n] })
  }
}

export const noiseUniforms = { uNoise: shared.uNoise, uFbm: shared.uFbm }

/**
 * vnoise: smooth noise 0..1 with one cell per unit. fbm: four layers of it; it picks its level of detail
 * from the neighbouring pixels, so call it outside of branches that differ between pixels, or give it the slopes of p.
 * Both read a prepared tile, which is several times faster than computing the noise for every pixel.
 * Materials that do not go through patchMaterial need `noiseUniforms` as well.
 */
export const GLSL_NOISE = /* glsl */ `
uniform sampler2D uNoise, uFbm;
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return textureLod(uNoise, (i+f+0.5)*${float(1 / NOISE_CELLS)}, 0.0).r; }
float fbm(vec2 p){ return texture2D(uFbm, p*${float(1 / FBM_CELLS)}).r; }
float fbm(vec2 p, vec2 dx, vec2 dy){ return textureGrad(uFbm, p*${float(1 / FBM_CELLS)}, dx*${float(1 / FBM_CELLS)}, dy*${float(1 / FBM_CELLS)}).r; }
`

/** Mud that boots carry around, as it is while it is damp. Linear. */
export const GLSL_MUD = '#define MUD_COLOR vec3(0.082, 0.06, 0.041)\n'

/** dugAt(p): metres of soil taken (-) or added (+) at world position p. */
export const GLSL_DUG = /* glsl */ `
#include <smooth_texel>
uniform sampler2D uDugMap;
uniform vec4 uDugRect;
float dugAt(vec2 p){
  vec2 uv = vec2((p.y - uDugRect.y) / uDugRect.w, (p.x - uDugRect.x) / uDugRect.z);
  return all(lessThan(abs(uv - 0.5), vec2(0.5))) ? smoothTexel(uDugMap, uv).r : 0.0;
}
/** The same for the whole cell, in one look instead of four on phones: enough for whoever only asks what is in the way. */
float dugAbout(vec2 p){
  vec2 uv = vec2((p.y - uDugRect.y) / uDugRect.w, (p.x - uDugRect.x) / uDugRect.z);
  return all(lessThan(abs(uv - 0.5), vec2(0.5))) ? texelFetch(uDugMap, ivec2(uv * vec2(textureSize(uDugMap, 0))), 0).r : 0.0;
}
`

/**
 * smoothTexel(map, uv): a value between the four nearest texels of a float texture. Desktop graphics cards do this
 * themselves. iPhones and many Android phones cannot for 32-bit numbers: there the shore and dug ground would show the cells.
 */
const smoothTexel = (built: boolean): string => built ? /* glsl */ `
vec4 smoothTexel(sampler2D map, vec2 uv){ return textureLod(map, uv, 0.0); }
` : /* glsl */ `
vec4 smoothTexel(sampler2D map, vec2 uv){
  ivec2 last = textureSize(map, 0) - 1;
  vec2 at = uv * vec2(last + 1) - 0.5, f = fract(at);
  ivec2 a = ivec2(floor(at)), b = min(a + 1, last);
  a = max(a, ivec2(0));
  return mix(mix(texelFetch(map, a, 0), texelFetch(map, ivec2(b.x, a.y), 0), f.x), mix(texelFetch(map, ivec2(a.x, b.y), 0), texelFetch(map, b, 0), f.x), f.y);
}
`

/** Uniform air: haze grows with distance, a little thicker low over the stream. Dark rooms have no bright haze, only what is in front of them. */
const FOG_FRAGMENT = /* glsl */ `
#define HAZE_IN_FRONT 0.3
#ifdef USE_FOG
  float fogFactor = 1.0 - exp( - pow( fogDensity * vFogDepth, 1.5 ) );
  #ifdef DAYLIGHT
    fogFactor *= max( openSky, HAZE_IN_FRONT * daylight( cameraPosition ) );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`

/**
 * Where the sun cannot shine, because the surface faces away or there is none, the shadow lookup and
 * the highlight are multiplied by zero anyway: skip them. Materials that light gets through define how far around it comes.
 */
const skipDarkSide = (chunk: string): string => {
  const info = 'getDirectionalLightInfo( directionalLight, directLight );'
  const [before, after] = chunk.split(info)
  if (!before || !after) throw new Error('three.js changed its light loop: skipDarkSide needs an update')
  return `${before}${info}
		#ifndef LIT_FROM
			#define LIT_FROM 0.0
		#endif
		directLight.visible = dot( geometryNormal, directLight.direction ) > LIT_FROM && dot( directLight.color, vec3( 1.0 ) ) > 0.0;
${after.replace('RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,')}`
}

/** The distance is taken where the thing covers the pixel, and not always in the middle of the pixel. */
const withinTriangle = (chunk: string): string => {
  const distance = 'varying float vFogDepth'
  if (!chunk.includes(distance)) throw new Error('three.js changed its fog: withinTriangle needs an update')
  return chunk.replace(distance, `centroid ${distance}`)
}

/** The shadows of the sun come from two squares: see sunShadow.ts. */
const twoSquares = (chunk: string): string => {
  const lookup = 'getShadow( directionalShadowMap[ i ],'
  if (!chunk.includes(lookup)) throw new Error('three.js changed its light loop: twoSquares needs an update')
  return chunk.replace(lookup, 'sunShadow( directionalShadowMap[ i ],')
}

let installed = false

/** Changes to the shader parts of three.js that all materials share. Call before the first material is compiled. */
export const installShaderChunks = (renderer: THREE.WebGLRenderer): void => {
  Object.assign(THREE.ShaderChunk, { smooth_texel: smoothTexel(renderer.extensions.has('OES_texture_float_linear')) })
  if (installed) return
  installed = true
  THREE.ShaderChunk.lights_fragment_begin = twoSquares(skipDarkSide(THREE.ShaderChunk.lights_fragment_begin))
  THREE.ShaderChunk.shadowmap_pars_fragment += /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
${GLSL_SUN_SHADOW}
#endif
`
  THREE.ShaderChunk.fog_fragment = FOG_FRAGMENT
  // At the edge of a thing the distance would be guessed beyond the thing, and mist at a distance below zero is not a number.
  for (const chunk of ['fog_pars_vertex', 'fog_pars_fragment'] as const) THREE.ShaderChunk[chunk] = withinTriangle(THREE.ShaderChunk[chunk])
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = length( mvPosition.xyz );
#endif
`
}

export interface Patch {
  readonly uniforms?: Record<string, THREE.IUniform>
  /** Declarations before main(). */
  readonly vertexHead?: string
  /** Works on `transformed` and `objectNormal` in object space. */
  readonly vertexLocal?: string
  /** Works on `world` (vec4) and `worldNormal` in world space. */
  readonly vertexWorld?: string
  readonly fragmentHead?: string
  /** Must set sAlbedo and sRough, may set sNormal (world space) and sAlpha. */
  readonly surface?: string
  /** The player's own body does not stand in its own shade. */
  readonly unshaded?: boolean
}

/** Light that finds its way into the ruins. Comes after all lights were added up. */
const SHELTER = /* glsl */ `
  float openSky = daylight( vWorldPos );
  reflectedLight.indirectDiffuse *= openSky;
  reflectedLight.indirectSpecular *= openSky;
  float sunlit = smoothstep( 0.15, 0.5, openSky );
  reflectedLight.directDiffuse *= sunlit;
  reflectedLight.directSpecular *= sunlit;
`

const PROJECT = (code: string): string => /* glsl */ `
vec4 world = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  world = instanceMatrix * world;
#endif
world = modelMatrix * world;
${code}
vFromEye = world.xyz - cameraPosition;
vec4 mvPosition = vec4( mat3( viewMatrix ) * vFromEye, 1.0 );
gl_Position = projectionMatrix * mvPosition;
`

/**
 * Far down the stream world coordinates are so large that differences between neighbouring pixels get lost in
 * rounding. So places travel to the pixels relative to the eye: take derivatives of vFromEye, not of vWorldPos.
 */
const VARYINGS = 'varying vec3 vFromEye;\nvarying vec3 vWorldN;\n#define vWorldPos (vFromEye + cameraPosition)'

/** Extend a built-in three.js material with own vertex movement and surface code. */
export const patchMaterial = <T extends THREE.Material>(material: T, key: string, patch: Patch): T => {
  material.customProgramCacheKey = () => key
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, patch.uniforms)
    const hasSurface = shader.fragmentShader.includes('#include <map_fragment>') && !!patch.surface
    const lit = shader.fragmentShader.includes('totalEmissiveRadiance')
    const worldNormal = lit ? '( vec4( transformedNormal, 0.0 ) * viewMatrix ).xyz' : 'vec3( 0.0, 1.0, 0.0 )'
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${VARYINGS}\n${patch.vertexHead ?? ''}\nvoid main() {`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${patch.vertexLocal ?? ''}`)
      .replace('#include <project_vertex>', PROJECT(patch.vertexWorld ?? ''))
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = world;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>\nvWorldN = ${worldNormal};`)
    if (lit) {
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${VARYINGS}\n#define DAYLIGHT\n${GLSL_DAYLIGHT}\nvoid main() {`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${SHELTER}`)
    }
    if (!hasSurface) return
    const shaded = lit && !patch.unshaded
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${lit ? '' : VARYINGS}\n${shaded ? GLSL_SKY_SHADE : ''}\n${patch.fragmentHead ?? ''}\nvoid main() {`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 sAlbedo = vec3( 0.5 ); float sRough = 0.9; float sAlpha = 1.0; float sOcclusion = 1.0; vec3 sGlow = vec3( 0.0 );
        vec3 gNormal = normalize( vWorldN ) * ( gl_FrontFacing ? 1.0 : -1.0 );
        vec3 sNormal = gNormal;
        { ${patch.surface} }
        diffuseColor = vec4( sAlbedo, sAlpha );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( sRough, 0.06, 1.0 );')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( sNormal, 0.0 ) ).xyz );')
      .replace('#include <aomap_fragment>', !lit ? '' : /* glsl */ `
        ${shaded ? 'sOcclusion *= skyShade( vWorldPos );' : ''}
        reflectedLight.indirectDiffuse *= sOcclusion;
        reflectedLight.indirectSpecular *= sOcclusion * sOcclusion;
        totalEmissiveRadiance += sGlow;`)
  }
  return material
}
