import type { Look } from '../../config/fauna'
import { add, levelDistance, scale, type Vec3 } from '../../core/math'
import { noseOf } from './errands'
import type { Animal } from './route'

/** What somebody does to the ground at one moment: a stroke of its paws, a push of its snout, a leaf that a bird turns over, a step. */
export type Act = 'dig' | 'root' | 'peck' | 'step'
export interface Stir {
  readonly act: Act
  readonly position: Vec3
  /** Where the animal looks. */
  readonly forward: Vec3
  /** 0..1, by the weight of the animal and by what it does. */
  readonly strength: number
}

/** Further away nobody hears or sees it, metres. */
const NOTICED = 26
/** How strongly they move leaves and soil. Whoever is not in this list is too light to be noticed. Small ones in dry leaves are louder than they look. */
const WEIGHT: Readonly<Partial<Record<Look, number>>> = {
  boar: 1, boarYoung: 0.85, piglet: 0.4, roeBuck: 0.6, roeDoe: 0.6, roeWinter: 0.6, fawn: 0.4, fox: 0.45, hare: 0.4,
  hedgehog: 0.35, squirrel: 0.3, squirrelDark: 0.3, squirrelWinter: 0.3, blackbird: 0.32, blackbirdHen: 0.32,
}
/** Seconds from one stroke to the next, as far as they can be told apart. The paws in the picture are faster. */
const SECONDS: Readonly<Partial<Record<Animal['action'], number>>> = { dig: 0.27, root: 0.85, peck: 0.7 }
/** Metres from one step that is heard to the next for a body with the nose one metre ahead, and how much longer they get with every metre per second. */
const STEPS = { long: 0.75, least: 0.13, faster: 0.3 } as const
/** Steps are softer than digging, and louder with every metre per second. */
const TREAD = { least: 0.35, faster: 0.09, most: 1 } as const
const GAITS: ReadonlySet<Animal['action']> = new Set(['walk', 'trot', 'run', 'hop'])
/** Where the paws dig: a part of the way from the middle of the body to the nose. */
const PAWS = 0.5

/** Listens to the animals nearby: whoever digs, turns the soil over or walks through the leaves is noticed by it. */
export class Stirring {
  /** For everybody who does something: the part of the way to the next stroke or step. */
  private readonly due = new Map<number, number>()

  /** `here`: where the ears and eyes are. */
  step(dt: number, animals: readonly Animal[], here: { readonly x: number; readonly z: number }): readonly Stir[] {
    const stirs = animals.flatMap((animal) => this.next(animal, dt, here))
    if (this.due.size > animals.length) for (const id of [...this.due.keys()]) if (!animals.some((animal) => animal.id === id)) this.due.delete(id)
    return stirs
  }

  private next(animal: Animal, dt: number, here: { readonly x: number; readonly z: number }): readonly Stir[] {
    const { id, look, action, speed, position, forward } = animal
    const weight = WEIGHT[look]
    const seconds = SECONDS[action]
    const isOnFoot = GAITS.has(action)
    if (weight === undefined || (seconds === undefined && !isOnFoot) || levelDistance(position, here) > NOTICED) return []
    const nose = noseOf(look) * animal.scale
    const part = isOnFoot ? (speed * dt) / (Math.max(STEPS.least, nose * STEPS.long) + speed * STEPS.faster) : dt / seconds!
    const due = (this.due.get(id) ?? 0) + part
    this.due.set(id, due % 1)
    if (due < 1) return []
    if (isOnFoot) return [{ act: 'step', position, forward, strength: weight * Math.min(TREAD.most, TREAD.least + TREAD.faster * speed) }]
    const act = action as Exclude<Act, 'step'>
    return [{ act, position: add(position, scale(forward, act === 'dig' ? nose * PAWS : nose)), forward, strength: weight }]
  }
}
