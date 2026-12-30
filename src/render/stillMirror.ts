import * as THREE from 'three'
import { clamp01, lerp } from '../core/math'
import { Fullscreen, pictureMaterial } from './fullscreen'
import { float } from './glsl'
import { SEEN_BY } from './layers'
import { withShared } from './shaderKit'
import { seenThrough, Steadier, type Seen } from './steadier'

/** So much more than the picture is in its mirror image, in both directions: waves turn the view a little. */
const WIDER = 1.17
/** And so much more above the horizon, as a share of half the picture. */
const ABOVE = 0.06
/** The lowest that is in the mirror lies so far below the water, metres, or waves would show a gap along the shore. Where the stream has steps it may lie further down, but not this far. */
const BELOW = { water: 0.1, most: 0.8 } as const
/** The camera below the water stays so far below the lowest that it shows, metres. */
const UNDER = 0.15
/** Where the level is looked at: from here on in front of the eyes, every so many metres, so many times. */
const LOOKS = { from: 4, every: 4.5, times: 9 } as const
/** Water that lies less than this below the eyes is not seen, metres. */
const SEEN = 0.05
/** Where the stream is not ahead there may still be a puddle: at the feet of somebody who stands, metres below the eyes. */
const FEET = 1.6
/** The mirror follows the level of the stream within about so many seconds. */
const LAG = 0.8
const NEAR = 0.2
/** Four look no better: the images before and the waves smooth it as well. */
const SAMPLES = 2
/** So much of the height of the mirror image has pixels of its own. More of it is needed only by somebody who looks down, and then it is a little less sharp. */
const ROOM = 0.74
/** The image does for eyes that have turned or moved by this much since then, radians and metres. */
const DOES_FOR = { turn: 0.055, move: 0.5 } as const
/** How much of the images before is left in a new one: leaves are smaller than its pixels, and would glitter. */
const KEPT = 0.8
/** One pixel of the map of distances for so many of the image, along each side. */
const COARSER = 4

/** How finely the image is drawn: pixels for every pixel along a side of the picture, and at most so many along its longer side. */
export interface MirrorPlan { readonly share: number; readonly most: number }
/** The lowest that the mirror shows: its height below the eyes, and how much it rises for every metre along x. The bed and what lies on it would hide the forest from a camera below. */
export interface Floor { readonly height: number; readonly slope: number }

const [PLANE, CORNER, MIDDLE, SIZE] = [new THREE.Plane(), new THREE.Vector4(), new THREE.Vector3(), new THREE.Vector2()]
const [RIGHT, UP, BACK] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]

/** How far up in the picture of these eyes there can be level water: up to the horizon, on the side where that is higher. -1..1 is the picture. */
const horizonOf = ({ projectionMatrix: { elements } }: THREE.PerspectiveCamera): number =>
  UP.y > 0 ? ((BACK.y + Math.abs(RIGHT.y / elements[0]!)) * elements[5]!) / UP.y : 1

/**
 * Turns `camera` into the one below the water that sees what the water at this level shows to `eyes`. Nothing below `floor` is in its picture,
 * and nothing above the horizon, where there is no water. Returns how much of the whole height is left, 0..1.
 */
export const mirrorInto = (camera: THREE.PerspectiveCamera, eyes: THREE.PerspectiveCamera, level: number, floor: Floor): number => {
  eyes.matrixWorld.extractBasis(RIGHT, UP, BACK)
  camera.position.setFromMatrixPosition(eyes.matrixWorld)
  // From above the floor nothing can be cut off there: what is far away would hide what is near. Eyes close to the water, where it comes down to
  // them over steps, would have such a camera. A little lower it sees nearly the same, and the rays go to where things are.
  camera.position.y = Math.min(2 * level - camera.position.y, floor.height - UNDER)
  // Upside down, or it would be a view that no camera has: a mirror swaps left and right.
  camera.up.set(UP.x, -UP.y, UP.z)
  camera.lookAt(MIDDLE.set(camera.position.x - BACK.x, camera.position.y + BACK.y, camera.position.z - BACK.z))
  camera.updateMatrixWorld()
  camera.near = NEAR
  camera.far = eyes.far
  camera.aspect = eyes.aspect
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(eyes.fov / 2)) * WIDER))
  const horizon = horizonOf(eyes)
  const share = horizon <= -1 ? 0 : clamp01(((horizon + ABOVE) / WIDER + 1) / 2)
  if (share === 0) return 0
  camera.setViewOffset(camera.aspect, 1, 0, 1 - share, camera.aspect, share)
  beginAt(camera, floor)
  return share
}

/** The front of what the camera sees becomes this floor (Lengyel, 2005). */
const beginAt = (camera: THREE.PerspectiveCamera, { height, slope }: Floor): void => {
  PLANE.normal.set(-slope, 1, 0)
  PLANE.constant = slope * camera.position.x - height
  PLANE.normalize().applyMatrix4(camera.matrixWorldInverse)
  const { elements: e } = camera.projectionMatrix
  const { x, y, z } = PLANE.normal
  CORNER.set((Math.sign(x) + e[8]!) / e[0]!, (Math.sign(y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!)
  const stretch = 2 / (x * CORNER.x + y * CORNER.y + z * CORNER.z + PLANE.constant * CORNER.w)
  e[2] = x * stretch
  e[6] = y * stretch
  e[10] = z * stretch + 1
  e[14] = PLANE.constant * stretch
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}

/** The water as far as its level matters. */
export interface Levels {
  /** Null where it is dry. */
  surfaceAt(x: number): number | null
  widthAt(x: number): number
}
/** One look at the water: how far down the stream from the eyes, how high it is there, and how much that counts. */
interface Look { x: number; height: number; weight: number }

/** The same ones for every picture. */
const AHEAD: readonly Look[] = Array.from({ length: LOOKS.times }, () => ({ x: 0, height: 0, weight: 0 }))
const sumOf = (value: (look: Look) => number): number => {
  let sum = 0
  for (const look of AHEAD) sum += value(look) * look.weight
  return sum
}

/**
 * The water in front of the eyes, as one level, and a plane just below all of it, which falls with the stream. Wide water counts more, and so does
 * what is near and far below the eyes: there one sees what it mirrors. `along`: how much the view goes down the stream, -1..1.
 */
export const surfaceAhead = ({ surfaceAt, widthAt }: Levels, eye: { readonly x: number; readonly y: number }, along: number): Surface => {
  AHEAD.forEach((look, n) => {
    const away = LOOKS.from + n * LOOKS.every
    look.x = along * away
    const surface = surfaceAt(eye.x + look.x)
    look.height = surface ?? 0
    look.weight = surface === null ? 0 : (Math.max(0, eye.y - surface - SEEN) * widthAt(eye.x + look.x) ** 2) / away
  })
  const all = sumOf(() => 1)
  if (all === 0) return { level: eye.y - FEET, floor: { height: eye.y - FEET - BELOW.water, slope: 0 } }
  const [level, middle] = [sumOf(({ height }) => height) / all, sumOf(({ x }) => x) / all]
  const spread = sumOf(({ x }) => (x - middle) ** 2) / all
  const slope = spread > 1 ? sumOf(({ x, height }) => (x - middle) * (height - level)) / all / spread : 0
  let lowest = Infinity
  for (const { x, height, weight } of AHEAD) if (weight > 0) lowest = Math.min(lowest, height - slope * x)
  return { level, floor: { height: Math.max(lowest - BELOW.water, level - BELOW.most), slope } }
}
export interface Surface { readonly level: number; readonly floor: Floor }

/** How near things are, 1 for a metre, in a small and soft picture. Between a trunk and the sky behind it lies the trunk: the nearer one of two counts more, or thin things would bend. */
const NEARNESS = /* glsl */ `
varying vec2 vUv; uniform sampler2D uDepth; uniform mat4 uBack; uniform vec2 uTexel;
void main(){
  float sum = 0.0, total = 0.0;
  for (int i = -2; i < 2; i++) for (int k = -2; k < 2; k++) {
    vec2 uv = vUv + (vec2(i, k) + 0.5) * uTexel * ${float(COARSER)};
    float depth = textureLod(uDepth, uv, 0.0).r;
    vec4 place = uBack * vec4(uv, depth, 1.0);
    float near = depth < 1.0 ? 1.0 / length(place.xyz / place.w) : 0.0;
    float weight = 0.002 + near * near;
    sum += near * weight; total += weight;
  }
  gl_FragColor = vec4(sum / total, 0.0, 0.0, 1.0);
}`

/** From the first guess on, metres, the distance is looked up so many times. Nothing in the mirror is further away than the last. */
const SEARCH = { from: 9, times: 3, furthest: 160 } as const
/** A smear by waves of so much slope is as long as this box, see `stillAlong`. */
const BOX = 3.4
/** The image is never read more finely than so many of its own pixels, or its leaves glitter while the camera flies. */
const SOFTEST = 1.25

/** The image shows a bank only from so far above the water on, metres. Below that one would look through it, at the sky. */
const SHORE = 0.1

/**
 * stillAlong(from, ray, bank, rough): what a ray from the water meets. The image shows the forest to eyes below a level mirror, but the water has waves
 * and steps, and the image may be a picture old. So the ray looks up how far away things are where it arrives, and goes to them. `bank`: so far away it
 * meets the ground, metres, or 0 where it goes over it.
 * `rough`: slope of all waves that are too small for the picture, squared. They smear the image: far up and down, and little to the sides, as low as one looks at the water.
 */
export const GLSL_STILL = /* glsl */ `
uniform sampler2D uStill, uStillNear; uniform mat4 uStillView; uniform vec3 uStillEye; uniform vec2 uStillFloor;
vec2 inStill(vec3 place){ vec4 at = uStillView * vec4(place, 1.0); return at.xy / at.w; }
vec3 stillAlong(vec3 from, vec3 ray, float bank, float rough){
  from -= uStillEye;
  float away = bank;
  if (bank == 0.0) {
    float along = dot(from, ray), beside = dot(from, from) - along * along;
    away = ${float(SEARCH.from)};
    for (int n = 0; n < ${SEARCH.times}; n++) {
      float near = max(textureLod(uStillNear, inStill(from + ray * away), 0.0).r, ${float(1 / SEARCH.furthest)});
      away = max(0.0, sqrt(max(0.0, 1.0 / (near * near) - beside)) - along);
    }
  }
  vec3 there = from + ray * away;
  there.y = max(there.y, uStillFloor.x + uStillFloor.y * there.x + ${float(SHORE)});
  vec2 at = inStill(there), size = vec2(textureSize(uStill, 0));
  vec3 aside = normalize(vec3(-ray.z, 0.0, ray.x + 1e-4));
  float smear = sqrt(rough) * ${float(2 * BOX)} * away;
  vec2 a = dFdx(at) * size, b = dFdy(at) * size;
  vec2 c = (inStill(there + cross(aside, ray) * smear) - at) * size, d = (inStill(there + aside * smear * abs(ray.y)) - at) * size;
  // All of them together are an ellipse. The graphics card reads along its longer axis.
  float xx = a.x * a.x + b.x * b.x + c.x * c.x + d.x * d.x, yy = a.y * a.y + b.y * b.y + c.y * c.y + d.y * d.y;
  float xy = a.x * a.y + b.x * b.y + c.x * c.y + d.x * d.y;
  float middle = (xx + yy) * 0.5, half_ = (xx - yy) * 0.5, round_ = sqrt(half_ * half_ + xy * xy);
  vec2 axis = half_ > 0.0 ? vec2(half_ + round_, xy) : vec2(xy, round_ - half_);
  axis = round_ > 1e-6 ? normalize(axis) : vec2(1.0, 0.0);
  const float least = ${float(SOFTEST * SOFTEST)};
  return textureGrad(uStill, clamp(at, 0.002, 0.998), axis * sqrt(middle + round_ + least) / size, vec2(-axis.y, axis.x) * sqrt(max(0.0, middle - round_) + least) / size).rgb;
}
`

/**
 * The mirror image in the water: the forest once more, seen from as far below the water as the eyes are above it. A cube of pictures around a place
 * on the stream, one side of it after the other, was no less work, also for a phone. But it did not know how far away things are, so that trunks bent
 * in the water, and a camera that flies had left that place before the cube was complete.
 */
export class StillMirror implements Seen {
  readonly target: THREE.WebGLRenderTarget
  /** For `stillAlong`. */
  readonly uniforms: Readonly<Record<'uStill' | 'uStillNear', THREE.IUniform<THREE.Texture>> & Record<'uStillView', THREE.IUniform<THREE.Matrix4>> & Record<'uStillEye', THREE.IUniform<THREE.Vector3>> & Record<'uStillFloor', THREE.IUniform<THREE.Vector2>>>
  /** From a depth in the image and its place there to the place in the forest, seen from `eye`. */
  readonly back = new THREE.Matrix4()
  focus = 1
  private readonly near: THREE.WebGLRenderTarget
  private readonly camera = new THREE.PerspectiveCamera()
  private readonly pass = new Fullscreen()
  private readonly steadier = new Steadier(true)
  private readonly nearness: THREE.ShaderMaterial
  private surface: Surface | null = null
  /** The eyes that the image was made for: their place and where they looked. */
  private readonly made = { from: new THREE.Vector3(Infinity, 0, 0), toward: new THREE.Vector3() }

  constructor(private readonly plan: MirrorPlan) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, samples: SAMPLES, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    })
    this.near = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false })
    this.uniforms = { uStill: { value: this.steadier.texture }, uStillNear: { value: this.near.texture }, uStillView: { value: new THREE.Matrix4() }, uStillEye: { value: this.camera.position }, uStillFloor: { value: new THREE.Vector2() } }
    this.nearness = pictureMaterial(NEARNESS, { uDepth: { value: this.target.depthTexture }, uBack: { value: this.back }, uTexel: { value: new THREE.Vector2() } })
    for (const layer of SEEN_BY.water) this.camera.layers.enable(layer)
  }

  /** From a place in the forest, seen from `eye`, to where it is in the image and how deep, 0..1. */
  get view(): THREE.Matrix4 { return this.uniforms.uStillView.value }
  get eye(): THREE.Vector3 { return this.uniforms.uStillEye.value }

  /** The water ahead. After a jump the mirror is there at once. */
  settle(ahead: Surface, dt: number, hasJumped: boolean): void {
    const [old, left] = [this.surface, Math.exp(-dt / LAG)]
    if (hasJumped) this.steadier.forget()
    if (old === null || hasJumped) { this.surface = ahead; return }
    const toward = (now: number, before: number): number => lerp(now, before, left)
    this.surface = {
      level: toward(ahead.level, old.level),
      floor: { height: toward(ahead.floor.height, old.floor.height), slope: toward(ahead.floor.slope, old.floor.slope) },
    }
  }

  /** How well the image suits these eyes: 0 it was made for them, from 1 on they look past it. */
  ageFor(eyes: THREE.PerspectiveCamera): number {
    eyes.matrixWorld.extractBasis(RIGHT, UP, BACK)
    const moved = this.made.from.distanceTo(MIDDLE.setFromMatrixPosition(eyes.matrixWorld))
    return Math.max(this.made.toward.angleTo(BACK) / DOES_FOR.turn, moved / DOES_FOR.move)
  }

  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eyes: THREE.PerspectiveCamera): void {
    if (this.surface === null) return
    const { camera, target, near } = this
    const share = mirrorInto(camera, eyes, this.surface.level, this.surface.floor)
    this.uniforms.uStillFloor.value.set(this.surface.floor.height - camera.position.y, this.surface.floor.slope)
    this.made.from.setFromMatrixPosition(eyes.matrixWorld)
    this.made.toward.copy(BACK)
    if (share === 0) return
    const { x: width, y: height } = renderer.getDrawingBufferSize(SIZE)
    const finely = Math.min(this.plan.share * WIDER, this.plan.most / Math.max(1, width, height))
    const [wide, high] = [Math.max(1, Math.round(width * finely)), Math.max(1, Math.round(height * finely))]
    const [room, rows] = [Math.ceil(high * ROOM), Math.min(Math.ceil(high * ROOM), Math.ceil(high * share))]
    target.setSize(wide, room)
    near.setSize(Math.ceil(wide / COARSER), Math.ceil(room / COARSER))
    target.viewport.set(0, 0, wide, rows)
    seenThrough(this, camera, rows / room)
    // Twigs are as wide as a pixel of the picture that they are in.
    withShared({ uPixel: Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / high }, () => {
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
    })
    this.nearness.uniforms.uTexel!.value.set(1 / wide, 1 / room)
    this.pass.draw(renderer, this.nearness, near)
    this.steadier.mix(renderer, target, this, KEPT)
    this.uniforms.uStill.value = this.steadier.texture
    renderer.setRenderTarget(null)
  }

  dispose(): void {
    this.target.depthTexture?.dispose()
    this.target.dispose()
    this.near.dispose()
    this.nearness.dispose()
    this.pass.dispose()
    this.steadier.dispose()
  }
}
