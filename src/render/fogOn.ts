import type * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'

/** Meshes with a shader of their own do not get the mist of the scene by themselves. */
export const fogOn = ({ material }: THREE.Mesh, { fogColor, fogDensity }: EnvironmentState): void => {
  const { fogColor: color, fogDensity: density } = (material as THREE.ShaderMaterial).uniforms
  color!.value.setRGB(...fogColor)
  density!.value = fogDensity
}
