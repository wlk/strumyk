import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { lerp, smoothstep } from '../core/math'
import type { BushName } from '../world/bushes'
import { leavesLeft } from '../world/leavesLeft'
import type { Species } from '../world/treeSkeleton'
import type { CardPlan, LeafTint } from './foliage'
import { SPRAYS } from './sprays'
import type { TwigLook } from './woodMaterial'

type Rgb = readonly [number, number, number]
/** Every leaf has a colour somewhere between these two. */
type Tints = readonly [Rgb, Rgb]

/** What one sees of a bush besides its outline. Trees have the colours of the season instead. */
interface BushLook {
  readonly cards: CardPlan
  /** Colours of the leaves when they come out, in summer, and after they have turned. */
  readonly fresh: Tints
  readonly full: Tints
  readonly turned: Tints
  /** Everything thinner than a finger. */
  readonly twigs: Rgb
  /** Berries, which are ripe when the leaves have turned, and stay for the thrushes. */
  readonly berries?: Rgb
}

export const BUSH_LOOKS: Readonly<Record<BushName, BushLook>> = {
  bramble: {
    cards: { perTip: 1.5, size: [0.34, 0.52], cells: SPRAYS.trefoils, rise: 0.5, side: 0.25 }, twigs: [0.19, 0.075, 0.055],
    fresh: [[0.09, 0.17, 0.035], [0.15, 0.24, 0.05]], full: [[0.03, 0.08, 0.016], [0.07, 0.14, 0.028]], turned: [[0.04, 0.095, 0.02], [0.19, 0.075, 0.028]],
  },
  dogwood: {
    cards: { perTip: 1, size: [0.26, 0.4], cells: SPRAYS.young, rise: 0.7, side: 0.8 }, twigs: [0.185, 0.052, 0.04],
    fresh: [[0.12, 0.2, 0.04], [0.2, 0.28, 0.07]], full: [[0.04, 0.095, 0.022], [0.08, 0.15, 0.035]], turned: [[0.15, 0.022, 0.02], [0.33, 0.065, 0.03]],
  },
  elder: {
    cards: { perTip: 1.6, size: [0.4, 0.62], cells: SPRAYS.young, rise: 0.5, side: 0.6 }, twigs: [0.19, 0.16, 0.125],
    fresh: [[0.11, 0.2, 0.04], [0.18, 0.28, 0.065]], full: [[0.035, 0.085, 0.02], [0.075, 0.145, 0.033]], turned: [[0.2, 0.22, 0.04], [0.42, 0.36, 0.06]],
  },
  // In May it is white with blossom.
  hawthorn: {
    cards: { perTip: 1.5, size: [0.2, 0.34], cells: SPRAYS.crown, rise: 0.6, side: 0.6 }, twigs: [0.1, 0.088, 0.08], berries: [0.3, 0.02, 0.012],
    fresh: [[0.13, 0.21, 0.05], [0.66, 0.66, 0.56]], full: [[0.03, 0.072, 0.015], [0.06, 0.115, 0.024]], turned: [[0.28, 0.09, 0.02], [0.5, 0.27, 0.04]],
  },
  juniper: {
    cards: { perTip: 1.8, size: [0.22, 0.38], cells: SPRAYS.needles, rise: 1.1, side: 1.5 }, twigs: [0.12, 0.08, 0.055],
    fresh: [[0.06, 0.11, 0.04], [0.13, 0.2, 0.07]], full: [[0.045, 0.085, 0.034], [0.1, 0.15, 0.062]], turned: [[0.042, 0.072, 0.033], [0.09, 0.125, 0.058]],
  },
}

/** How far each leaf of a bush turns away from the others on its twig, as a slope. */
const TURN = 1.1
/** Leaves have turned when the herbs die back: the upper and the lower end of that. */
const TURNS = { from: 0.85, to: 0.35 } as const

/** The numbers that the shaders read about one kind of bush, and what sets them. */
export interface BushTint { readonly leaves: LeafTint; readonly wood: TwigLook; update(env: EnvironmentState): void }

export const createBushTint = (species: Species, { fresh, full, turned, twigs, berries = [0, 0, 0] }: BushLook): BushTint => {
  const uTwig = { value: new THREE.Color(...twigs) }
  const leaves = { uLeafA: { value: new THREE.Color() }, uLeafB: { value: new THREE.Color() }, uLeafing: { value: new THREE.Vector2() }, uTurn: { value: TURN }, uStalk: uTwig }
  const wood = { uTwig, uFruit: { value: new THREE.Vector4(...berries, 0) }, uHides: { value: 0 } }
  return {
    leaves, wood,
    update: (env) => {
      const [young, old] = [env.flowers, smoothstep(-TURNS.from, -TURNS.to, -env.herbs)]
      const channel = (tint: 0 | 1, n: 0 | 1 | 2): number => lerp(lerp(full[tint][n], fresh[tint][n], young), turned[tint][n], old)
      leaves.uLeafA.value.setRGB(channel(0, 0), channel(0, 1), channel(0, 2))
      leaves.uLeafB.value.setRGB(channel(1, 0), channel(1, 1), channel(1, 2))
      leaves.uLeafing.value.setScalar(leavesLeft(species, env))
      wood.uFruit.value.w = old
    },
  }
}
