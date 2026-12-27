import type { FallenWood } from '../layout'
import type { Bracket } from './brackets'
import type { CutFace } from './timber'

/** What one place of the photos is made of, besides the ground and the trees. */
export interface Scene { readonly wood: readonly FallenWood[]; readonly cuts: readonly CutFace[]; readonly brackets: readonly Bracket[] }
