import * as THREE from 'three'
import { skyDistance, type EnvironmentState } from '../config/environment'
import type { Quality } from '../config/settings'
import { lerp } from '../core/math'
import { createRandom } from '../core/random'
import type { GameEvent, Simulation } from '../game/simulation'
import { STEP } from '../physics/physicsWorld'
import { DriftingLeaves } from '../sim/drift'
import { daylightAt, isSheltered } from '../world/daylight'
import type { Layout, TreePlacement } from '../world/layout'
import { bedHeight, centerZ, halfWidth, WORLD } from '../world/stream'
import { Effects, treesNear } from './effects'
import { adaptEyes, settledEyes } from './eyes'
import { FloatingLeaves } from './floatingLeaves'
import { GroundCover } from './groundCover'
import { bindDugMap } from './dugMap'
import { createBoulders, createFallenWood, ItemRenderer } from './objects'
import { Particles, Precipitation } from './particles'
import { PostPipeline } from './post'
import { QUALITY, type QualityPreset } from './quality'
import { Reflection } from './reflection'
import { riseAbove, THIN } from './mist'
import { RuinsView } from './ruins'
import { installFog, shared } from './shaderKit'
import { Sky } from './sky'
import { createTerrain } from './terrainMesh'
import { loadTextures, type GameTextures } from './textures'
import { TreeRenderer } from './treeRenderer'
import { WaterSurface } from './waterSurface'

const FIELD_OF_VIEW = 68
const NEAR = 0.08
const FAR = 190
const SETTLED = 0.002
const LEAF_COUNT = 520
const SHADOW_SUN = 0.4
/** Leaves per metre of the setting that draws all of the ivy. */
const LUSH = 30
/** With fewer leaves than this share the ivy looks like large paper stars. */
const SPARSE = 0.55

export interface Pose { readonly eye: THREE.Vector3; readonly yaw: number; readonly pitch: number; readonly roll: number }

const createRenderer = (canvas: HTMLCanvasElement): THREE.WebGLRenderer => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false })
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.info.autoReset = false
  return renderer
}

/** Everything visible. Reads the simulation, never changes it. */
export class GameView {
  readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, NEAR, FAR)
  readonly particles: Particles
  private readonly scene = new THREE.Scene()
  private readonly sky: Sky
  private readonly trees: TreeRenderer
  private readonly ground: GroundCover
  private readonly items: ItemRenderer
  private readonly ruins: RuinsView
  private readonly surface: WaterSurface
  private readonly releaseDugMap: () => void
  private readonly drift: DriftingLeaves
  private readonly floating: FloatingLeaves
  private readonly weather: Precipitation
  private readonly effects: Effects
  private readonly post: PostPipeline
  private readonly reflection: Reflection
  private readonly hiddenInMirror: readonly THREE.Object3D[]
  private near: readonly TreePlacement[] = []
  private frame = 0
  /** How far the eyes got used to the dark. 0 = not looked yet. */
  private eyes = 0

  static async create(canvas: HTMLCanvasElement, sim: Simulation, layout: Layout, quality: Quality, renderer = createRenderer(canvas)): Promise<GameView> {
    const preset = QUALITY[quality]
    const textures = await loadTextures(preset.textureSize, Math.min(8, renderer.capabilities.getMaxAnisotropy()))
    return new GameView(renderer, sim, layout, preset, textures)
  }

  private constructor(readonly renderer: THREE.WebGLRenderer, private readonly sim: Simulation, private readonly layout: Layout,
    private readonly preset: QualityPreset, private readonly textures: GameTextures) {
    installFog()
    shared.uAlbedo.value = textures.albedo
    shared.uRelief.value = textures.relief
    this.sky = new Sky(renderer, this.scene, preset.shadowSize)
    this.releaseDugMap = bindDugMap(sim.ground)
    this.surface = new WaterSurface(sim.water.sim, sim.ground, preset.reflectionSize)
    this.trees = new TreeRenderer(layout.trees, textures.sprays, preset.nearTrees)
    this.ground = new GroundCover(textures.leaves, preset.leavesPerMetre)
    this.items = new ItemRenderer([...sim.physics.items.values()])
    this.particles = new Particles(Math.floor(5000 * preset.particles), textures.leaves)
    const random = createRandom(12)
    const spawn = () => {
      const x = WORLD.minX + 6 + random() * (WORLD.maxX - WORLD.minX - 12)
      return { x, z: centerZ(x) + (random() - 0.5) * halfWidth(x) }
    }
    this.drift = new DriftingLeaves(LEAF_COUNT, spawn, random)
    this.floating = new FloatingLeaves(textures.leaves, this.drift.poses)
    this.weather = new Precipitation(preset.particles)
    this.effects = new Effects(layout.trees, this.particles, sim.water.sim, sim.ground, this.surface, preset.particles)
    this.post = new PostPipeline(renderer, preset.samples, preset.occlusion)
    this.reflection = new Reflection(renderer, this.surface.probe, this.surface.probePosition)
    this.ruins = new RuinsView(layout.ruins, Math.min(1, Math.max(SPARSE, preset.leavesPerMetre / LUSH)))
    this.scene.add(
      createTerrain(layout, preset.terrainCell), this.ruins.group, createFallenWood(layout.wood), createBoulders(layout.boulders), this.trees.group, this.ground.group,
      this.items.group, this.surface.mesh, this.floating.mesh, this.particles.mesh, this.weather.rain, this.weather.snow,
    )
    this.hiddenInMirror = [this.surface.mesh, this.floating.mesh, this.particles.mesh, this.weather.rain, this.weather.snow, this.ground.group, this.items.group, this.ruins.details]
    this.camera.rotation.order = 'YXZ'
  }

  get gpu(): string {
    const gl = this.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  }

  get drawInfo(): { readonly calls: number; readonly triangles: number } {
    const { calls, triangles } = this.renderer.info.render
    return { calls, triangles }
  }

  resize(width: number, height: number): void {
    const ratio = Math.min(devicePixelRatio, this.preset.pixelRatio)
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(width, height, false)
    this.post.resize(width, height, ratio)
    this.camera.aspect = width / Math.max(1, height)
    this.camera.updateProjectionMatrix()
    shared.uPixel.value = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2)) / (height * ratio)
  }

  /** Call before every physics step. */
  beforeStep(): void { this.items.beforeStep(this.sim.physics.items.values()) }

  handle(events: readonly GameEvent[]): void {
    for (const event of events) {
      this.effects.handle(event, this.sim.environment)
      if (event.type === 'splash' && event.itemId !== null) this.items.markWet(event.itemId)
    }
  }

  render(pose: Pose, alpha: number, dt: number): void {
    const { sim, camera, scene } = this
    const env = this.seenFrom(pose.eye)
    this.frame++
    this.renderer.info.reset()
    shared.uTime.value += dt
    this.applyEnvironment(env, dt)
    camera.position.copy(pose.eye)
    camera.rotation.set(pose.pitch, pose.yaw, pose.roll)
    camera.updateMatrixWorld()

    this.trees.assign(pose.eye, pose.yaw)
    this.trees.update((id) => sim.forest.motion(id), (id) => sim.forest.load(id), env.foliage, env.understorey)
    this.ground.update(pose.eye, env.snowCover < 0.92)
    this.items.update(alpha, dt, (place) => (isSheltered(place) ? 0 : env.snowCover), (id) => sim.snow.of(id))
    this.ruins.update(pose.eye, sim.birdsUp === null ? null : sim.time + alpha * STEP - sim.birdsUp)
    this.surface.update(dt, pose.eye.x)
    this.drift.update(Math.min(dt, 0.05), sim.water.sim)
    this.floating.update(0.35 + env.understorey * 0.25 + env.foliage * 0.4 - env.snowCover * 0.25 - env.ice * 0.6)
    if (this.frame % 20 === 1) this.near = treesNear(this.layout.trees, pose.eye.x, pose.eye.z)
    this.effects.update(Math.min(dt, 0.05), env, sim.forest, this.near)
    this.weather.update(env.rainRate, env.snowRate)

    const [red, green, blue] = env.skyTop
    const settled = settledEyes(daylightAt(pose.eye), ((red + green + blue) / 3) * env.ambientIntensity * env.exposure)
    this.eyes = this.eyes === 0 ? settled : adaptEyes(this.eyes, settled, dt)
    this.sky.follow(pose.eye)
    this.renderer.shadowMap.needsUpdate = this.frame < 3 || (env.sunIntensity > SHADOW_SUN ? this.frame % 2 === 0 : this.frame % 120 === 0)
    // The first picture needs a complete mirror image; later one side per frame is enough.
    this.reflection.update(this.renderer, scene, this.mirrorPoint(pose), this.hiddenInMirror, this.frame === 1 ? 6 : this.frame % 2)
    this.post.render(scene, camera, { fogDensity: env.fogDensity, exposure: env.exposure * this.eyes, time: shared.uTime.value })
  }

  /** The mist lies low: from high up one looks over a part of it. */
  private seenFrom(eye: THREE.Vector3): EnvironmentState {
    const env = this.sim.environment
    const rise = riseAbove(eye.y - this.sim.ground.heightAt(eye.x, eye.z))
    return rise === 0 ? env : { ...env, fogDensity: env.fogDensity * lerp(1, THIN, rise) }
  }

  /** On the stream, a little ahead of the player: the reflections there matter most. */
  private mirrorPoint({ eye, yaw }: Pose): THREE.Vector3 {
    const x = Math.min(WORLD.maxX, Math.max(WORLD.minX, eye.x - Math.sin(yaw) * 2.5))
    return new THREE.Vector3(x, bedHeight(x) + 0.35, centerZ(x))
  }

  private applyEnvironment(env: EnvironmentState, dt: number): void {
    shared.uWind.value = env.wind
    shared.uSnow.value = env.snowCover
    shared.uIce.value = env.ice
    shared.uSnowfall.value = env.snowRate
    shared.uWet.value = env.wetness
    shared.uRain.value = env.rainRate
    shared.uLitterTint.value.setRGB(...env.litterTint)
    shared.uHerbs.value = env.herbs
    shared.uFlowers.value = env.flowers
    shared.uLeafA.value.setRGB(...env.foliageColorA)
    shared.uLeafB.value.setRGB(...env.foliageColorB)
    this.sky.apply(env, dt, skyDistance(this.sim.environment, this.sim.targetEnvironment) > SETTLED)
    this.surface.apply(env)
    for (const mesh of [this.particles.mesh, this.weather.rain, this.weather.snow]) {
      const u = (mesh.material as THREE.ShaderMaterial).uniforms
      u.fogColor!.value.setRGB(...env.fogColor)
      u.fogDensity!.value = env.fogDensity
    }
  }

  /** Free the GPU before building a view with another quality. The renderer itself is kept. */
  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      object.geometry.dispose()
      for (const material of [object.material, object.customDepthMaterial ?? []].flat() as THREE.Material[]) material.dispose()
      if (object instanceof THREE.InstancedMesh) object.dispose()
    })
    this.surface.dispose()
    this.releaseDugMap()
    for (const texture of Object.values(this.textures) as THREE.Texture[]) texture.dispose()
    this.post.dispose()
    this.sky.dispose()
  }
}
