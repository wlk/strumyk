import type { EnvironmentState } from '../config/environment'
import type { Species } from './treeSkeleton'

/** Share of its leaves that a tree or bush still has, 0..1. Young trees keep them longer than the crowns, and evergreens for ever. */
export const leavesLeft = ({ understorey, evergreen = 0 }: Pick<Species, 'evergreen' | 'understorey'>, env: Pick<EnvironmentState, 'foliage' | 'understorey'>): number =>
  Math.max(evergreen, understorey ? env.understorey : env.foliage)
