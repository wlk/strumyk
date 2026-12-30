import { quatFromYaw } from '../../core/math'
import type { Item } from '../../physics/physicsWorld'
import { besideFeeder } from '../../world/feeder/place'
import { thingOf } from '../../world/thingNumbers'
import { carriedIds, type LyingThing, type SavedWalk } from '../savedWalk'
import { Approach } from './approach'
import { Building } from './building'
import { Clock } from './clock'
import { Discoveries } from './discoveries'
import { Handiwork } from './handiwork'
import { Logbook } from './logbook'
import { LostThings } from './lostThings'
import { Rainwater } from './rainwater'
import { ShovelPlace } from './shovelPlace'
import { Sightseeing } from './sightseeing'
import type { Stage } from './stage'

/** What the player leaves behind, to go on later. */
export class Memory {
  constructor(private readonly stage: Stage) {}

  /**
   * All that the player changed. `yaw` and `pitch` are the direction of the view.
   * `far`: things that others in the room moved where this player has not been, so that they exist here only by word.
   */
  remember({ yaw, pitch }: { readonly yaw: number; readonly pitch: number }, far: readonly LyingThing[]): SavedWalk {
    const { stage, stage: { player, ground, water } } = this
    const { carried } = stage.get(Handiwork).gear
    return {
      ...carried,
      seconds: stage.get(Clock).time,
      logged: stage.get(Logbook).logged,
      player: { ...player.foothold, yaw, pitch, crouching: player.isCrouching },
      soil: ground.changes(),
      mud: [...stage.get(Building).daub.all],
      water: water.raised(),
      rain: stage.get(Rainwater).gathered,
      things: this.things(new Set(carriedIds(carried)), far),
      shovelSpot: stage.get(ShovelPlace).spot,
      places: stage.get(Discoveries).places,
      sights: stage.get(Sightseeing).seen,
    }
  }

  /** `inHands`: a hand may still be on its way to what counts as carried. What is just being thrown or laid down does not any more: it falls from there. */
  private things(inHands: ReadonlySet<number>, far: readonly LyingThing[]): readonly LyingThing[] {
    const { stage, stage: { physics } } = this
    const lost = stage.get(LostThings)
    // The shovel in its hiding place belongs to the forest, and what gets lost turns up again where it was in the beginning.
    const isHidden = (item: Item): boolean => item.body.isFixed() && !physics.isFast(item)
    const lying = [...physics.items.values()].filter((item) => item.body.isEnabled() && !isHidden(item) && !inHands.has(item.id) && !lost.isLost(item.body.translation()))
    const told = far.filter(({ id, position }) => !physics.items.has(id) && !lost.isLost(position))
    // The word of the others is newer than what an earlier walk knew.
    const newer = new Set(told.map(({ id }) => id))
    return [
      ...told,
      ...stage.get(Approach).waiting.filter(({ id }) => !newer.has(id)),
      ...lying.map((item) => {
        const fast = physics.isFast(item)
        return { id: item.id, position: item.body.translation(), rotation: item.body.rotation(), awake: !fast && !physics.isAtRest(item), fast }
      }),
    ]
  }

  /** The player and everything that belongs to no place in the forest. */
  resume(walk: SavedWalk): void {
    const { stage, stage: { player, physics, layout, ground } } = this
    const { x, y, z, crouching } = walk.player
    const [toX, toZ] = besideFeeder(x, z, y - ground.heightAt(x, z))
    player.resume({ x: toX, y, z: toZ }, crouching)
    const { feet } = player
    for (const id of carriedIds(walk)) if (id !== stage.get(ShovelPlace).id) physics.addItem(thingOf(layout, id)!, feet, quatFromYaw(0))
    stage.get(Handiwork).gear.resume(walk)
    this.recall(walk)
  }

  /** What the player knows of the forest and how long they have walked. */
  recall({ places, sights, seconds, logged }: Pick<SavedWalk, 'places' | 'sights' | 'seconds' | 'logged'>): void {
    this.stage.get(Discoveries).recall(places)
    this.stage.get(Sightseeing).recall(sights)
    this.stage.get(Clock).set(seconds)
    this.stage.get(Logbook).recall(logged)
  }
}
