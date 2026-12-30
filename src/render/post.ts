import * as THREE from 'three'
import { Fullscreen, pictureMaterial } from './fullscreen'
import { GLSL_SOLID } from './seeThrough'
import { shared } from './shaderKit'
import { seenThrough, seesNothing, Steadier } from './steadier'

/** How much is left of the last pictures while the camera flies. */
const KEPT = 0.8

const DEPTH = /* glsl */ `
uniform sampler2D tDepth; uniform float uNear, uFar;
float toViewZ(float d){ return (uNear * uFar) / ((uFar - uNear) * d - uFar); }
float viewZ(vec2 uv){ return toViewZ(texture2D(tDepth, uv).x); }
`

/** Distance along the view for half the resolution: the passes below read it many times. */
const REDUCE = /* glsl */ `
${DEPTH}
// One of the four pixels, never a mixture: that would show up as stripes on slopes.
void main(){ gl_FragColor = vec4(toViewZ(texelFetch(tDepth, ivec2(gl_FragCoord.xy) * 2, 0).x), 0.0, 0.0, 1.0); }`

/** Ambient occlusion from depth alone: darkens gaps between leaves, roots, stones and trunks. */
const OCCLUSION = /* glsl */ `
varying vec2 vUv; uniform sampler2D tView; uniform vec2 uTexel, uTangent; uniform float uScale;
ivec2 last;
float viewZ(ivec2 at){ return texelFetch(tView, clamp(at, ivec2(0), last), 0).r; }
vec3 viewPos(ivec2 at, float z){ return vec3(((vec2(at) + 0.5) * uTexel * 2.0 - 1.0) * uTangent * -z, z); }
float noise(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  last = textureSize(tView, 0) - 1;
  ivec2 at = ivec2(gl_FragCoord.xy);
  float z = viewZ(at);
  if (z < -34.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewPos(at, z);
  const ivec2 ex = ivec2(1, 0), ey = ivec2(0, 1);
  vec3 px = viewPos(at + ex, viewZ(at + ex)) - p, mx = p - viewPos(at - ex, viewZ(at - ex));
  vec3 py = viewPos(at + ey, viewZ(at + ey)) - p, my = p - viewPos(at - ey, viewZ(at - ey));
  vec3 n = normalize(cross(abs(px.z) < abs(mx.z) ? px : mx, abs(py.z) < abs(my.z) ? py : my));
  float reach = 0.55;
  float radius = clamp(reach * uScale / -z, 5.0 * uTexel.y, 0.16);
  float spin = noise(gl_FragCoord.xy) * 6.2831;
  float sum = 0.0;
  const int COUNT = 14;
  for (int i = 0; i < COUNT; i++) {
    float t = (float(i) + 0.5) / float(COUNT);
    float a = spin + float(i) * 2.39996;
    ivec2 there = clamp(at + ivec2(round(vec2(cos(a), sin(a)) * radius * t / uTexel.y)), ivec2(0), last);
    vec3 d = viewPos(there, viewZ(there)) - p;
    float l = length(d);
    sum += max(0.0, dot(d, n) / max(l, 1e-4) - 0.09) * (1.0 - smoothstep(reach * 0.35, reach * 1.6, l));
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - sum * 2.0 / float(COUNT), 0.0, 1.0)), 1.0);
}`

/** What of the light occlusion leaves at a place. */
const SHADE = /* glsl */ `
uniform sampler2D tOcclusion; uniform float uOcclusion, uFogDensity, uIce;
float shadeAt(vec2 uv, float depth, float solid){
  if (uOcclusion == 0.0) return 1.0;
  float clear = exp(-pow(uFogDensity * -toViewZ(depth), 1.5));
  // What lies in muddy water is dark around it, but nobody sees that through the mud. Ice carries things, and has their shade on it.
  return mix(1.0, pow(texture2D(tOcclusion, uv).r, 1.5), uOcclusion * clear * max(solid, uIce));
}`

const BLUR = /* glsl */ `
varying vec2 vUv; uniform sampler2D tInput, tView; uniform vec2 uStep;
void main(){
  float z = texture2D(tView, vUv).r; float sum = 0.0, total = 0.0;
  for (int i = -3; i <= 3; i++) {
    vec2 uv = vUv + uStep * float(i);
    float w = exp(-float(i * i) * 0.12) * exp(-abs(texture2D(tView, uv).r - z) * 5.0 / max(0.4, -z * 0.12));
    sum += texture2D(tInput, uv).r * w; total += w;
  }
  gl_FragColor = vec4(vec3(sum / total), 1.0);
}`

const GLOW = /* glsl */ `
varying vec2 vUv; uniform sampler2D tInput; uniform vec2 uStep; uniform float uFirst;
void main(){
  vec3 sum = vec3(0.0); float total = 0.0;
  for (int i = -5; i <= 5; i++) {
    float w = exp(-float(i * i) * 0.075);
    vec3 c = min(texture2D(tInput, vUv + uStep * float(i)).rgb, vec3(8.0));
    sum += mix(c, max(c - 0.72, 0.0), uFirst) * w; total += w;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}`

/** film(x): what a camera would make of linear light, with a soft toe and slightly stronger colours, close to a phone photo of a grey day. */
export const GLSL_FILM = /* glsl */ `
vec3 film(vec3 x){
  x = max(vec3(0.0), x * 0.92 - 0.004);
  vec3 color = clamp((x * (2.51 * x + 0.03)) / (x * (2.3 * x + 0.62) + 0.15), 0.0, 1.0);
  return mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.12);
}
`

/** developed(light, uv): how that light looks at a place of the finished picture, which is a little darker toward its corners. */
export const GLSL_DEVELOPED = /* glsl */ `
${GLSL_FILM}
vec3 developed(vec3 light, vec2 uv){
  vec2 q = (uv - 0.5) * vec2(1.0, 0.86);
  return film(light * uExposure) * (1.0 - dot(q, q) * 0.42);
}
`

/** The scene in linear light, and how brightly it is shown: for the last pass and for whatever lies on the lens. */
export const PICTURE = { tColor: { value: null as THREE.Texture | null }, uExposure: { value: 1 } }

const FINAL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tGlow; uniform float uTime, uExposure, uWarm; uniform vec2 uSize;
${DEPTH}
${GLSL_SOLID}
${SHADE}
#include <common>
${GLSL_DEVELOPED}
void main(){
  vec4 seen = texture2D(tColor, vUv);
  vec3 color = seen.rgb * shadeAt(vUv, texture2D(tDepth, vUv).x, solidIn(seen)) + texture2D(tGlow, vUv).rgb * 0.16;
  gl_FragColor = vec4(developed(color, vUv), 1.0);
  #include <colorspace_fragment>
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor.rgb += grain * 0.016;
}`

const target = (w: number, h: number, type: THREE.TextureDataType = THREE.HalfFloatType): THREE.WebGLRenderTarget =>
  new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type, depthBuffer: false })

/** `isFlying`: leaves and twigs far away would glitter if every picture stood for itself. `hasJumped`: the last ones show another place. */
export interface Look { readonly fogDensity: number; readonly exposure: number; readonly time: number; readonly isFlying: boolean; readonly hasJumped: boolean }

/** Scene in linear light, then occlusion, glow and one film-like conversion to the screen. */
export class PostPipeline {
  private scene: THREE.WebGLRenderTarget
  /** Distance along the view at half the resolution. */
  private view: THREE.WebGLRenderTarget
  private occlusion: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private glow: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private readonly screen = new Fullscreen()
  /** Drawn over the finished picture. */
  private readonly onLens = new THREE.Group()
  private readonly steadier: Steadier
  private readonly seen = seesNothing()
  private isSteady = false
  private readonly materials: Record<'reduce' | 'occlusion' | 'blur' | 'glow' | 'final', THREE.ShaderMaterial>

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly samples: number, private readonly useOcclusion: boolean, onLens: readonly THREE.Object3D[] = []) {
    const depth = { tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 100 } }
    const shade = { tOcclusion: { value: null }, uFogDensity: { value: 0.03 }, uIce: shared.uIce }
    this.steadier = new Steadier(false, { glsl: `${DEPTH}${SHADE}`, uniforms: { ...depth, ...shade, uOcclusion: { value: Number(useOcclusion) } } })
    this.materials = {
      reduce: pictureMaterial(REDUCE, depth),
      occlusion: pictureMaterial(OCCLUSION, { tView: { value: null }, uTexel: { value: new THREE.Vector2() }, uTangent: { value: new THREE.Vector2() }, uScale: { value: 1 } }),
      blur: pictureMaterial(BLUR, { tView: { value: null }, tInput: { value: null }, uStep: { value: new THREE.Vector2() } }),
      glow: pictureMaterial(GLOW, { tInput: { value: null }, uStep: { value: new THREE.Vector2() }, uFirst: { value: 0 } }),
      final: pictureMaterial(FINAL, {
        ...PICTURE, ...depth, ...shade, tGlow: { value: null }, uOcclusion: { value: 0 }, uTime: { value: 0 }, uWarm: { value: 0 }, uSize: { value: new THREE.Vector2() },
      }),
    }
    this.onLens.visible = false
    this.onLens.add(...onLens)
    this.screen.quad.add(this.onLens)
    ;[this.scene, this.view, this.occlusion, this.glow] = this.allocate(1, 1)
  }

  private allocate(w: number, h: number): [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget, typeof this.occlusion, typeof this.glow] {
    const scene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples })
    scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    const [hw, hh, gw, gh] = [w >> 1, h >> 1, w >> 2, h >> 2]
    const view = target(hw, hh, THREE.FloatType)
    view.texture.format = THREE.RedFormat
    view.texture.minFilter = view.texture.magFilter = THREE.NearestFilter
    return [scene, view, [target(hw, hh, THREE.UnsignedByteType), target(hw, hh, THREE.UnsignedByteType)], [target(gw, gh), target(gw, gh)]]
  }

  private release(): void {
    this.scene.depthTexture?.dispose()
    for (const t of [this.scene, this.view, ...this.occlusion, ...this.glow]) t.dispose()
  }

  dispose(): void {
    this.release()
    for (const material of Object.values(this.materials)) material.dispose()
    this.steadier.dispose()
    this.screen.dispose()
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.release()
    ;[this.scene, this.view, this.occlusion, this.glow] = this.allocate(Math.floor(width * pixelRatio), Math.floor(height * pixelRatio))
  }

  private pass(material: THREE.ShaderMaterial, output: THREE.WebGLRenderTarget | null): void {
    this.screen.draw(this.renderer, material, output)
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, look: Look): void {
    const { renderer, materials } = this
    renderer.setRenderTarget(this.scene)
    renderer.render(scene, camera)
    const shadows = renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate = false
    const f = materials.final.uniforms
    f.tDepth!.value = this.scene.depthTexture
    f.uNear!.value = camera.near
    f.uFar!.value = camera.far
    f.uFogDensity!.value = look.fogDensity
    if (this.useOcclusion) {
      const [a, b] = this.occlusion
      const [across, up] = [camera.projectionMatrix.elements[0]!, camera.projectionMatrix.elements[5]!]
      this.pass(materials.reduce, this.view)
      materials.occlusion.uniforms.tView!.value = materials.blur.uniforms.tView!.value = this.view.texture
      materials.occlusion.uniforms.uTexel!.value.set(1 / a.width, 1 / a.height)
      materials.occlusion.uniforms.uTangent!.value.set(1 / across, 1 / up)
      materials.occlusion.uniforms.uScale!.value = up * 0.5
      this.pass(materials.occlusion, a)
      this.blur(materials.blur, a, b)
    }
    f.tOcclusion!.value = this.occlusion[0].texture
    // Where pictures come to rest, the shade is in them already.
    f.uOcclusion!.value = Number(this.useOcclusion && !look.isFlying)
    const picture = this.settled(camera, look)
    const [g, h] = this.glow
    materials.glow.uniforms.uFirst!.value = 1
    this.spread(materials.glow, picture, g, 1 / g.width, 0)
    materials.glow.uniforms.uFirst!.value = 0
    this.spread(materials.glow, g.texture, h, 0, 1 / g.height)
    this.spread(materials.glow, h.texture, g, 2.6 / g.width, 0)
    this.spread(materials.glow, g.texture, h, 0, 2.6 / g.height)
    PICTURE.tColor.value = picture
    PICTURE.uExposure.value = look.exposure
    f.tGlow!.value = h.texture
    f.uTime!.value = look.time
    this.onLens.visible = true
    this.pass(materials.final, null)
    this.onLens.visible = false
    renderer.shadowMap.autoUpdate = shadows
  }

  /** The scene, or what has come to rest of it and the last ones. */
  private settled(camera: THREE.PerspectiveCamera, { isFlying, hasJumped }: Look): THREE.Texture {
    const { steadier, scene, seen } = this
    if (!isFlying) {
      if (this.isSteady) steadier.free()
      this.isSteady = false
      return scene.texture
    }
    this.isSteady = true
    if (hasJumped) steadier.forget()
    seenThrough(seen, camera)
    steadier.mix(this.renderer, scene, seen, KEPT)
    return steadier.texture
  }

  private blur(material: THREE.ShaderMaterial, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget): void {
    material.uniforms.tInput!.value = a.texture
    material.uniforms.uStep!.value.set(1 / a.width, 0)
    this.pass(material, b)
    material.uniforms.tInput!.value = b.texture
    material.uniforms.uStep!.value.set(0, 1 / a.height)
    this.pass(material, a)
  }

  private spread(material: THREE.ShaderMaterial, input: THREE.Texture, output: THREE.WebGLRenderTarget, x: number, y: number): void {
    material.uniforms.tInput!.value = input
    material.uniforms.uStep!.value.set(x, y)
    this.pass(material, output)
  }
}
