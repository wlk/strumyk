import * as THREE from 'three'
import { float, vec } from './glsl'
import { SEEN_BY } from './layers'

/** Where the sun stands, all year round. */
export const SUN_DIRECTION = new THREE.Vector3(0.48, 0.62, -0.62).normalize()
/** Metres from the foot of something to the end of its shadow on level ground, for every metre of its height, and where to. */
const LENGTH = Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z) / SUN_DIRECTION.y
export const SHADOW_STEP = { x: -SUN_DIRECTION.x / SUN_DIRECTION.y, z: -SUN_DIRECTION.z / SUN_DIRECTION.y } as const

/**
 * Two squares of the forest share one picture of depths: a small one around the eyes, where every twig has its shadow, and a wide
 * one for what lies beyond, up to where the mist takes it. `reach`: half of the side, `ahead`: how far in front of the eyes its
 * middle lies, `bias`: how much further away from the sun the ground is taken to be, against stripes on it. All in metres.
 */
const SQUARES = {
  // With more bias the shadow of a boot would begin beside the boot.
  near: { reach: 26, ahead: 11, bias: 0.021, sees: SEEN_BY.shadowsNear },
  far: { reach: 86, ahead: 58, bias: 0.12, sees: SEEN_BY.shadowsFar },
} as const
export type SquareName = keyof typeof SQUARES
const NAMES: readonly SquareName[] = ['near', 'far']
/** Whoever looks from higher above the ground looks down at it: the squares stay there, metres. At the height of the eyes the sun would shift them aside. */
const EYES = 1.7

/** The highest trees, and how much the ground rises and falls within a square, metres: whatever is higher than that casts no shadow. */
const TALLEST = 34
const SLOPES = 14
/** How soft the edges of shadows are, pixels. */
const SOFTNESS = 2.2
/** Where shadows are looked up for one pixel, in shares of `SOFTNESS`: on a spiral, so that each of them stands for a piece of the disc of the same size. */
const SPIRAL = Array.from({ length: 5 }, (_, n) => {
  const [angle, away] = [n * Math.PI * (3 - Math.sqrt(5)), Math.sqrt((n + 0.5) / 5)]
  return [Math.cos(angle) * away, Math.sin(angle) * away] as const
})
/** Of the way from the middle of a square to its edge, the part from where on its shadows give way to those of the wide one, and those to light. */
const SOFT = { near: 0.82, far: 0.72 } as const

const LOOKUPS = SPIRAL.map((place) => `texture( map, vec3( at + turned * ${vec(...place)} * radius, depth ) )`).join(' + ')

/** For the shaders: from the small square into the wide one, where both lie in the picture (width of the small one, then left edge, width and height of the wide one), and how much of the far shadows is wanted. */
export const shadowUniforms = {
  uFarScale: { value: new THREE.Vector3() },
  uFarShift: { value: new THREE.Vector3() },
  uFarBias: { value: 0 },
  uShadowCells: { value: new THREE.Vector4(1, 0, 0, 0) },
  uFarSun: { value: 0 },
}

/** For materials that three.js does not light: the picture of depths itself, the way from the forest into its small square, and the pixels along the side of that. */
export const sunUniforms = {
  uSunDepths: { value: null as THREE.DepthTexture | null },
  uSunView: { value: new THREE.Matrix4() },
  uSunPixels: { value: 1 },
  uSunBias: { value: 0 },
}

/**
 * sunShadow(...): how much of the sun reaches a place, 0..1. Takes what `getShadow` of three.js takes, and a place in the small
 * square. Beyond the small square the wide one goes on, and at its end the shadows fade: there is no line where they stop.
 * The spiral is turned differently in every pixel, so that edges are soft without bands: all of it at once, because sines cost more than the lookups.
 */
export const GLSL_SUN_SHADOW = /* glsl */ `
uniform vec3 uFarScale, uFarShift; uniform vec4 uShadowCells; uniform float uFarBias, uFarSun;
float shadowTaps( sampler2DShadow map, vec2 at, float depth, vec2 radius ) {
  float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853, c = cos( turn ), s = sin( turn );
  mat2 turned = mat2( c, s, -s, c );
  return ( ${LOOKUPS} ) * ${float(1 / SPIRAL.length)};
}
float sunShadow( sampler2DShadow map, vec2 size, float intensity, float bias, float radius, vec4 place ) {
  vec3 near = place.xyz;
  vec2 aside = abs( near.xy - 0.5 ) * 2.0;
  float leaves = smoothstep( ${float(SOFT.near)}, 1.0, max( aside.x, aside.y ) );
  vec2 soft = radius / size * vec2( uShadowCells.x, 1.0 );
  float lit = 1.0;
  if ( leaves > 0.0 && uFarSun > 0.0 ) {
    vec3 far = near * uFarScale + uFarShift;
    vec2 beyond = abs( far.xy - 0.5 ) * 2.0;
    float ends = smoothstep( ${float(SOFT.far)}, 1.0, max( beyond.x, beyond.y ) );
    if ( ends < 1.0 && far.z < 1.0 ) {
      float there = shadowTaps( map, vec2( uShadowCells.y + far.x * uShadowCells.z, far.y * uShadowCells.w ), far.z - uFarBias, soft );
      lit = 1.0 - ( 1.0 - there ) * ( 1.0 - ends ) * uFarSun;
    }
  }
  if ( leaves < 1.0 && near.z <= 1.0 ) lit = mix( shadowTaps( map, vec2( near.x * uShadowCells.x, near.y ), near.z + bias, soft ), lit, leaves );
  return mix( 1.0, lit, intensity );
}
`

/** sunAt(place): the same for materials that three.js does not light, and a place in the forest. */
export const GLSL_SUN_AT = /* glsl */ `
${GLSL_SUN_SHADOW}
uniform sampler2DShadow uSunDepths; uniform mat4 uSunView; uniform float uSunPixels, uSunBias;
float sunAt( vec3 place ) { return sunShadow( uSunDepths, vec2( uSunPixels ), 1.0, uSunBias, ${float(SOFTNESS)}, uSunView * vec4( place, 1.0 ) ); }
`

/** One square, as the sun sees it. */
class Square {
  readonly camera = new THREE.OrthographicCamera()
  readonly frustum = new THREE.Frustum()
  /** From the forest into the square, 0..1 in all directions. */
  readonly matrix = new THREE.Matrix4()
  /** Where its middle is wanted. */
  readonly wanted = new THREE.Vector3()
  /** Metres in one pixel, and between the first and the last thing that the sun sees. */
  private readonly texel: number
  readonly range: number
  /** Metres from the sun to the middle. */
  private readonly away: number

  constructor(readonly name: SquareName, pixels: number, readonly viewport: THREE.Vector4) {
    const { reach, sees } = SQUARES[name]
    const { camera } = this
    this.texel = (reach * 2) / pixels
    // On level ground a square is longer than wide, and the shadows of tall trees come from outside of it.
    const slope = reach / LENGTH
    this.away = slope + TALLEST / SUN_DIRECTION.y + SLOPES
    this.range = this.away + slope + SLOPES
    camera.left = camera.bottom = -reach
    camera.right = camera.top = reach
    camera.near = 0
    camera.far = this.range
    for (const layer of sees) camera.layers.enable(layer)
    camera.updateProjectionMatrix()
  }

  /** Go where the middle is wanted, in whole pixels: otherwise the edges of all shadows would crawl along with the eyes. */
  settle(): void {
    const { camera, wanted, texel } = this
    camera.position.copy(SUN_DIRECTION)
    camera.lookAt(0, 0, 0)
    camera.matrix.compose(camera.position, camera.quaternion, camera.scale).extractBasis(RIGHT, UP, BACK)
    const snap = (axis: THREE.Vector3): number => Math.round(wanted.dot(axis) / texel) * texel
    camera.position.copy(SUN_DIRECTION).multiplyScalar(wanted.dot(SUN_DIRECTION) + this.away).addScaledVector(RIGHT, snap(RIGHT)).addScaledVector(UP, snap(UP))
    camera.updateMatrixWorld()
    const { projectionMatrix, matrixWorldInverse } = camera
    this.matrix.multiplyMatrices(projectionMatrix, matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix)
    this.matrix.premultiply(HALVE)
  }
}
const [RIGHT, UP, BACK] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
/** From -1..1 to 0..1. */
const HALVE = new THREE.Matrix4().makeTranslation(0.5, 0.5, 0.5).multiply(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5))

/**
 * The shadows of the sun. three.js draws one of the two squares at a time, the one that `show` has asked for, and leaves the other
 * one as it is: the wide one hardly changes, and its turn comes seldom.
 */
export class SunShadow extends THREE.LightShadow<THREE.OrthographicCamera> implements THREE.DirectionalLightShadow {
  readonly isDirectionalLightShadow = true
  private readonly squares: Readonly<Record<SquareName, Square>>
  private readonly extents: THREE.Vector2
  private due: Square
  /** The wide square has been drawn. Until then nothing lies in it. */
  private hasFar = false

  /** `near`, `far`: pixels along the side of each square; the wide one is no larger than the small one. */
  constructor(near: number, far: number) {
    super(new THREE.OrthographicCamera())
    const share = far / near
    this.mapSize.set(near, near)
    this.extents = new THREE.Vector2(1 + share, 1)
    this.squares = { near: new Square('near', near, new THREE.Vector4(0, 0, 1, 1)), far: new Square('far', far, new THREE.Vector4(1, 0, share, share)) }
    this.due = this.squares.near
    this.camera = this.due.camera
    this.bias = -SQUARES.near.bias / this.squares.near.range
    this.normalBias = 0.02
    this.radius = SOFTNESS
    sunUniforms.uSunPixels.value = near
    sunUniforms.uSunBias.value = this.bias
    shadowUniforms.uFarBias.value = SQUARES.far.bias / this.squares.far.range
    shadowUniforms.uShadowCells.value.set(1, 1, share, share).divide(new THREE.Vector4(1 + share, 1 + share, 1 + share, 1))
    // What another one has left there, before the quality was changed.
    shadowUniforms.uFarScale.value.setScalar(0)
    shadowUniforms.uFarShift.value.setScalar(0)
  }

  /** Around whoever looks from here, `yaw` as for the player. `ground`: how high it lies below them. */
  follow({ x, y, z }: THREE.Vector3, yaw: number, ground: number): void {
    for (const name of NAMES) {
      const { ahead } = SQUARES[name]
      this.squares[name].wanted.set(x - Math.sin(yaw) * ahead, Math.min(y, ground + EYES), z - Math.cos(yaw) * ahead)
    }
  }

  /** How far the middle of the wide square has moved since it was drawn, metres. */
  get outrun(): number { return this.hasFar ? this.drawnFar.distanceTo(this.squares.far.wanted) : Infinity }
  private readonly drawnFar = new THREE.Vector3()

  /** The square that the next picture of the shadows is for. */
  show(name: SquareName): void { this.due = this.squares[name] }

  override getFrameExtents(): THREE.Vector2 { return this.extents }
  override getCamera(): THREE.OrthographicCamera { return this.due.camera }
  override getFrustum(): THREE.Frustum { return this.due.frustum }
  override getViewport(_index: number): THREE.Vector4 { return this.due.viewport }

  /** three.js calls this before it draws the square that is due. */
  override updateMatrices(): void {
    const { due, map, squares: { near, far } } = this
    due.settle()
    this.camera = due.camera
    if (due === far) {
      this.hasFar = true
      this.drawnFar.copy(far.wanted)
    }
    this.matrix.copy(near.matrix)
    sunUniforms.uSunView.value.copy(near.matrix)
    if (this.hasFar) this.relate(near.matrix, far.matrix)
    if (!map) return
    sunUniforms.uSunDepths.value = map.depthTexture
    // Only this part of the picture is wiped.
    const { x, y, z, w } = due.viewport
    map.scissor.set(x, y, z, w).multiplyScalar(this.mapSize.x)
    map.scissorTest = true
  }

  /** Both squares look the same way, so that a place in one is a place in the other after a stretch and a shift. */
  private relate(near: THREE.Matrix4, far: THREE.Matrix4): void {
    const [a, b] = [near.elements, far.elements]
    const { uFarScale: { value: scale }, uFarShift: { value: shift } } = shadowUniforms
    for (let r = 0; r < 3; r++) {
      const stretch = Math.hypot(b[r]!, b[r + 4]!, b[r + 8]!) / Math.hypot(a[r]!, a[r + 4]!, a[r + 8]!)
      scale.setComponent(r, stretch)
      shift.setComponent(r, b[r + 12]! - a[r + 12]! * stretch)
    }
  }
}
