import * as THREE from 'three'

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
  uHerbs: { value: 0 },
  uFlowers: { value: 0 },
  uLeafA: { value: new THREE.Color(1, 1, 1) },
  uLeafB: { value: new THREE.Color(1, 1, 1) },
  /** World size of half a pixel at one metre. */
  uPixel: { value: 0.001 },
  uAlbedo: { value: null as THREE.DataArrayTexture | null },
  uRelief: { value: null as THREE.DataArrayTexture | null },
  uWaterMap: { value: null as THREE.DataTexture | null },
  /** Height change by digging, for the whole ground grid: min x, min z, size x, size z. */
  uDugMap: { value: null as THREE.DataTexture | null },
  uDugRect: { value: new THREE.Vector4() },
  /** Part of the water grid around the player: min x, min z, size x, size z. */
  uWaterRect: { value: new THREE.Vector4() },
}

export const GLSL_NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }
`

/** dugAt(p): metres of soil taken (-) or added (+) at world position p. */
export const GLSL_DUG = /* glsl */ `
#include <smooth_texel>
uniform sampler2D uDugMap;
uniform vec4 uDugRect;
float dugAt(vec2 p){
  vec2 uv = vec2((p.y - uDugRect.y) / uDugRect.w, (p.x - uDugRect.x) / uDugRect.z);
  return smoothTexel(uDugMap, clamp(uv, 0.0, 1.0)).r;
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

/** Uniform air: haze grows with distance, a little thicker low over the stream. */
const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  float fogFactor = 1.0 - exp( - pow( fogDensity * vFogDepth, 1.5 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`

/** Changes to the building blocks of all shaders. Call before the first material is compiled. */
export const installShaderChunks = (renderer: THREE.WebGLRenderer): void => {
  Object.assign(THREE.ShaderChunk, { smooth_texel: smoothTexel(renderer.extensions.has('OES_texture_float_linear')) })
  THREE.ShaderChunk.fog_fragment = FOG_FRAGMENT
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
}

const PROJECT = (code: string): string => /* glsl */ `
vec4 world = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  world = instanceMatrix * world;
#endif
world = modelMatrix * world;
${code}
vWorldPos = world.xyz;
vec4 mvPosition = viewMatrix * world;
gl_Position = projectionMatrix * mvPosition;
`

/** Extend a built-in three.js material with own vertex movement and surface code. */
export const patchMaterial = <T extends THREE.Material>(material: T, key: string, patch: Patch): T => {
  material.customProgramCacheKey = () => key
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, patch.uniforms)
    const hasSurface = shader.fragmentShader.includes('#include <map_fragment>') && !!patch.surface
    const lit = shader.fragmentShader.includes('totalEmissiveRadiance')
    const worldNormal = lit ? '( vec4( transformedNormal, 0.0 ) * viewMatrix ).xyz' : 'vec3( 0.0, 1.0, 0.0 )'
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `varying vec3 vWorldPos;\nvarying vec3 vWorldN;\n${patch.vertexHead ?? ''}\nvoid main() {`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${patch.vertexLocal ?? ''}`)
      .replace('#include <project_vertex>', PROJECT(patch.vertexWorld ?? ''))
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = world;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>\nvWorldN = ${worldNormal};`)
    if (!hasSurface) return
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `varying vec3 vWorldPos;\nvarying vec3 vWorldN;\n${patch.fragmentHead ?? ''}\nvoid main() {`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 sAlbedo = vec3( 0.5 ); float sRough = 0.9; float sAlpha = 1.0; float sOcclusion = 1.0; vec3 sGlow = vec3( 0.0 );
        vec3 gNormal = normalize( vWorldN ) * ( gl_FrontFacing ? 1.0 : -1.0 );
        vec3 sNormal = gNormal;
        { ${patch.surface} }
        diffuseColor = vec4( sAlbedo, sAlpha );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( sRough, 0.06, 1.0 );')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( sNormal, 0.0 ) ).xyz );')
      .replace('#include <aomap_fragment>', !lit ? '' : /* glsl */ `
        reflectedLight.indirectDiffuse *= sOcclusion;
        reflectedLight.indirectSpecular *= sOcclusion * sOcclusion;
        totalEmissiveRadiance += sGlow;`)
  }
  return material
}
