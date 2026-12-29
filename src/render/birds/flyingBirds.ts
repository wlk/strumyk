import * as THREE from 'three'
import { HABITS, SKY_BIRDS, type SkyBird } from '../../config/skyBirds'
import { birdAt, birdSpot, type Face, type Passage } from '../../sim/birds/flight'
import { patchMaterial } from '../shaderKit'
import { figureGeometry } from './figureGeometry'
import { FIGURES } from './figures'

/** The most of one kind that are drawn. */
const MOST = 72
/** The body goes up when the wings go down, in parts of the span. */
const HEAVES = 0.035
/** For the first pictures one bird is drawn so small that nobody sees it: building the shader later would stop the picture. */
const REHEARSAL = 3

const createMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 }), 'skyBird', {
    // aFly = where the wings are in their beat, how far they beat, and how they are held: shoulder, wrist
    vertexHead: 'attribute float aWing; attribute vec3 aTop, aBelow; attribute vec4 aFly; varying vec3 vTop, vBelow; varying float vWing;',
    vertexLocal: /* glsl */ `
      vTop = aTop; vBelow = aBelow; vWing = abs( aWing );
      if ( vWing > 0.0 ) {
        float side = sign( aWing ), reach = abs( position.x ), wrist = 0.42 * reach / vWing;
        // The hand follows the arm a little later, and is drawn in on the way up.
        float arm = aFly.z + sin( aFly.x ) * aFly.y, hand = arm + aFly.w + sin( aFly.x - 1.0 ) * aFly.y * 0.75;
        float inner = min( reach, wrist ), up = max( 0.0, cos( aFly.x ) ) * aFly.y;
        float outer = max( 0.0, reach - wrist ) * ( 1.0 - 0.3 * up );
        transformed.x = side * ( inner * cos( arm ) + outer * cos( hand ) );
        transformed.y += inner * sin( arm ) + outer * sin( hand );
        transformed.z += outer * 0.4 * up;
      }`,
    fragmentHead: 'varying vec3 vTop, vBelow; varying float vWing; uniform float uSunPower;',
    surface: /* glsl */ `
      sAlbedo = gl_FrontFacing ? vTop : vBelow; sRough = 0.62;
      // Wings are flat, and turn with every beat. The sun shines through their feathers.
      if ( vWing > 0.0 ) {
        sNormal = normalize( cross( dFdx( vFromEye ), dFdy( vFromEye ) ) );
        if ( !gl_FrontFacing ) sGlow = sAlbedo * ( 0.05 + 0.26 * uSunPower );
      }`,
  })

interface Kind { readonly mesh: THREE.InstancedMesh; readonly fly: THREE.InstancedBufferAttribute; count: number }

/** Every bird in the sky, where it is at the moment of the picture. */
export class FlyingBirds {
  readonly group = new THREE.Group()
  private readonly material = createMaterial()
  private readonly kinds: Readonly<Record<SkyBird, Kind>>
  private readonly spot = birdSpot()
  private readonly place = new THREE.Object3D()
  private pictures = 0

  constructor() {
    this.kinds = Object.fromEntries(SKY_BIRDS.map((bird) => [bird, this.create(bird)])) as Record<SkyBird, Kind>
    this.place.rotation.order = 'YXZ'
  }

  /** How many are in the air. */
  get count(): number { return SKY_BIRDS.reduce((sum, bird) => sum + this.kinds[bird].count, 0) }

  private create(bird: SkyBird): Kind {
    const geometry = figureGeometry(FIGURES[bird], HABITS[bird].span)
    const fly = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aFly', fly)
    const mesh = new THREE.InstancedMesh(geometry, this.material, MOST)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    // They are spread over the whole sky.
    mesh.frustumCulled = false
    mesh.visible = false
    this.group.add(mesh)
    return { mesh, fly, count: 0 }
  }

  /** `time` is that of the sky, and nobody flies into the `face`. */
  update(passages: readonly Passage[], time: number, face: Face): void {
    for (const bird of SKY_BIRDS) this.kinds[bird].count = 0
    for (const passage of passages) for (const member of passage.members) if (birdAt(passage, member, time, face, this.spot)) this.draw(passage.bird)
    for (const bird of SKY_BIRDS) this.show(this.kinds[bird])
    if (this.pictures++ < REHEARSAL) this.rehearse(face)
  }

  private draw(bird: SkyBird): void {
    const [kind, { spot, place }] = [this.kinds[bird], this]
    if (kind.count === MOST) return
    const { rest: [shoulder, wrist], stroke } = FIGURES[bird]
    place.position.set(spot.x, spot.y - Math.sin(spot.beat) * spot.flap * HEAVES * HABITS[bird].span, spot.z)
    place.rotation.set(spot.pitch, spot.yaw, spot.roll)
    place.scale.setScalar(spot.size)
    place.updateMatrix()
    kind.mesh.setMatrixAt(kind.count, place.matrix)
    // Wings that beat are held level, wings that rest are held up.
    const still = 1 - 0.7 * spot.flap
    kind.fly.setXYZW(kind.count, spot.beat, spot.flap * stroke, shoulder * still, wrist * still)
    kind.count++
  }

  private show({ mesh, fly, count }: Kind): void {
    mesh.visible = count > 0
    if (count === 0) return
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = fly.needsUpdate = true
  }

  private rehearse({ x, y, z }: Face): void {
    const { mesh } = this.kinds.swallow
    if (mesh.visible) return
    mesh.setMatrixAt(0, this.place.matrix.makeScale(0, 0, 0).setPosition(x, y, z))
    mesh.count = 1
    mesh.visible = mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    for (const bird of SKY_BIRDS) {
      this.kinds[bird].mesh.geometry.dispose()
      this.kinds[bird].mesh.dispose()
    }
    this.material.dispose()
  }
}
