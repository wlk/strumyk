import * as THREE from 'three'
import { jackdaw, SEATS } from '../sim/jackdaws'
import { patchMaterial } from './shaderKit'

/** Outline of a body from tail to beak: place along it and radius. Length 1, looking along -z. */
const BODY = [[0.62, 0.045], [0.4, 0.05], [0.2, 0.11], [-0.05, 0.145], [-0.24, 0.1], [-0.34, 0.095], [-0.42, 0.07], [-0.46, 0.025], [-0.55, 0.004]] as const
/** Outline of one wing: distance from the body, front and back edge. */
const WING = [[0.05, -0.16, 0.2], [0.4, -0.24, 0.17], [0.75, -0.16, 0.2], [1, 0.02, 0.24]] as const
/** Metres from beak to tail. */
const SIZE = 0.33

/** Body and wings. aWing = distance from the body along the wing, with the sign of its side. */
const createGeometry = (): THREE.BufferGeometry => {
  const body = new THREE.LatheGeometry(BODY.map(([z, r]) => new THREE.Vector2(r, z)), 7).rotateX(Math.PI / 2).toNonIndexed()
  const position = [...body.getAttribute('position').array]
  const wing = Array.from({ length: position.length / 3 }, () => 0)
  body.dispose()
  for (const side of [-1, 1]) {
    WING.slice(1).forEach(([x1, front1, back1], i) => {
      const [x0, front0, back0] = WING[i]!
      for (const [x, z] of [[x0, front0], [x1, front1], [x1, back1], [x0, front0], [x1, back1], [x0, back0]] as const) {
        position.push(x * side, 0.03, z)
        wing.push(x * side)
      }
    })
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1))
  geometry.computeVertexNormals()
  return geometry
}

const createMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 }), 'jackdaw', {
    // aFly = beating (0..1), phase, folded wings
    vertexHead: 'attribute float aWing; attribute vec3 aFly; varying vec3 vBody; uniform float uTime;',
    vertexLocal: /* glsl */ `
      float beat = sin(uTime * 26.0 + aFly.y) * aFly.x * 0.85 + 0.18;
      float s = abs(aWing), outer = max(0.0, s - 0.45);
      vec3 spread = vec3(sign(aWing) * s * cos(beat), 0.03 + s * sin(beat) + outer * sin(beat * 1.5 - 0.6) * 0.5, position.z);
      vec3 folded = vec3(sign(aWing) * (0.09 + 0.05 * sin(s * 3.0)), 0.05 + position.z * -0.12, position.z * 0.5 + s * 0.45);
      if (s > 0.0) transformed = mix(spread, folded, aFly.z);
      vBody = position;`,
    fragmentHead: 'varying vec3 vBody;',
    surface: /* glsl */ `
      // Black, with the grey neck of a jackdaw.
      float neck = smoothstep(-0.2, -0.27, vBody.z) * smoothstep(-0.43, -0.36, vBody.z) * smoothstep(-0.02, 0.06, vBody.y + 0.02);
      sAlbedo = mix(vec3(0.014, 0.015, 0.02), vec3(0.16, 0.165, 0.18), neck); sRough = 0.45;`,
  })

/** The jackdaws of the tower as the simulation has them. */
export class Jackdaws {
  readonly mesh: THREE.InstancedMesh
  private readonly fly = new THREE.InstancedBufferAttribute(new Float32Array(SEATS.length * 3), 3).setUsage(THREE.DynamicDrawUsage)
  private readonly pose = new THREE.Object3D()

  constructor() {
    const geometry = createGeometry()
    geometry.setAttribute('aFly', this.fly)
    this.mesh = new THREE.InstancedMesh(geometry, createMaterial(), SEATS.length)
    this.mesh.frustumCulled = false
    this.pose.scale.setScalar(SIZE)
  }

  /** `flight` is how long ago they were startled, or null while they sit. */
  update(flight: number | null): void {
    for (let n = 0; n < SEATS.length; n++) {
      const { position, yaw, flap, folded, phase } = jackdaw(n, flight)
      this.pose.position.set(position.x, position.y, position.z)
      this.pose.rotation.set(folded * 0.5, yaw, 0, 'YXZ')
      this.pose.updateMatrix()
      this.mesh.setMatrixAt(n, this.pose.matrix)
      this.fly.setXYZ(n, flap, phase, folded)
    }
    this.mesh.instanceMatrix.needsUpdate = this.fly.needsUpdate = true
  }
}
