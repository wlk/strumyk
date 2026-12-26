import * as THREE from 'three'
import type { LeafPose } from '../sim/drift'
import { patchMaterial } from './shaderKit'

/** Leaves on the water. Positions come from the simulation. */
export class FloatingLeaves {
  readonly mesh: THREE.InstancedMesh
  private readonly matrix = new THREE.Matrix4()
  private readonly position = new THREE.Vector3()
  private readonly rotation = new THREE.Quaternion()
  private readonly size = new THREE.Vector3()
  private readonly up = new THREE.Vector3(0, 1, 0)

  constructor(texture: THREE.Texture, private readonly poses: readonly LeafPose[]) {
    const geometry = new THREE.PlaneGeometry(0.62, 1, 1, 2)
    geometry.rotateX(-Math.PI / 2)
    geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(Float32Array.from(poses, (p) => p.variant), 1))
    const material = patchMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 }), 'floating-leaf', {
      uniforms: { uLeaves: { value: texture } },
      vertexHead: 'attribute float aCell; varying vec2 vLeafUv;',
      vertexLocal: 'transformed.y += 0.12 * position.x * position.x + 0.05 * position.z * position.z;',
      vertexWorld: 'vLeafUv = (vec2(mod(aCell, 4.0), floor(aCell / 4.0)) + uv * 0.96 + 0.02) / vec2(4.0, 2.0);',
      fragmentHead: 'uniform sampler2D uLeaves; varying vec2 vLeafUv;',
      surface: /* glsl */ `
        vec4 tex = texture2D(uLeaves, vLeafUv);
        if (tex.a < 0.5) discard;
        sAlbedo = tex.rgb * 0.8; sRough = 0.35;`,
    })
    this.mesh = new THREE.InstancedMesh(geometry, material, poses.length)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
  }

  update(share: number): void {
    const count = Math.floor(this.poses.length * Math.min(1, Math.max(0, share)))
    for (let i = 0; i < count; i++) {
      const p = this.poses[i]!
      this.position.set(p.x, p.y + 0.004, p.z)
      this.rotation.setFromAxisAngle(this.up, p.yaw)
      this.matrix.compose(this.position, this.rotation, this.size.setScalar(p.size))
      this.mesh.setMatrixAt(i, this.matrix)
    }
    this.mesh.count = count
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
