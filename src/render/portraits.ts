import * as THREE from 'three'
import { targetEnvironment, type EnvironmentState } from '../config/environment'
import { DEFAULT_SETTINGS } from '../config/settings'
import type { ItemSpec } from '../physics/physicsWorld'
import { createRockMaterial } from './boulders'
import { createShovelMaterial, itemGeometry, lookOf } from './objects'
import { LOOKS_DOWN, poseFor, type Portrait } from './portraitPose'
import { FULLSCREEN, GLSL_FILM } from './post'
import { shared } from './shaderKit'
import { Sky } from './sky'
import { createWoodDepthMaterial, createWoodMaterial } from './woodMaterial'

/** Pixels of a side: enough for the biggest slot on a 4K screen. */
const SIZE = 192
const SAMPLES = 4
/** Shadows of a thing on itself. */
const SHADOW = { size: 256, bias: -0.004, normalBias: 0.02, radius: 2.2 } as const
/** The sun stands so far from the thing, metres. */
const SUN_AWAY = 10
/** The camera looks this way, radians: the sun is on its left, and behind it. */
const YAW = 0.15
/** Far from the tower and from the player, who would take light away from what is close to them. */
const PLACE = new THREE.Vector3(0, 0, 512)

/**
 * All pictures are taken in the same light, that of a bright day with thin clouds. In the light of the moment two things in the
 * backpack would look different because one was picked up in the rain, and all of them would be black in the tower.
 */
const LIGHT: EnvironmentState = {
  ...targetEnvironment({ ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'overcast' }), fogDensity: 0, sunIntensity: 1.5, exposure: 1.25,
}
const SPARE: ItemSpec = { id: 0, kind: 'rock', variant: 0, scale: 1 }
/**
 * Neither wet nor under snow. And twigs as thin as they are: in the forest those thinner than a pixel are widened and fade instead,
 * but here the edge of a thing is where the picture ends, and faded twigs would come out pale. Its shadow has a picture of its own.
 */
const ALONE = { uPixel: 0, uSnow: 0, uWet: 0.15, uFarSun: 0, uShadowCells: new THREE.Vector4(1, 0, 0, 0) } as const

const DEVELOP = /* glsl */ `
varying vec2 vUv; uniform sampler2D tColor; uniform float uExposure;
#include <common>
${GLSL_FILM}
void main(){
  // The first row of a picture on the page is the upper one.
  vec4 seen = texture2D(tColor, vec2(vUv.x, 1.0 - vUv.y));
  // At the edges the light is mixed with nothing, which must not make them dark.
  vec3 color = film(seen.rgb / max(seen.a, 0.001) * uExposure);
  gl_FragColor = vec4(sRGBTransferOETF(vec4(color, 1.0)).rgb, seen.a);
}`

/** The forest gets its own values back. */
const withShared = (values: Readonly<Record<string, unknown>>, act: () => void): void => {
  const uniforms: Readonly<Record<string, THREE.IUniform>> = shared
  const names = Object.keys(values)
  const before = names.map((name) => uniforms[name]!.value)
  for (const name of names) uniforms[name]!.value = values[name]
  try {
    act()
  } finally {
    names.forEach((name, n) => { uniforms[name]!.value = before[n] })
  }
}

/** Takes pictures of single things, made of the same shapes and materials as those in the forest. */
export class Portraits {
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera()
  private readonly sky: Sky
  private readonly depth = createWoodDepthMaterial()
  private readonly materials = { rock: createRockMaterial(), shovel: createShovelMaterial(), wood: createWoodMaterial() }
  private readonly light = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, samples: SAMPLES })
  private readonly print = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false })
  private readonly film = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN, fragmentShader: DEVELOP, uniforms: { tColor: { value: this.light.texture }, uExposure: { value: LIGHT.exposure } },
    depthTest: false, depthWrite: false, toneMapped: false,
  }))
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.film.frustumCulled = false
    const { shadow } = new THREE.DirectionalLight()
    shadow.mapSize.set(SHADOW.size, SHADOW.size)
    shadow.radius = SHADOW.radius
    this.sky = new Sky(renderer, this.scene, shadow)
    // It also tells the shaders how strong the sun is, but the sky of the forest does so again before every picture.
    this.sky.apply(LIGHT, 0)
    // The light of the sky, but nothing behind the thing.
    this.sky.dome.visible = false
    this.camera.rotation.set(-LOOKS_DOWN, YAW, 0, 'YXZ')
    this.camera.position.copy(PLACE)
    this.camera.updateMatrixWorld()
  }

  /** Nothing waits for the graphics card. */
  async take(thing: ItemSpec): Promise<ImageData> {
    this.expose(thing)
    const bytes = new Uint8Array(SIZE * SIZE * 4)
    await this.renderer.readRenderTargetPixelsAsync(this.print, 0, 0, SIZE, SIZE, bytes)
    return new ImageData(new Uint8ClampedArray(bytes.buffer), SIZE, SIZE)
  }

  /** The graphics card gets the shaders that only the pictures need. Later this would stop the walk for a tenth of a second. */
  rehearse(): void { this.expose(SPARE) }

  private expose(thing: ItemSpec): void {
    const geometry = itemGeometry(thing)
    const mesh = this.meshOf(thing, geometry)
    const portrait = poseFor(thing.kind, geometry, thing.scale)
    this.place(mesh, portrait, thing.scale)
    this.scene.add(mesh)
    try {
      withShared(ALONE, () => this.draw())
    } finally {
      this.scene.remove(mesh)
      geometry.dispose()
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose()
    }
  }

  /** As in the forest, where the shovel is the only thing that there is one of: another kind of mesh would need other shaders. */
  private meshOf(thing: ItemSpec, geometry: THREE.BufferGeometry): THREE.Mesh {
    const { rock, shovel, wood } = this.materials
    geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(lookOf(thing)), 4))
    geometry.setAttribute('aShake', new THREE.InstancedBufferAttribute(new Float32Array([0, 1, 0, 0]), 4))
    const mesh = thing.kind === 'shovel' ? new THREE.Mesh(geometry, shovel) : new THREE.InstancedMesh(geometry, thing.kind === 'rock' ? rock : wood, 1)
    if (mesh.material === wood) mesh.customDepthMaterial = this.depth
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    return mesh
  }

  /** Before the camera, and the sun where it lights and shades just this thing. */
  private place(mesh: THREE.Mesh, { turn, middle, projection, radius, distance }: Portrait, scale: number): void {
    const { camera, sky: { sun } } = this
    camera.projectionMatrix.copy(projection)
    camera.projectionMatrixInverse.copy(projection).invert()
    const [at, rotation] = [camera.localToWorld(middle.clone()), camera.quaternion.clone().multiply(turn)]
    const matrix = new THREE.Matrix4().compose(at, rotation, new THREE.Vector3().setScalar(scale))
    if (mesh instanceof THREE.InstancedMesh) mesh.setMatrixAt(0, matrix)
    else mesh.applyMatrix4(matrix)
    sun.target.position.copy(camera.localToWorld(new THREE.Vector3(0, 0, -distance)))
    sun.position.copy(sun.target.position).addScaledVector(shared.uSun.value, SUN_AWAY)
    const { shadow } = sun
    shadow.bias = SHADOW.bias
    shadow.normalBias = SHADOW.normalBias * radius
    Object.assign(shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: SUN_AWAY - radius, far: SUN_AWAY + radius })
    shadow.camera.updateProjectionMatrix()
  }

  private draw(): void {
    const { renderer } = this
    const alpha = renderer.getClearAlpha()
    renderer.setClearAlpha(0)
    renderer.shadowMap.needsUpdate = true
    renderer.setRenderTarget(this.light)
    renderer.render(this.scene, this.camera)
    renderer.setRenderTarget(this.print)
    renderer.render(this.film, this.flat)
    renderer.setRenderTarget(null)
    renderer.setClearAlpha(alpha)
  }

  dispose(): void {
    for (const material of [...Object.values(this.materials), this.depth, this.film.material, this.sky.dome.material].flat()) material.dispose()
    this.film.geometry.dispose()
    this.sky.dome.geometry.dispose()
    this.light.dispose()
    this.print.dispose()
    this.sky.dispose()
  }
}
