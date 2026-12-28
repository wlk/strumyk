import type { EnvironmentState } from '../config/environment'
import { shared } from './shaderKit'

/**
 * What many shaders have to know of season and weather, one line each, by the alphabet of the uniforms. What only one part of the
 * picture needs, it sets by itself.
 */
export const shareEnvironment = (env: EnvironmentState): void => {
  shared.uFlowers.value = env.flowers
  shared.uHerbs.value = env.herbs
  shared.uIce.value = env.ice
  shared.uLeafA.value.setRGB(...env.foliageColorA)
  shared.uLeafB.value.setRGB(...env.foliageColorB)
  shared.uLeafing.value.set(env.foliage, env.understorey)
  shared.uLitterTint.value.setRGB(...env.litterTint)
  shared.uRain.value = env.rainRate
  shared.uSnow.value = env.snowCover
  shared.uSnowfall.value = env.snowRate
  shared.uWet.value = env.wetness
  shared.uWind.value = env.wind
}
