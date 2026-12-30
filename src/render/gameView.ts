import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { clamp, lerp, type Vec3 } from '../core/math'
import type { GameEvent } from '../game/events'
import type { Simulation } from '../game/simulation'
import { daylightAt } from '../world/daylight'
import type { Layout } from '../world/layout'
import { bedHeight, centerZ, halfWidth, WORLD } from '../world/stream'
import { Eyes } from './eyes'
import { SEEN_BY } from './layers'
import { Making } from './making'
import { riseAbove, THIN } from './mist'
import { createNoiseTextures, type NoiseTextures } from './noiseTextures'
import { LitterPart } from './parts/litterPart'
import { PARTS } from './parts/parts'
import { Studio, type Frame, type Pose, type ViewPart, type ViewPartType } from './parts/studio'
import { WaterPart } from './parts/waterPart'
import { PostPipeline } from './post'
import type { QualityPreset } from './quality'
import { asMirrored, Reflection } from './reflection'
import { fieldOfView, pixelRatio, Sharpness } from './screenFit'
import { installShaderChunks, shared } from './shaderKit'
import { shareEnvironment } from './shareEnvironment'
import { Sky } from './sky'
import { floorAhead, levelAhead, type Surface } from './stillMirror'
import { SunShadow } from './sunShadow'
import { texturesOf, type GameTextures, type TextureOrder } from './textures'
import { Upkeep } from './upkeep'

export type { Pose } from './parts/studio'

const NEAR = 0.08
const FAR = 190
/** Strength of the sun from which on shadows are worth their time. */
const SHADOW_SUN = 0.4
/** The mirror image is made so far ahead of the player, and so far above bed and water, metres. */
const MIRROR = { ahead: 2.5, aboveBed: 0.35, aboveWater: 0.25 } as const

const createRenderer = (canvas: HTMLCanvasElement): THREE.WebGLRenderer => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false })
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.info.autoReset = false
  return renderer
}

const freeMeshes = (scene: THREE.Scene): void => scene.traverse((object) => {
  if (!(object instanceof THREE.Mesh)) return
  object.geometry.dispose()
  for (const material of [object.material, object.customDepthMaterial ?? []].flat() as THREE.Material[]) material.dispose()
  if (object instanceof THREE.InstancedMesh) object.dispose()
})

/**
 * Everything visible. What there is to see is told by `PARTS`, one file for each part; here they come together under one sky
 * and in one camera. Reads the simulation, never changes it.
 */
export class GameView {
  readonly camera = new THREE.PerspectiveCamera(fieldOfView(1), 1, NEAR, FAR)
  private readonly scene = new THREE.Scene()
  private readonly studio: Studio
  private readonly parts: readonly ViewPart[]
  private readonly making: Making
  private readonly hiddenInMirror: readonly THREE.Object3D[]
  private readonly hiddenInCube: readonly THREE.Object3D[]
  private readonly noise: NoiseTextures = createNoiseTextures()
  private readonly sky: Sky
  private readonly shadow: SunShadow
  private readonly upkeep = new Upkeep()
  private readonly post: PostPipeline
  private readonly reflection: Reflection
  private readonly sharpness: Sharpness | null
  private readonly eyes = new Eyes()
  private readonly spot = new THREE.Vector3()
  /** CSS pixels, and drawn pixels for each of them. */
  private size = { width: 0, height: 0, ratio: 0 }
  private mist = 0
  private hasPrograms = false

  /** `ordered`: textures of the size that the preset asks for. */
  static async create(canvas: HTMLCanvasElement, sim: Simulation, layout: Layout, preset: QualityPreset, ordered: TextureOrder, renderer = createRenderer(canvas)): Promise<GameView> {
    const textures = await texturesOf(ordered, Math.min(8, renderer.capabilities.getMaxAnisotropy()))
    return new GameView(renderer, sim, layout, preset, textures)
  }

  private constructor(readonly renderer: THREE.WebGLRenderer, private readonly sim: Simulation, layout: Layout,
    private readonly preset: QualityPreset, private readonly textures: GameTextures) {
    installShaderChunks(renderer)
    this.sharpness = preset.adaptive ? new Sharpness() : null
    shared.uAlbedo.value = textures.albedo
    shared.uRelief.value = textures.relief
    shared.uNoise.value = this.noise.value
    shared.uFbm.value = this.noise.fbm
    this.shadow = new SunShadow(preset.shadowSize, preset.farShadowSize)
    this.sky = new Sky(renderer, this.scene, this.shadow)
    for (const layer of SEEN_BY.eyes) this.camera.layers.enable(layer)
    this.studio = new Studio(sim, layout, preset, textures, this.camera, (group) => this.compiled(group), renderer)
    this.parts = PARTS.map((type) => this.get(type))
    this.making = new Making(this.parts.flatMap(({ rows }) => rows ?? []))
    this.hiddenInMirror = this.parts.flatMap(({ hiddenInMirror }) => hiddenInMirror ?? [])
    this.hiddenInCube = [...this.hiddenInMirror, ...this.parts.flatMap(({ hiddenInCube }) => hiddenInCube ?? [])]
    for (const { objects } of this.parts) if (objects) this.scene.add(...objects)
    const { surface } = this.get(WaterPart)
    this.reflection = new Reflection(renderer, surface.probe, surface.probePosition)
    this.post = new PostPipeline(renderer, preset.samples, preset.occlusion, this.parts.flatMap(({ onLens }) => onLens ?? []))
    this.camera.rotation.order = 'YXZ'
  }

  /** A part of the picture, by its class. */
  get<T extends ViewPart>(type: ViewPartType<T>): T { return this.studio.get(type) }

  get gpu(): string {
    const gl = this.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  }

  /** False while a part of it still makes what it is about to need. */
  get isReady(): boolean { return this.parts.every(({ isReady }) => isReady !== false) }

  get drawInfo(): { readonly calls: number; readonly triangles: number } {
    const { calls, triangles } = this.renderer.info.render
    return { calls, triangles }
  }

  /** How thick the mist was in the last picture. What is written over the picture fades where the picture does. */
  get fogDensity(): number { return this.mist }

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

  /** For the next picture nothing of the last ones is used, as when the eyes have just arrived from far away. */
  forget(): void { this.making.forget() }

  /** Call before every physics step. */
  beforeStep(): void { for (const part of this.parts) part.beforeStep?.() }

  handle(events: readonly GameEvent[]): void { for (const event of events) for (const part of this.parts) part.handle?.(event) }

  render(pose: Pose, alpha: number, dt: number, unseen = false): void {
    const { renderer, scene, camera } = this
    if (this.sharpness?.tick(dt)) this.resize(this.size.width, this.size.height)
    renderer.info.reset()
    shared.uTime.value += dt
    const frame = this.look(pose, alpha, dt, unseen)
    const { env } = frame
    shareEnvironment(env)
    this.sky.apply(env, dt)
    this.shadow.follow(pose.eye, pose.yaw, this.sim.ground.heightAt(pose.eye.x, pose.eye.z))
    if (!this.hasPrograms) this.askForPrograms(pose)
    const arrived = this.making.follow(pose.eye.x, pose.eye.z)
    for (const part of this.parts) part.update?.(frame)
    const chores = this.upkeep.next({ arrived, sunny: frame.sunny, farShows: this.sky.hasFarShadows, outrun: this.shadow.outrun, mirrorAge: this.mirrorAge(pose) })
    const square = chores.find((chore) => chore !== 'mirror')
    if (square) this.shadow.show(square)
    renderer.shadowMap.needsUpdate = square !== undefined
    // The first picture of a place needs a complete mirror image; later one side now and then is enough.
    this.reflect(frame, chores.includes('mirror'), arrived)
    this.post.render(scene, camera, { fogDensity: env.fogDensity, exposure: env.exposure * this.exposure(frame), time: shared.uTime.value, isFlying: pose.apart === true, hasJumped: arrived })
  }

  /**
   * The graphics card builds its programs while the page makes the surroundings of the first picture, instead of afterwards. Also those of
   * animals and things that are not there yet: nothing has to stop later when the first frog comes. They depend on sky and light, so not any
   * earlier. Only what draws shadows and the finished picture is asked for when it is needed: these programs are small.
   */
  private askForPrograms({ eye }: Pose): void {
    this.hasPrograms = true
    this.making.begin(eye.x, eye.z)
    this.asDrawn(() => this.renderer.compile(this.scene, this.camera))
  }

  private compiled(group: THREE.Object3D): Promise<unknown> {
    const { renderer, camera, scene } = this
    // Firefox does not tell when a shader is ready, and three.js would complain about that: there the first drawing waits for it.
    const canTell = renderer.extensions.has('KHR_parallel_shader_compile')
    return this.asDrawn(() => (canTell ? renderer.compileAsync(group, camera, scene) : Promise.resolve(renderer.compile(group, camera, scene))))
  }

  /** Everything is drawn into a texture first. A shader that writes onto the screen itself would be another one. */
  private asDrawn<T>(ask: () => T): T {
    this.renderer.setRenderTarget(this.get(WaterPart).surface.probe)
    const answer = ask()
    this.renderer.setRenderTarget(null)
    return answer
  }

  /** Turn the camera there. */
  private look(pose: Pose, alpha: number, dt: number, unseen: boolean): Frame {
    const { eye, pitch, yaw, roll } = pose
    this.camera.position.copy(eye)
    this.camera.rotation.set(pitch, yaw, roll)
    this.camera.updateMatrixWorld()
    const env = this.seenFrom(eye, lerp(THIN.high, THIN.above, pose.above?.share ?? 0))
    this.mist = env.fogDensity
    return { pose, sight: { x: eye.x, z: eye.z, yaw }, alpha, dt, env, sunny: env.sunIntensity > SHADOW_SUN, unseen }
  }

  /** The mist lies low: from high up one looks over a part of it. */
  private seenFrom(eye: THREE.Vector3, thin: number): EnvironmentState {
    const env = this.sim.environment
    const rise = riseAbove(eye.y - this.sim.ground.heightAt(eye.x, eye.z))
    return rise === 0 ? env : { ...env, fogDensity: env.fogDensity * lerp(1, thin, rise) }
  }

  private exposure({ pose, env, dt }: Frame): number {
    const [red, green, blue] = env.skyTop
    return this.eyes.look(daylightAt(pose.eye), ((red + green + blue) / 3) * env.ambientIntensity * env.exposure, dt)
  }

  /** The still image serves somebody who walks for a while. A camera that flies never stops, and from the cube one side is due each time. */
  private mirrorAge({ apart }: Pose): number {
    return !apart && this.preset.mirror.onFoot ? this.get(WaterPart).surface.still.ageFor(this.camera) : 1
  }

  /** What the water mirrors, `isDue`: in this picture it gets a new image, `whole`: all of it at once. */
  private reflect({ pose, dt }: Frame, isDue: boolean, whole: boolean): void {
    const { surface } = this.get(WaterPart)
    const { still } = surface
    const isStill = pose.apart === true || this.preset.mirror.onFoot
    surface.isStill = isStill
    if (isStill) still.settle(this.waterBefore(pose), dt, whole)
    else still.rest()
    const isNeeded = isStill ? (isDue || still.ageFor(this.camera) > 1) && surface.isInView(this.camera) : isDue
    if (!isNeeded) return
    const draw = isStill ? () => still.update(this.renderer, this.scene, this.camera) : () => this.mirror(pose, whole)
    this.get(LitterPart).view.leaveOut(() => asMirrored(this.renderer, isStill ? this.hiddenInMirror : this.hiddenInCube, draw))
  }

  private waterBefore({ eye, yaw }: Pose): Surface | null {
    const { sim } = this.sim.water
    const [water, along] = [{ surfaceAt: (x: number) => sim.surfaceAt(x, centerZ(x)), widthAt: halfWidth }, -Math.sin(yaw)]
    const level = levelAhead(water, eye, along)
    return level === null ? null : { level, floor: floorAhead(water, eye, along, level) }
  }

  /** Taken on the stream, a little ahead of the player: the reflections there matter most. */
  private mirror({ eye, yaw }: Pose, whole: boolean): void {
    const x = clamp(eye.x - Math.sin(yaw) * MIRROR.ahead, WORLD.minX, WORLD.maxX)
    const z = centerZ(x)
    const y = Math.max(bedHeight(x) + MIRROR.aboveBed, (this.sim.water.sim.surfaceAt(x, z) ?? -Infinity) + MIRROR.aboveWater)
    this.reflection.update(this.renderer, this.scene, new THREE.Vector3(x, y, z), whole)
  }

  /** Free the GPU before building a view with another quality. The renderer itself is kept. */
  dispose(): void {
    freeMeshes(this.scene)
    for (const part of this.parts) part.dispose?.()
    for (const texture of [...Object.values(this.textures), ...Object.values(this.noise)] as THREE.Texture[]) texture.dispose()
    this.post.dispose()
    this.sky.dispose()
  }
}
