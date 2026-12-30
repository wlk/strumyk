import type { Quality } from '../config/settings'
import type { LeafFallPlan } from '../sim/leafFall/leafFall'
import type { LeafPlan } from '../sim/litter/leafLitter'
import type { MirrorPlan } from './stillMirror'

export interface QualityPreset {
  readonly pixelRatio: number
  readonly samples: number
  /** Pixels along the edge of the pictures of all surfaces, and of their slopes. */
  readonly textureSize: number
  readonly reliefSize: number
  readonly terrainCell: number
  /** Trees closer than this are drawn with all twigs. */
  readonly nearTrees: number
  readonly leavesPerMetre: number
  /** The leaves around the player that boots can move. Fewer ones are larger, so that they still cover the ground. */
  readonly litter: LeafPlan
  /** The leaves that come down from the trees. */
  readonly leafFall: LeafFallPlan
  /** Pixels along the side of the picture of the shadows close by, and of those far away. */
  readonly shadowSize: number
  readonly farShadowSize: number
  readonly occlusion: boolean
  readonly particles: number
  /** Layers of fur on animals nearby, including the skin; 1 is no fur. */
  readonly furLayers: number
  readonly mirror: MirrorPlan
  /** Drawn even if `pixelRatio` alone gives fewer: small screens have few, but very dense CSS pixels. */
  readonly leastPixels: number
  /** Draw fewer pixels when the device cannot keep up. */
  readonly adaptive: boolean
}

const DESK = { leastPixels: 0, adaptive: false } as const

export const QUALITY: Record<Quality, QualityPreset> = {
  low: { pixelRatio: 0.8, samples: 2, textureSize: 512, reliefSize: 512, terrainCell: 0.25, nearTrees: 8, leavesPerMetre: 8, litter: { perMetre: 120, reach: 5, size: 1.4 }, leafFall: { most: 600, share: 0.6 }, shadowSize: 1024, farShadowSize: 1024, occlusion: false, particles: 0.35, furLayers: 1, mirror: { share: 0.4, most: 640 }, ...DESK },
  medium: { pixelRatio: 1, samples: 4, textureSize: 1024, reliefSize: 1024, terrainCell: 0.15, nearTrees: 14, leavesPerMetre: 20, litter: { perMetre: 280, reach: 6.5, size: 1.14 }, leafFall: { most: 900, share: 0.8 }, shadowSize: 2048, farShadowSize: 1536, occlusion: true, particles: 0.7, furLayers: 9, mirror: { share: 0.45, most: 1280 }, ...DESK },
  high: { pixelRatio: 1.5, samples: 4, textureSize: 1024, reliefSize: 1024, terrainCell: 0.1, nearTrees: 17, leavesPerMetre: 36, litter: { perMetre: 480, reach: 8, size: 1 }, leafFall: { most: 1200, share: 1 }, shadowSize: 2048, farShadowSize: 2048, occlusion: true, particles: 1, furLayers: 14, mirror: { share: 0.5, most: 1920 }, ...DESK },
}

/** All surfaces at 1024 pixels fill 240 MB of graphics memory. Phones close pages that take so much, and small screens do not show the difference. */
const HANDHELD_TEXTURES = { colors: 768, relief: 512, farShadows: 1024 } as const
/** The mirror image in the water is at most so many pixels wide there, or high on an upright screen: then it takes about 12 MB, and 18 MB on a tablet. */
const HANDHELD_MIRROR = 800

const HANDHELD_PIXELS: Readonly<Record<Quality, number>> = { low: 600_000, medium: 900_000, high: 1_400_000 }

/** Phones and tablets draw the same forest, but fit the number of pixels to the screen and to their speed. */
export const presetOf = (quality: Quality, handheld: boolean): QualityPreset =>
  handheld
    ? {
        ...QUALITY[quality], leastPixels: HANDHELD_PIXELS[quality], adaptive: true,
        textureSize: Math.min(HANDHELD_TEXTURES.colors, QUALITY[quality].textureSize), reliefSize: Math.min(HANDHELD_TEXTURES.relief, QUALITY[quality].reliefSize),
        farShadowSize: Math.min(HANDHELD_TEXTURES.farShadows, QUALITY[quality].farShadowSize),
        mirror: { ...QUALITY[quality].mirror, most: Math.min(HANDHELD_MIRROR, QUALITY[quality].mirror.most) },
      }
    : QUALITY[quality]
