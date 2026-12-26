import * as THREE from 'three'

const FULLSCREEN = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`

const DEPTH = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uInverse; uniform float uNear, uFar;
float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x; return (uNear * uFar) / ((uFar - uNear) * d - uFar); }
vec3 viewPos(vec2 uv, float z){ vec4 p = uInverse * vec4(uv * 2.0 - 1.0, 0.0, 1.0); vec3 ray = p.xyz / p.w; return ray * (z / ray.z); }
`

/** Ambient occlusion from depth alone: darkens gaps between leaves, roots, stones and trunks. */
const OCCLUSION = /* glsl */ `
varying vec2 vUv; uniform vec2 uTexel, uFull; uniform float uScale;
${DEPTH}
// Always read depth in the middle of a texel: halfway between two of them shows up as stripes.
vec2 snap(vec2 uv){ return (floor(uv / uFull) + 0.5) * uFull; }
float noise(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec2 at = snap(vUv + uFull * 0.5);
  float z = viewZ(at);
  if (z < -34.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewPos(at, z);
  vec2 ex = vec2(uFull.x * 2.0, 0.0), ey = vec2(0.0, uFull.y * 2.0);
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
    vec2 uv = snap(at + vec2(cos(a), sin(a)) * vec2(uTexel.x / uTexel.y, 1.0) * radius * t);
    vec3 d = viewPos(uv, viewZ(uv)) - p;
    float l = length(d);
    sum += max(0.0, dot(d, n) / max(l, 1e-4) - 0.09) * (1.0 - smoothstep(reach * 0.35, reach * 1.6, l));
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - sum * 2.0 / float(COUNT), 0.0, 1.0)), 1.0);
}`

const BLUR = /* glsl */ `
varying vec2 vUv; uniform sampler2D tInput; uniform vec2 uStep;
${DEPTH}
void main(){
  float z = viewZ(vUv); float sum = 0.0, total = 0.0;
  for (int i = -3; i <= 3; i++) {
    vec2 uv = vUv + uStep * float(i);
    float w = exp(-float(i * i) * 0.12) * exp(-abs(viewZ(uv) - z) * 5.0 / max(0.4, -z * 0.12));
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

const FINAL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tOcclusion, tGlow; uniform float uOcclusion, uFogDensity, uTime, uExposure, uWarm; uniform vec2 uSize;
${DEPTH}
#include <common>
vec3 film(vec3 x){ // filmic curve with a soft toe, close to a phone photo of a grey day
  x = max(vec3(0.0), x * 0.92 - 0.004); return clamp((x * (2.51 * x + 0.03)) / (x * (2.3 * x + 0.62) + 0.15), 0.0, 1.0);
}
void main(){
  vec3 color = texture2D(tColor, vUv).rgb;
  if (uOcclusion > 0.0) {
    float z = viewZ(vUv);
    float clear = exp(-pow(uFogDensity * -z, 1.5));
    color *= mix(1.0, pow(texture2D(tOcclusion, vUv).r, 1.5), uOcclusion * clear);
  }
  color += texture2D(tGlow, vUv).rgb * 0.16;
  color = film(color * uExposure);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(grey), color, 1.12);
  vec2 q = (vUv - 0.5) * vec2(1.0, 0.86);
  color *= 1.0 - dot(q, q) * 0.42;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor.rgb += grain * 0.016;
}`

const target = (w: number, h: number, type: THREE.TextureDataType = THREE.HalfFloatType): THREE.WebGLRenderTarget =>
  new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type, depthBuffer: false })

/** Scene in linear light, then occlusion, glow and one film-like conversion to the screen. */
export class PostPipeline {
  private scene: THREE.WebGLRenderTarget
  private occlusion: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private glow: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  private readonly quadScene = new THREE.Scene()
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly materials: Record<'occlusion' | 'blur' | 'glow' | 'final', THREE.ShaderMaterial>

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly samples: number, private readonly useOcclusion: boolean) {
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false })
    const depth = () => ({ tDepth: { value: null }, uInverse: { value: new THREE.Matrix4() }, uNear: { value: 0.1 }, uFar: { value: 100 } })
    this.materials = {
      occlusion: make(OCCLUSION, { ...depth(), uTexel: { value: new THREE.Vector2() }, uFull: { value: new THREE.Vector2() }, uScale: { value: 1 } }),
      blur: make(BLUR, { ...depth(), tInput: { value: null }, uStep: { value: new THREE.Vector2() } }),
      glow: make(GLOW, { tInput: { value: null }, uStep: { value: new THREE.Vector2() }, uFirst: { value: 0 } }),
      final: make(FINAL, {
        ...depth(), tColor: { value: null }, tOcclusion: { value: null }, tGlow: { value: null }, uOcclusion: { value: useOcclusion ? 1 : 0 },
        uFogDensity: { value: 0.03 }, uTime: { value: 0 }, uExposure: { value: 1 }, uWarm: { value: 0 }, uSize: { value: new THREE.Vector2() },
      }),
    }
    this.quad.frustumCulled = false
    this.quadScene.add(this.quad)
    ;[this.scene, this.occlusion, this.glow] = this.allocate(1, 1)
  }

  private allocate(w: number, h: number): [THREE.WebGLRenderTarget, typeof this.occlusion, typeof this.glow] {
    const scene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples })
    scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    const [hw, hh, gw, gh] = [w >> 1, h >> 1, w >> 2, h >> 2]
    return [scene, [target(hw, hh, THREE.UnsignedByteType), target(hw, hh, THREE.UnsignedByteType)], [target(gw, gh), target(gw, gh)]]
  }

  private release(): void {
    this.scene.depthTexture?.dispose()
    for (const t of [this.scene, ...this.occlusion, ...this.glow]) t.dispose()
  }

  dispose(): void {
    this.release()
    for (const material of Object.values(this.materials)) material.dispose()
    this.quad.geometry.dispose()
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.release()
    ;[this.scene, this.occlusion, this.glow] = this.allocate(Math.floor(width * pixelRatio), Math.floor(height * pixelRatio))
  }

  private pass(material: THREE.ShaderMaterial, output: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material
    this.renderer.setRenderTarget(output)
    this.renderer.render(this.quadScene, this.quadCamera)
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, look: { readonly fogDensity: number; readonly exposure: number; readonly time: number }): void {
    const { renderer, materials } = this
    renderer.setRenderTarget(this.scene)
    renderer.render(scene, camera)
    const shadows = renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate = false
    for (const m of [materials.occlusion, materials.blur, materials.final]) {
      m.uniforms.tDepth!.value = this.scene.depthTexture
      m.uniforms.uInverse!.value.copy(camera.projectionMatrixInverse)
      m.uniforms.uNear!.value = camera.near
      m.uniforms.uFar!.value = camera.far
    }
    if (this.useOcclusion) {
      const [a, b] = this.occlusion
      materials.occlusion.uniforms.uTexel!.value.set(1 / a.width, 1 / a.height)
      materials.occlusion.uniforms.uFull!.value.set(1 / this.scene.width, 1 / this.scene.height)
      materials.occlusion.uniforms.uScale!.value = camera.projectionMatrix.elements[5]! * 0.5
      this.pass(materials.occlusion, a)
      this.blur(materials.blur, a, b)
    }
    const [g, h] = this.glow
    materials.glow.uniforms.uFirst!.value = 1
    this.spread(materials.glow, this.scene.texture, g, 1 / g.width, 0)
    materials.glow.uniforms.uFirst!.value = 0
    this.spread(materials.glow, g.texture, h, 0, 1 / g.height)
    this.spread(materials.glow, h.texture, g, 2.6 / g.width, 0)
    this.spread(materials.glow, g.texture, h, 0, 2.6 / g.height)
    const f = materials.final.uniforms
    f.tColor!.value = this.scene.texture
    f.tOcclusion!.value = this.occlusion[0].texture
    f.tGlow!.value = h.texture
    f.uFogDensity!.value = look.fogDensity
    f.uExposure!.value = look.exposure
    f.uTime!.value = look.time
    this.pass(materials.final, null)
    renderer.shadowMap.autoUpdate = shadows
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
