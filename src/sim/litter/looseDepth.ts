import type { EnvironmentState } from '../../config/environment'
import type { WaterField } from '../../physics/buoyancy'
import type { Ground } from '../../world/ground'
import { litterDepth } from '../../world/litter'

/** Under this much snow leaves keep still. */
export const SNOWED_IN = 0.4
/** Leaves on ground that changed by more than this were buried or dug away, metres. */
export const DUG = 0.006

interface Place { readonly ground: Pick<Ground, 'changeAt'>; readonly water: Pick<WaterField, 'surfaceAt'> }

/** How deep leaves lie that boots can move, metres, if nobody was here before. */
export const looseDepth = (x: number, z: number, { ground, water }: Place, { snowCover, fallenLeaves }: Pick<EnvironmentState, 'snowCover' | 'fallenLeaves'>): number =>
  snowCover > SNOWED_IN || Math.abs(ground.changeAt(x, z)) > DUG || water.surfaceAt(x, z) !== null ? 0 : litterDepth(x, z) * fallenLeaves
