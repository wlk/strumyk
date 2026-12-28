import * as THREE from 'three'
import { skyDistance, type EnvironmentState } from '../config/environment'
import { clamp, lerp, type Vec3 } from '../core/math'
import { createRandom } from '../core/random'
import type { AnyRow } from '../core/rolling'
import type { GameEvent, Simulation } from '../game/simulation'
import { STEP } from '../physics/physicsWorld'
import { DriftingLeaves } from '../sim/drift'
import type { Bone } from '../player/skeleton'
import { daylightAt, isSheltered } from '../world/daylight'
import type { Layout, TreePlacement } from '../world/layout'
import { growMushrooms } from '../world/mushrooms'
import { bedHeight, centerZ, halfWidth, WORLD } from '../world/stream'
import { AnimalRenderer } from './animals/animalRenderer'
import { InsectRenderer } from './animals/insectRenderer'
import { Effects, treesNear } from './effects'
import { adaptEyes, settledEyes } from './eyes'
import { FloatingLeaves } from './floatingLeaves'
import { GroundCover } from './groundCover'
import { DugMap } from './dugMap'
import { loadSkins } from './head/skinGeometry'
import { BootMarkMap } from './bootMarkMap'
import { Boulders } from './boulders'
import { riseAbove, THIN } from './mist'
import { createFallenWood, ItemRenderer } from './objects'
import { Particles, Precipitation } from './particles'
import { CompanionsView } from './companionsView'
import { LeafFallView } from './leafFallView'
import { LitterView } from './litterView'
import { MushroomsView } from './mushrooms/mushroomsView'
import { PlayerView } from './playerView'
import { PostPipeline } from './post'
import type { QualityPreset } from './quality'
import { Reflection } from './reflection'
import { RuinsView } from './ruins'
import { createSpotDetails } from './spotDetails'
import { fieldOfView, pixelRatio, Sharpness } from './screenFit'
import { installShaderChunks, shared } from './shaderKit'
import { Sky } from './sky'
import { Terrain } from './terrainMesh'
import { createNoiseTextures, type NoiseTextures } from './noiseTextures'
import { loadTextures, type GameTextures } from './textures'
import { TreeRenderer } from './treeRenderer'
import { WaterSurface } from './waterSurface'
import { WetMap } from './wetMap'

const NEAR = 0.08
const FAR = 190
const SETTLED = 0.002
/** Leaves on the water, up to this far up and down the stream, metres. */
const LEAF_COUNT = 300
const LEAF_REACH = 45
/** The ring around a leaf that comes down on the water. */
const LEAF_RING = 0.16
/** Time for new pieces of the surroundings in one picture, milliseconds. */
const MAKING = 2.5
/** After a jump over more than this many metres everything is made at once. */
const JUMP = 24
const SHADOW_SUN = 0.4
/** Leaves per metre of the setting that draws all of the ivy. */
const LUSH = 30
/** With fewer leaves than this share the ivy looks like large paper stars. */
const SPARSE = 0.55

export interface Pose {
  readonly eye: THREE.Vector3
  /** The eyes while the head is held level: the body hangs below them. */
  readonly level: Vec3
  readonly yaw: number
  readonly pitch: number
  readonly roll: number
}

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
  readonly camera = new THREE.PerspectiveCamera(fieldOfView(1), 1, NEAR, FAR)
  readonly particles: Particles
  private readonly scene = new THREE.Scene()
  private readonly sky: Sky
  private readonly terrain: Terrain
  private readonly boulders: Boulders
  private readonly trees: TreeRenderer
  private readonly ground: GroundCover
  readonly mushrooms: MushroomsView
  readonly litter: LitterView
  readonly leafFall: LeafFallView
  private readonly items: ItemRenderer
  readonly body = new PlayerView()
  private readonly spot = new THREE.Vector3()
  private mist = 0
  /** The other players of the room. They are also seen in the water. */
  readonly others: CompanionsView
  private readonly ruins: RuinsView
  /** Fungi and sawn ends at the places of the photos 3 to 11. */
  private readonly spotDetails: THREE.Group
  private readonly animals: AnimalRenderer
  private readonly insects: InsectRenderer
  private readonly surface: WaterSurface
  private readonly dug: DugMap
  private readonly bootMarks: BootMarkMap
  private readonly wetMarks: WetMap
  /** Pieces of the surroundings that are made while the player walks, the most important ones first. */
  private readonly rows: readonly AnyRow[]
  private madeFor = Infinity
  private readonly noise: NoiseTextures = createNoiseTextures()
  private readonly drift: DriftingLeaves
  private readonly floating: FloatingLeaves
  private readonly weather: Precipitation
  private readonly effects: Effects
  private readonly post: PostPipeline
  private readonly reflection: Reflection
  private readonly hiddenInMirror: readonly THREE.Object3D[]
  private readonly sharpness: Sharpness | null
  /** CSS pixels, and drawn pixels for each of them. */
  private size = { width: 0, height: 0, ratio: 0 }
  private near: readonly TreePlacement[] = []
  private frame = 0
  /** How far the eyes got used to the dark. 0 = not looked yet. */
  private eyes = 0

  static async create(canvas: HTMLCanvasElement, sim: Simulation, layout: Layout, preset: QualityPreset, renderer = createRenderer(canvas)): Promise<GameView> {
    // A guest shall see the others as soon as the walk begins. What fails here is tried again when they are drawn.
    if (sim.companions.expected) loadSkins().catch(() => undefined)
    const textures = await loadTextures(preset.textureSize, Math.min(8, renderer.capabilities.getMaxAnisotropy()))
    return new GameView(renderer, sim, layout, preset, textures)
  }

  private constructor(readonly renderer: THREE.WebGLRenderer, private readonly sim: Simulation, layout: Layout,
    private readonly preset: QualityPreset, private readonly textures: GameTextures) {
    installShaderChunks(renderer)
    this.others = new CompanionsView(loadSkins, (group) => this.compiled(group))
    this.sharpness = preset.adaptive ? new Sharpness() : null
    shared.uAlbedo.value = textures.albedo
    shared.uRelief.value = textures.relief
    shared.uNoise.value = this.noise.value
    shared.uFbm.value = this.noise.fbm
    this.sky = new Sky(renderer, this.scene, preset.shadowSize)
    this.dug = new DugMap(sim.ground)
    this.bootMarks = new BootMarkMap(sim.marks)
    this.wetMarks = new WetMap(sim.wetMarks)
    this.surface = new WaterSurface(sim.water.sim, sim.ground, sim.ice, sim.silt, preset.reflectionSize)
    this.terrain = new Terrain(sim.trees, preset.terrainCell)
    this.boulders = new Boulders(layout.boulders)
    this.trees = new TreeRenderer(layout.trees, sim.trees, textures.sprays, preset.nearTrees)
    this.ground = new GroundCover(textures.leaves, preset.leavesPerMetre, preset.litter.reach)
    this.litter = new LitterView(textures.leaves, sim, preset.litter)
    this.leafFall = new LeafFallView(textures.leaves, sim, preset.leafFall, (x, z) => this.litter.loftSeen(x, z), (x, z) => this.surface.addRing(x, z, LEAF_RING))
    this.mushrooms = new MushroomsView(growMushrooms(layout))
    this.rows = [...this.terrain.rows, ...this.ground.rows, this.mushrooms.row]
    this.items = new ItemRenderer(layout.items)
    this.animals = new AnimalRenderer(preset.furLayers)
    this.insects = new InsectRenderer((x, z) => Math.max(sim.water.sim.surfaceAt(x, z) ?? -Infinity, sim.ground.heightAt(x, z)))
    this.particles = new Particles(Math.floor(5000 * preset.particles))
    const random = createRandom(12)
    const spawn = () => {
      const x = clamp(this.camera.position.x + (random() * 2 - 1) * LEAF_REACH, WORLD.minX + 6, WORLD.maxX - 6)
      return { x, z: centerZ(x) + (random() - 0.5) * halfWidth(x) }
    }
    this.drift = new DriftingLeaves(LEAF_COUNT, spawn, random)
    this.floating = new FloatingLeaves(textures.leaves, this.drift.poses)
    this.weather = new Precipitation(preset.particles)
    this.effects = new Effects(layout.trees, this.particles, this.leafFall.fall, sim.water.sim, sim.ground, this.surface, preset.particles)
    this.post = new PostPipeline(renderer, preset.samples, preset.occlusion)
    this.reflection = new Reflection(renderer, this.surface.probe, this.surface.probePosition)
    this.ruins = new RuinsView(layout.ruins, Math.min(1, Math.max(SPARSE, preset.leavesPerMetre / LUSH)))
    this.spotDetails = createSpotDetails(layout.spots)
    this.scene.add(
      this.terrain.group, this.ruins.group, createFallenWood(layout.wood), this.spotDetails, this.boulders.group, this.trees.group, this.ground.group, this.mushrooms.group, this.litter.group,
      this.items.group, this.body.group, this.others.group, this.animals.group, this.insects.group, this.surface.mesh, this.floating.mesh, this.leafFall.mesh, this.particles.mesh, this.weather.rain, this.weather.snow,
    )
    this.hiddenInMirror = [
      this.surface.mesh, this.floating.mesh, this.leafFall.mesh, this.particles.mesh, this.weather.rain, this.weather.snow, this.ground.group, this.mushrooms.group, this.litter.group, this.items.group,
      this.ruins.details, this.spotDetails, this.body.group, this.animals.group, this.insects.group,
    ]
    this.camera.rotation.order = 'YXZ'
  }

  get gpu(): string {
    const gl = this.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  }

  /** False while it still makes what it is about to need: that may stop the picture for a moment. */
  get isReady(): boolean { return this.others.isReady }

  get drawInfo(): { readonly calls: number; readonly triangles: number } {
    const { calls, triangles } = this.renderer.info.render
    return { calls, triangles }
  }

  /** Where a joint of the player is in the picture, -1..1, or null behind the camera. */
  onScreen(bone: Bone): { readonly x: number; readonly y: number } | null { return this.inPicture(this.body.placeOf(bone)) }

  /** Where a place of the forest is in the picture: -1..1 from the left and from the bottom, beyond that outside of it. Null behind the camera. */
  inPicture({ x, y, z }: Vec3): { readonly x: number; readonly y: number } | null {
    const place = this.spot.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse)
    if (place.z >= 0) return null
    place.applyMatrix4(this.camera.projectionMatrix)
    return { x: place.x, y: place.y }
  }

  resize(width: number, height: number): void {
    const ratio = pixelRatio(this.preset, { width, height, density: devicePixelRatio }) * (this.sharpness?.scale ?? 1)
    // Window and page both report changes, and every change means new buffers.
    if (this.size.width === width && this.size.height === height && this.size.ratio === ratio) return
    this.size = { width, height, ratio }
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(width, height, false)
    this.post.resize(width, height, ratio)
    this.camera.aspect = Math.max(1, width) / Math.max(1, height)
    this.camera.fov = fieldOfView(this.camera.aspect)
    this.camera.updateProjectionMatrix()
    shared.uPixel.value = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / (Math.max(1, height) * ratio)
  }

  /** Butterflies, demoiselles and bumblebees in the picture. */
  get insectCount(): number { return this.insects.count }

  /** Call before every physics step. */
  beforeStep(): void { this.items.beforeStep(this.sim.physics.nearby) }

  handle(events: readonly GameEvent[]): void {
    for (const event of events) {
      this.effects.handle(event, this.sim.environment)
      if (event.type === 'splash' && event.itemId !== null) this.items.markWet(event.itemId)
    }
  }

  /** Has the shaders of something built while pictures go on. Resolves when they are ready. */
  private compiled(group: THREE.Object3D): Promise<unknown> {
    // Everything is drawn into a texture first. A shader that writes onto the screen itself would be another one.
    const { renderer, camera, scene } = this
    renderer.setRenderTarget(this.surface.probe)
    // Firefox does not tell when a shader is ready, and three.js would complain about that: there the first drawing waits for it.
    const canTell = renderer.extensions.has('KHR_parallel_shader_compile')
    const ready = canTell ? renderer.compileAsync(group, camera, scene) : Promise.resolve(renderer.compile(group, camera, scene))
    renderer.setRenderTarget(null)
    return ready
  }

  render(pose: Pose, alpha: number, dt: number): void {
    const { sim, camera, scene } = this
    const env = this.seenFrom(pose.eye)
    this.mist = env.fogDensity
    this.frame++
    if (this.sharpness?.tick(dt)) this.resize(this.size.width, this.size.height)
    this.renderer.info.reset()
    shared.uTime.value += dt
    this.applyEnvironment(env, dt)
    camera.position.copy(pose.eye)
    camera.rotation.set(pose.pitch, pose.yaw, pose.roll)
    camera.updateMatrixWorld()

    const sight = { x: pose.eye.x, z: pose.eye.z, yaw: pose.yaw }
    const arrived = this.prepare(sight.x)
    this.terrain.update()
    this.boulders.assign(sight)
    this.trees.assign(pose.eye, pose.yaw)
    this.trees.update((id) => sim.forest.motion(id), (id) => sim.forest.load(id), env.foliage, env.understorey)
    this.ground.update(env)
    this.mushrooms.update(env)
    this.items.update(sim.physics.nearby, { alpha, dt, cover: (place) => (isSheltered(place) ? 0 : env.snowCover), snowOn: (id) => sim.snow.of(id) }, sight)
    this.body.update(sim, pose, (item) => this.items.poseOf(item, alpha), alpha, dt, env.sunIntensity > SHADOW_SUN)
    this.others.update(sim, (item) => this.items.poseOf(item, alpha), alpha, dt, env.sunIntensity > SHADOW_SUN)
    this.litter.update(dt, pose.eye, this.body.soles, this.others.boots, env)
    this.leafFall.update(dt, pose.eye, this.body.soles, this.others.boots, env)
    this.ruins.update(pose.eye, env, sim.birdsUp === null ? null : sim.time + alpha * STEP - sim.birdsUp)
    this.animals.update(sim.wildlife.animals, alpha, dt, pose.eye)
    this.insects.update(Math.min(dt, 0.05), pose.eye, sim.insects)
    this.surface.update(dt, pose.eye.x)
    this.bootMarks.update(pose.eye.x)
    this.wetMarks.update(pose.eye.x, pose.eye.z, dt)
    this.drift.update(Math.min(dt, 0.05), sim.water.sim, pose.eye.x, LEAF_REACH + 3)
    this.floating.update(0.35 + env.understorey * 0.25 + env.foliage * 0.4 - env.snowCover * 0.25 - env.ice * 0.6)
    if (this.frame % 20 === 1) this.near = treesNear(sim.trees, pose.eye.x, pose.eye.z)
    this.effects.update(Math.min(dt, 0.05), env, sim.forest, this.near)
    this.weather.update(env.rainRate, env.snowRate)

    this.adaptTo(pose.eye, env, dt)
    this.sky.follow(pose.eye)
    this.renderer.shadowMap.needsUpdate = this.frame < 3 || (env.sunIntensity > SHADOW_SUN ? this.frame % 2 === 0 : this.frame % 120 === 0)
    // The first picture of a place needs a complete mirror image; later one side every other frame is enough.
    if (arrived || this.frame % 2 === 0) this.litter.leaveOut(() => this.reflection.update(this.renderer, scene, this.mirrorPoint(pose), this.hiddenInMirror, arrived))
    this.post.render(scene, camera, { fogDensity: env.fogDensity, exposure: env.exposure * this.eyes, time: shared.uTime.value })
  }

  /** How thick the mist was in the last picture. What is written over the picture fades where the picture does. */
  get fogDensity(): number { return this.mist }

  /** The mist lies low: from high up one looks over a part of it. */
  private seenFrom(eye: THREE.Vector3): EnvironmentState {
    const env = this.sim.environment
    const rise = riseAbove(eye.y - this.sim.ground.heightAt(eye.x, eye.z))
    return rise === 0 ? env : { ...env, fogDensity: env.fogDensity * lerp(1, THIN, rise) }
  }

  private adaptTo(eye: THREE.Vector3, env: EnvironmentState, dt: number): void {
    const [red, green, blue] = env.skyTop
    const settled = settledEyes(daylightAt(eye), ((red + green + blue) / 3) * env.ambientIntensity * env.exposure)
    this.eyes = this.eyes === 0 ? settled : adaptEyes(this.eyes, settled, dt)
  }

  /** Make what comes into reach and give up what is left behind. Returns whether the player just arrived from far away. */
  private prepare(x: number): boolean {
    this.dug.follow(x)
    for (const row of this.rows) row.follow(x)
    const all = Math.abs(x - this.madeFor) > JUMP
    this.madeFor = x
    const until = performance.now() + MAKING
    const isTimeUp = () => !all && performance.now() > until
    for (const row of this.rows) {
      row.work(isTimeUp)
      if (isTimeUp()) break
    }
    return all
  }

  /** On the stream, a little ahead of the player: the reflections there matter most. */
  private mirrorPoint({ eye, yaw }: Pose): THREE.Vector3 {
    const x = Math.min(WORLD.maxX, Math.max(WORLD.minX, eye.x - Math.sin(yaw) * 2.5))
    const z = centerZ(x)
    return new THREE.Vector3(x, Math.max(bedHeight(x) + 0.35, (this.sim.water.sim.surfaceAt(x, z) ?? -Infinity) + 0.25), z)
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
    this.animals.dispose()
    this.body.dispose()
    this.others.dispose()
    this.terrain.dispose()
    this.ground.dispose()
    this.mushrooms.dispose()
    this.litter.dispose()
    this.surface.dispose()
    this.dug.dispose()
    this.bootMarks.dispose()
    this.wetMarks.dispose()
    for (const texture of [...Object.values(this.textures), ...Object.values(this.noise)] as THREE.Texture[]) texture.dispose()
    this.post.dispose()
    this.sky.dispose()
  }
}
