import * as THREE from 'three'
import { Fullscreen, pictureMaterial } from './fullscreen'
import { float } from './glsl'
import { GLSL_SOLID } from './seeThrough'

/**
 * What the camera of a picture sees, from the place of the camera itself: `view` goes from there to a place in the picture and its depth, all 0..1,
 * `back` the other way. `focus`: a metre at a metre's distance is as long as so many heights of the picture.
 */
export interface Seen { readonly view: THREE.Matrix4; readonly back: THREE.Matrix4; readonly eye: THREE.Vector3; focus: number }
export const seesNothing = (): Seen => ({ view: new THREE.Matrix4(), back: new THREE.Matrix4(), eye: new THREE.Vector3(), focus: 1 })

const [HALVE, TURN] = [new THREE.Matrix4(), new THREE.Matrix4()]
/** Writes into `seen` what this camera sees. `used`: share of the rows of the picture that it fills. */
export const seenThrough = (seen: Seen, camera: THREE.PerspectiveCamera, used = 1): void => {
  const { view, back, eye } = seen
  HALVE.makeTranslation(0.5, 0.5 * used, 0.5).multiply(TURN.makeScale(0.5, 0.5 * used, 0.5))
  // Without the place of the camera: far down the stream the numbers are too large for a shader.
  TURN.extractRotation(camera.matrixWorldInverse)
  view.multiplyMatrices(camera.projectionMatrix, TURN).premultiply(HALVE)
  back.copy(view).invert()
  eye.setFromMatrixPosition(camera.matrixWorld)
  seen.focus = camera.projectionMatrix.elements[5]! * 0.5 * used
}

/** `float shadeAt(vec2 uv, float depth, float solid)`: how much light a place of the new picture keeps, and what it needs to know for that. */
export interface Shade { readonly glsl: string; readonly uniforms: Readonly<Record<string, THREE.IUniform>> }
const NO_SHADE: Shade = { glsl: 'float shadeAt(vec2 uv, float depth, float solid){ return 1.0; }', uniforms: {} }

/** Where the nearest thing was further away than what is there now, by these shares of nearness, that has just come by itself. */
const CAME = [0.6, 0.85] as const
/** What was seen in a place before has gone elsewhere, if it moves past so many pixels faster or slower than what is there now. */
const PASSED = [1.5, 4] as const

/**
 * `float sameThing(float was, float is, float past)`: whether a place still shows what it did a picture ago, 0..1. `was` and `is` are how near the
 * things are that were and are seen there, 1 for a metre, and `past` how many pixels the camera went past a thing at a metre's distance.
 */
export const GLSL_SAME = /* glsl */ `float sameThing(float was, float is, float past){
  return smoothstep(${CAME.map(float).join(', ')}, was / is) * (1.0 - smoothstep(${PASSED.map(float).join(', ')}, past * abs(was - is)));
}`

/** Colours that are further from those around them than so many times their spread were there before something moved away, and are not kept. */
const SPREAD = 1.25
/** The sky is so far away, metres. */
const SKY = 1000
/** Twigs are thinner than a pixel, and not in every picture. So much is kept of how near things were. */
const REMEMBERS = 0.85

/**
 * Mixes a picture with the last ones, in which everything is looked up where it was then. What has moved by itself, or was hidden, is not known from
 * them. A leaf in the air is recognised by the distance, because nothing was as near before, and what it leaves behind by the colour, which is
 * unlike all of those in this place now. Rain, snow and water have no distance, but tell how much they cover. Bright spots count less, or one of them
 * would blink for all others. The last number of the mixture is how near things are, 1 for a metre.
 */
const mixing = (shade: string, isSharp: boolean): string => /* glsl */ `
varying vec2 vUv; uniform sampler2D uNew, uOld, uDepth; uniform mat4 uBack, uOldView; uniform vec3 uMoved; uniform float uKeep, uFocus;
const vec3 LIGHT = vec3(0.2126, 0.7152, 0.0722);
${GLSL_SOLID}
${GLSL_SAME}
${shade}
vec3 placeAt(vec2 uv, float depth){ vec4 place = uBack * vec4(uv, depth, 1.0); return place.xyz / place.w; }
// Between its pixels the old picture is as sharp as in them: Catmull and Rom, 1974, without the four corners, which hardly count.
vec3 oldAt(vec2 uv){
  vec2 size = vec2(textureSize(uOld, 0)), at = uv * size, middle = floor(at - 0.5) + 0.5, f = at - middle;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (1.5 * f - 2.5), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (0.5 * f - 0.5);
  vec2 w = w1 + w2, a = (middle - 1.0) / size, b = (middle + w2 / w) / size, c = (middle + 2.0) / size;
  vec4 beside = vec4(w.x * w0.y, w0.x * w.y, w3.x * w.y, w.x * w3.y);
  vec3 sum = textureLod(uOld, b, 0.0).rgb * w.x * w.y
    + textureLod(uOld, vec2(b.x, a.y), 0.0).rgb * beside.x + textureLod(uOld, vec2(a.x, b.y), 0.0).rgb * beside.y
    + textureLod(uOld, vec2(c.x, b.y), 0.0).rgb * beside.z + textureLod(uOld, vec2(b.x, c.y), 0.0).rgb * beside.w;
  return sum / (w.x * w.y + dot(beside, vec4(1.0)));
}
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(uNew, 0) - 1;
  vec4 now = texelFetch(uNew, at, 0);
  vec3 sum = now.rgb, squares = now.rgb * now.rgb;
  float own = texelFetch(uDepth, at, 0).r, depth = own;
  for (int n = 0; n < 4; n++) {
    ivec2 beside = clamp(at + ivec2(n < 2 ? n * 2 - 1 : 0, n < 2 ? 0 : n * 2 - 5), ivec2(0), last);
    vec3 color = texelFetch(uNew, beside, 0).rgb;
    sum += color; squares += color * color;
    // At the edge of a thing the thing decides, and not what is behind it.
    depth = min(depth, texelFetch(uDepth, beside, 0).r);
  }
  vec3 there = depth < 1.0 ? placeAt(vUv, depth) : normalize(placeAt(vUv, 0.0)) * ${float(SKY)};
  vec4 before = uOldView * vec4(there + uMoved, 1.0);
  vec2 from = before.xy / before.w;
  float near = 1.0 / length(there), solid = solidIn(now), shade = shadeAt(vUv, own, solid);
  now.rgb *= shade;
  gl_FragColor = vec4(now.rgb, near);
  if (uKeep == 0.0 || before.w <= 0.0 || any(notEqual(from, clamp(from, 0.0, 1.0)))) return;
  vec3 old = ${isSharp ? 'oldAt(from)' : 'textureLod(uOld, from, 0.0).rgb'};
  float wasNear = textureLod(uOld, from, 0.0).a;
  float same = sameThing(wasNear, 1.0 / length(there + uMoved), length(cross(uMoved, normalize(there))) * uFocus);
  float keep = uKeep * solid * same;
  vec3 mean = sum * 0.2, spread = sqrt(max(squares * 0.2 - mean * mean, 0.0)) * ${float(SPREAD)} + 0.002;
  old = clamp(old, max(mean - spread, 0.0) * shade, (mean + spread) * shade);
  float a = (1.0 - keep) / (1.0 + dot(now.rgb, LIGHT)), b = keep / (1.0 + dot(old, LIGHT));
  gl_FragColor = vec4((now.rgb * a + old * b) / (a + b), max(near, mix(near, wasNear, ${float(REMEMBERS)} * same)));
}`

/** Lets pictures come to rest: whatever is smaller than a pixel would flicker while the camera moves. */
export class Steadier {
  private kept: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private readonly mixing: THREE.ShaderMaterial
  private readonly screen = new Fullscreen()
  private readonly eye = new THREE.Vector3()
  /** Nothing is known of the pictures before. */
  private isNew = true

  /** `hasLevels`: it is read from smaller pictures of itself as well, and at a slant. Then nobody misses the last bit of sharpness, and it is calmer. */
  constructor(private readonly hasLevels: boolean, { glsl, uniforms }: Shade = NO_SHADE) {
    this.kept = [this.target(), this.target()]
    this.mixing = pictureMaterial(mixing(glsl, !hasLevels), {
      ...uniforms,
      uNew: { value: null }, uOld: { value: null }, uDepth: { value: null }, uBack: { value: null }, uOldView: { value: new THREE.Matrix4() }, uMoved: { value: new THREE.Vector3() }, uKeep: { value: 0 }, uFocus: { value: 1 },
    })
  }

  private target(): THREE.WebGLRenderTarget {
    const { hasLevels } = this
    return new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: hasLevels, minFilter: hasLevels ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, anisotropy: hasLevels ? 8 : 1,
    })
  }

  get texture(): THREE.Texture { return this.kept[0].texture }

  /** The camera has jumped, or was somewhere else for a while. */
  forget(): void { this.isNew = true }

  /** `keep`: how much of the last pictures is left in the new one, 0..1. */
  mix(renderer: THREE.WebGLRenderer, { texture, depthTexture, width, height }: THREE.WebGLRenderTarget, { view, back, eye, focus }: Seen, keep: number): void {
    const [old, next] = this.kept
    if (next.width !== width || next.height !== height) {
      for (const target of this.kept) target.setSize(width, height)
      this.isNew = true
    }
    const { uNew, uOld, uDepth, uBack, uOldView, uMoved, uKeep, uFocus } = this.mixing.uniforms
    uNew!.value = texture
    uOld!.value = old.texture
    uDepth!.value = depthTexture
    uBack!.value = back
    uMoved!.value.copy(eye).sub(this.eye)
    uKeep!.value = this.isNew ? 0 : keep
    uFocus!.value = focus * height
    this.screen.draw(renderer, this.mixing, next)
    uOldView!.value.copy(view)
    this.eye.copy(eye)
    this.kept = [next, old]
    this.isNew = false
  }

  /** Gives the pictures back until the next one. */
  free(): void {
    for (const target of this.kept) target.dispose()
    this.isNew = true
  }

  dispose(): void {
    this.free()
    this.mixing.dispose()
    this.screen.dispose()
  }
}
