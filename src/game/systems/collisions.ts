import { levelLength, type Vec3 } from '../../core/math'
import type { Impact, Item, Owner } from '../../physics/physicsWorld'
import { Building } from './building'
import type { Stage, System } from './stage'
import { Woods } from './woods'

export type Surface = 'wood' | 'ground' | 'stone'
/** Two hard things met. */
export interface ImpactEvent { readonly type: 'impact'; readonly surface: Surface; readonly position: Vec3; readonly strength: number }

/** Something flew against `other`. `force`: change of its speed times its weight, kg m/s. */
export interface ImpactOn { readonly other: Owner; readonly position: Vec3; readonly force: number }

const QUIET_IMPACT = 0.5
/** What it takes to shake a tree with something thrown: m/s, and then as hard as the thing is fast and heavy. */
const SHAKE = { from: 2, most: 0.7, divisor: 14, heaviest: 2, hand: 0.3 } as const

/** Everything moves, and what hits something hard is heard. */
export class Collisions implements System {
  constructor(private readonly stage: Stage) {}

  step(): void {
    this.stage.physics.step()
    for (const impact of this.stage.physics.takeImpacts()) this.report(impact)
  }

  private report({ itemId, other, position, strength }: Impact): void {
    const { items, led } = this.stage.physics
    // What another player moves hits things where they play, and they tell.
    if (strength < QUIET_IMPACT || led.has(itemId) || (other.type === 'item' && led.has(other.id))) return
    const item = items.get(itemId)
    this.stage.events.add({ type: 'impact', surface: this.surfaceOf(item, other), position, strength })
    if (item) this.stage.get(Building).hit({ other, position, force: strength * item.mass })
    if (other.type === 'tree' && item && strength > SHAKE.from) this.shake(other.id, item, strength)
  }

  private surfaceOf(item: Item | undefined, other: Owner): Surface {
    // Moss is as soft as the ground, whatever it falls on.
    if (other.type === 'ground' || other.type === 'mud' || item?.kind === 'moss') return 'ground'
    const onStone = other.type === 'stone' || (other.type === 'item' && this.stage.physics.items.get(other.id)?.kind === 'rock')
    return item?.kind === 'rock' && onStone ? 'stone' : 'wood'
  }

  private shake(treeId: number, { body, mass }: Item, strength: number): void {
    const v = body.linvel()
    const speed = Math.max(0.1, levelLength(v))
    this.stage.get(Woods).shakeTree(treeId, Math.min(SHAKE.most, (strength * Math.min(SHAKE.heaviest, mass + SHAKE.hand)) / SHAKE.divisor), -v.x / speed, -v.z / speed)
  }
}
