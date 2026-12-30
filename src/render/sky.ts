import * as THREE from 'three'
import { skyDistance, type EnvironmentState } from '../config/environment'
import { smoothstep } from '../core/math'
import { GLSL_NOISE, noiseUniforms, shared } from './shaderKit'
import { SUN_DIRECTION } from './sunShadow'

const FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform vec3 uHorizon, uTop, uGround, uSunColor, uSun;
uniform float uClouds, uSunPower, uTime, uHaze;
${GLSL_NOISE}
void main(){
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uTop, 1.0 - exp(-up * mix(4.5, 1.6, uHaze)));
  float s = max(dot(d, normalize(uSun)), 0.0);
  float clear = 1.0 - uClouds;
  vec2 p = d.xz / (up + 0.12) * 0.9 + uTime * 0.004;
  float n = fbm(p) * 0.65 + fbm(p * 2.7 + 5.0) * 0.35;
  if (d.y > 0.02 && uClouds > 0.02) {
    float cover = smoothstep(0.62 - uClouds * 0.45, 0.85 - uClouds * 0.3, n);
    vec3 cloud = mix(uHorizon * 1.12, uHorizon * 0.82, smoothstep(0.4, 0.8, n));
    col = mix(col, cloud, cover * smoothstep(0.02, 0.25, d.y) * (0.35 + 0.65 * min(1.0, clear * 1.3)));
  }
  col += uSunColor * (pow(s, 6.0) * 0.12 + pow(s, 48.0) * 0.35) * (0.1 + clear) * min(uSunPower, 1.5);
  #ifdef SHOW_DISC
  col += uSunColor * smoothstep(0.99955, 0.9998, s) * 24.0 * clear * clear;
  #endif
  // Light bounced off the forest floor, so undersides are not black.
  col = mix(col, uGround, smoothstep(0.02, -0.16, d.y));
  gl_FragColor = vec4(col, 1.0);
}`

const makeMaterial = (disc: boolean): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    defines: disc ? { SHOW_DISC: 1 } : {},
    uniforms: {
      uHorizon: { value: new THREE.Color() }, uTop: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() }, uSun: shared.uSun, uSunPower: shared.uSunPower, uTime: shared.uTime,
      uClouds: { value: 1 }, uHaze: { value: 1 }, ...noiseUniforms,
    },
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: FRAGMENT,
  })

/**
 * The light from the sky is made anew when the sky has changed by so much, but after so many seconds at the earliest, and after so
 * many anyway. When a shower comes up by itself that is once every few seconds, and not four times a second for minutes.
 */
const PROBE = { change: 0.012, soonest: 0.25, latest: 20 } as const
/** The sun has to be this strong before shadows far away show, and this strong until they are as dark as those close by. */
const FAR_SUN = { from: 0.8, full: 1.8 } as const

/** Sky dome, sun, and the image-based light made from the sky. */
export class Sky {
  readonly dome: THREE.Mesh
  readonly sun: THREE.DirectionalLight
  private readonly probeScene = new THREE.Scene()
  private readonly probeDome: THREE.Mesh
  private readonly pmrem: THREE.PMREMGenerator
  private probe: THREE.WebGLRenderTarget | null = null
  /** The sky that the probe was made of. */
  private probed: EnvironmentState | null = null
  private age = Infinity

  constructor(renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, shadow: THREE.DirectionalLightShadow) {
    const geometry = new THREE.IcosahedronGeometry(1, 4)
    this.dome = new THREE.Mesh(geometry, makeMaterial(true))
    this.dome.frustumCulled = false
    this.dome.renderOrder = -10
    this.probeDome = new THREE.Mesh(geometry, makeMaterial(false))
    this.probeDome.frustumCulled = false
    this.probeScene.add(this.probeDome)
    this.pmrem = new THREE.PMREMGenerator(renderer)

    shared.uSun.value.copy(SUN_DIRECTION)
    this.sun = new THREE.DirectionalLight(0xffffff, 1)
    this.sun.castShadow = true
    this.sun.shadow = shadow
    this.sun.position.copy(SUN_DIRECTION)
    scene.add(this.dome, this.sun, this.sun.target)
    const fog = new THREE.FogExp2(0xffffff, 0.03)
    scene.fog = fog
    // The mirror image is drawn no further up than there can be water. Waves smear it a little across that line, and what lies there must not be black.
    scene.background = fog.color
  }

  apply(env: EnvironmentState, dt: number): void {
    const snow = env.snowCover
    const ground = new THREE.Color(0.17, 0.135, 0.11).lerp(new THREE.Color(0.55, 0.58, 0.63), snow * 0.8)
    for (const mesh of [this.dome, this.probeDome]) {
      const u = (mesh.material as THREE.ShaderMaterial).uniforms
      u.uHorizon!.value.setRGB(...env.fogColor)
      u.uTop!.value.setRGB(...env.skyTop)
      u.uSunColor!.value.setRGB(...env.sunColor)
      u.uGround!.value.copy(mesh === this.dome ? new THREE.Color().setRGB(...env.fogColor) : ground)
      u.uClouds!.value = env.clouds
      u.uHaze!.value = Math.min(1, env.fogDensity / 0.03)
    }
    const fog = this.scene.fog as THREE.FogExp2
    fog.color.setRGB(...env.fogColor)
    fog.density = env.fogDensity
    this.sun.color.setRGB(...env.sunColor)
    this.sun.intensity = env.sunIntensity
    shared.uSunPower.value = env.sunIntensity / 4.6
    shared.uFarSun.value = smoothstep(FAR_SUN.from, FAR_SUN.full, env.sunIntensity)
    this.scene.environmentIntensity = env.ambientIntensity
    this.age += dt
    const isOld = this.probed === null || skyDistance(env, this.probed) > PROBE.change
    if (this.age > (isOld ? PROBE.soonest : PROBE.latest)) this.refreshProbe(env)
  }

  private refreshProbe(env: EnvironmentState): void {
    this.age = 0
    this.probed = env
    const next = this.pmrem.fromScene(this.probeScene, 0.02, 0.1, 10)
    this.probe?.dispose()
    this.probe = next
    this.scene.environment = next.texture
  }

  /** The sun throws shadows that one sees from far away. */
  get hasFarShadows(): boolean { return shared.uFarSun.value > 0 }

  dispose(): void {
    ;(this.probeDome.material as THREE.Material).dispose()
    this.probe?.dispose()
    this.pmrem.dispose()
    this.sun.dispose()
  }
}
