import type { Vec3 } from '../core/math'
import { between, type Random } from '../core/random'
import { handleWith, type GameEvent, type Handlers } from '../game/events'
import type { SoilAction } from '../game/gear'
import type { StepSurface } from '../game/systems/footsteps'
import type { Pace } from '../player/player'
import type { Lens, MarkKind, Spot } from '../sim/lens'

/** Whoever looks through the lens. */
export interface Looker {
  readonly feet: Vec3
  readonly eye: Vec3
  readonly yaw: number
  /** Where a tree stands. */
  readonly treeAt: (id: number) => Vec3 | null
}

/** Marks on average, and the distance from the feet at which there are none any more, metres. */
const SPLASH = { most: 3.6, within: 2.2, after: [0.08, 0.3] } as const
const SHAKEN = { drops: 3.5, snow: 4, within: 3.2, after: [0.25, 1.1] } as const
/** What boots throw up, on average with every step. */
const STEPS: Readonly<Partial<Record<StepSurface, { readonly kind: MarkKind; readonly marks: Readonly<Record<Pace, number>> }>>> = {
  mud: { kind: 'mud', marks: { quiet: 0, walk: 0, run: 0.14 } },
  water: { kind: 'water', marks: { quiet: 0, walk: 0.02, run: 0.17 } },
}
const FROM_BOOTS = [0.05, 0.25] as const
const DUG: Readonly<Record<SoilAction, number>> = { dig: 0.12, heap: 0.06, daub: 0.5, scrape: 0.3, crumble: 0.05 }
const NEAR = 1.7
/** Bits of a twig that touches the face, for each step in which it does. Snow falls off more easily than leaves. */
const BRUSHED = { bits: 0.026, snow: 0.09 } as const
/** The face is this wide, metres: what brushes it there leaves its mark at the edge of the picture. */
const FACE = 0.3

const awayFrom = ({ x, z }: Vec3, { feet }: Looker): number => Math.hypot(x - feet.x, z - feet.z)
/** 1 at the feet, 0 at this distance. */
const nearness = (away: number, within: number): number => Math.max(0, 1 - away / within)

type Hit = readonly [lens: Lens, looker: Looker, random: Random]
const fromBelow = (random: Random) => (): Spot => ({ right: between(random, -1, 1), up: between(random, -1, 0) })
const fromAbove = (random: Random) => (): Spot => ({ right: between(random, -1, 1), up: between(random, -0.2, 1) })

/** What leaves its marks. One line each. */
const HITS: Handlers<Hit> = {
  brush: ({ face }, lens, { eye, yaw }, random) => {
    if (!face) return
    const [dx, dz] = [face.position.x - eye.x, face.position.z - eye.z]
    const spot = (): Spot => ({ right: (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / FACE, up: (face.position.y - eye.y) / FACE })
    lens.some(random() < face.leaves ? 'leaf' : 'twig', BRUSHED.bits, spot)
    lens.some('snow', BRUSHED.snow * face.snow, spot)
  },
  shake: ({ treeId, drops, snow }, lens, looker, random) => {
    const tree = looker.treeAt(treeId)
    const near = tree ? nearness(awayFrom(tree, looker), SHAKEN.within) : 0
    lens.some('water', drops * SHAKEN.drops * near, fromAbove(random), SHAKEN.after)
    lens.some('snow', snow * SHAKEN.snow * near, fromAbove(random), SHAKEN.after)
  },
  soil: ({ action, position }, lens, looker, random) => { lens.some('mud', DUG[action] * nearness(awayFrom(position, looker), NEAR), fromBelow(random), FROM_BOOTS) },
  splash: ({ strength, position }, lens, looker, random) => { lens.some('water', SPLASH.most * strength ** 1.5 * nearness(awayFrom(position, looker), SPLASH.within), fromBelow(random), SPLASH.after) },
  step: ({ surface, pace, position }, lens, looker, random) => {
    const thrown = STEPS[surface]
    if (thrown && awayFrom(position, looker) < NEAR) lens.some(thrown.kind, thrown.marks[pace], fromBelow(random), FROM_BOOTS)
  },
}

/** Something happened, and maybe some of it lands on the lens. Most of it does not. */
export const throwAtLens = (event: GameEvent, ...hit: Hit): void => handleWith(HITS, event, ...hit)
