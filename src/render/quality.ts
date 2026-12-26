import type { Quality } from '../config/settings'

export interface QualityPreset {
  readonly pixelRatio: number
  readonly samples: number
  readonly textureSize: number
  readonly terrainCell: number
  /** Trees closer than this are drawn with all twigs. */
  readonly nearTrees: number
  readonly leavesPerMetre: number
  readonly shadowSize: number
  readonly occlusion: boolean
  readonly particles: number
  readonly reflectionSize: number
}

export const QUALITY: Record<Quality, QualityPreset> = {
  low: { pixelRatio: 0.8, samples: 2, textureSize: 512, terrainCell: 0.25, nearTrees: 8, leavesPerMetre: 8, shadowSize: 1024, occlusion: false, particles: 0.35, reflectionSize: 64 },
  medium: { pixelRatio: 1, samples: 4, textureSize: 1024, terrainCell: 0.15, nearTrees: 14, leavesPerMetre: 20, shadowSize: 2048, occlusion: true, particles: 0.7, reflectionSize: 128 },
  high: { pixelRatio: 1.5, samples: 4, textureSize: 1024, terrainCell: 0.1, nearTrees: 20, leavesPerMetre: 36, shadowSize: 2048, occlusion: true, particles: 1, reflectionSize: 192 },
}
