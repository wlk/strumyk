import * as THREE from 'three'
import { Fullscreen, pictureMaterial } from './fullscreen'
import { float } from './glsl'

/** What the camera of a picture sees, from the place of the camera itself: `view` goes from there to a place in the picture and its depth, all 0..1, `back` the other way. */
export interface Seen { readonly view: THREE.Matrix4; readonly back: THREE.Matrix4; readonly eye: THREE.Vector3 }

/** Colours that are further from those around them than so many times their spread were there before something moved away, and are not kept. */
const SPREAD = 1.25
/** The sky is so far away, metres. */
const SKY = 1000

/**
 * Mixes a picture with the last ones, in which everything is looked up where it was then. What has moved by itself, or was hidden, is not known from
 * them: it is recognised by its colour, which is unlike all of those in this place now. Bright spots count less, or one of them would blink for all others.
 */
const MIX = /* glsl */ `
varying vec2 vUv; uniform sampler2D uNew, uOld, uDepth; uniform mat4 uBack, uOldView; uniform vec3 uMoved; uniform float uKeep;
const vec3 LIGHT = vec3(0.2126, 0.7152, 0.0722);
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(uNew, 0) - 1;
  vec4 now = texelFetch(uNew, at, 0);
  vec3 sum = now.rgb, squares = now.rgb * now.rgb;
  float depth = texelFetch(uDepth, at, 0).r;
  for (int n = 0; n < 4; n++) {
    ivec2 beside = clamp(at + ivec2(n < 2 ? n * 2 - 1 : 0, n < 2 ? 0 : n * 2 - 5), ivec2(0), last);
    vec3 color = texelFetch(uNew, beside, 0).rgb;
    sum += color; squares += color * color;
    // At the edge of a thing the thing decides, and not what is behind it.
    depth = min(depth, texelFetch(uDepth, beside, 0).r);
  }
  vec4 place = uBack * vec4(vUv, min(depth, 0.999999), 1.0);
  vec3 there = place.xyz / place.w;
  if (depth >= 1.0) there = normalize((uBack * vec4(vUv, 0.0, 1.0)).xyz / (uBack * vec4(vUv, 0.0, 1.0)).w) * ${float(SKY)};
  vec4 before = uOldView * vec4(there + uMoved, 1.0);
  vec2 from = before.xy / before.w;
  float keep = before.w > 0.0 && all(equal(from, clamp(from, 0.0, 1.0))) ? uKeep : 0.0;
  vec3 mean = sum * 0.2, spread = sqrt(max(squares * 0.2 - mean * mean, 0.0)) * ${float(SPREAD)} + 0.002;
  vec3 old = clamp(texture2D(uOld, from).rgb, mean - spread, mean + spread);
  float a = (1.0 - keep) / (1.0 + dot(now.rgb, LIGHT)), b = keep / (1.0 + dot(old, LIGHT));
  gl_FragColor = vec4((now.rgb * a + old * b) / (a + b), now.a);
}`

/** Lets pictures come to rest: whatever is smaller than a pixel would flicker while the camera moves. */
export class Steadier {
  private kept: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private readonly mixing: THREE.ShaderMaterial
  private readonly screen = new Fullscreen()
  private readonly eye = new THREE.Vector3()
  /** Nothing is known of the pictures before. */
  private isNew = true

  /** `hasLevels`: it is read from smaller pictures of itself as well, and at a slant. */
  constructor(private readonly hasLevels: boolean) {
    this.kept = [this.target(), this.target()]
    this.mixing = pictureMaterial(MIX, {
      uNew: { value: null }, uOld: { value: null }, uDepth: { value: null }, uBack: { value: null }, uOldView: { value: new THREE.Matrix4() }, uMoved: { value: new THREE.Vector3() }, uKeep: { value: 0 },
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
  mix(renderer: THREE.WebGLRenderer, { texture, depthTexture, width, height }: THREE.WebGLRenderTarget, { view, back, eye }: Seen, keep: number): void {
    const [old, next] = this.kept
    if (next.width !== width || next.height !== height) {
      for (const target of this.kept) target.setSize(width, height)
      this.isNew = true
    }
    const { uNew, uOld, uDepth, uBack, uOldView, uMoved, uKeep } = this.mixing.uniforms
    uNew!.value = texture
    uOld!.value = old.texture
    uDepth!.value = depthTexture
    uBack!.value = back
    uMoved!.value.copy(eye).sub(this.eye)
    uKeep!.value = this.isNew ? 0 : keep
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
