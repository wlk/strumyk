import * as THREE from 'three'

export const FULLSCREEN = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`

/** A program that works on a whole picture, pixel by pixel. */
export const pictureMaterial = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false })

/** Makes one picture out of another. */
export class Fullscreen {
  readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  constructor() { this.quad.frustumCulled = false }

  draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material
    renderer.setRenderTarget(into)
    renderer.render(this.quad, this.camera)
  }

  dispose(): void { this.quad.geometry.dispose() }
}
