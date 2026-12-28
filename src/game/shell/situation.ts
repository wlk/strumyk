import type { Belongings } from '../../ui/hotbar'
import type { Situation } from '../../ui/hints'
import type { Simulation } from '../simulation'
import { Sitting } from '../systems/sitting'

/** What the player can do right now. Hints and buttons say the same because both are made of this. */
export const situationOf = (sim: Simulation, yaw: number): Situation => {
  const { gear, physics, player, footwork } = sim
  const sitting = sim.get(Sitting)
  const target = gear.aim()
  const kick = footwork.kickTarget()
  return {
    held: gear.hands.item?.kind ?? null, dragging: gear.hands.state.mode === 'dragging',
    target: target?.type === 'item' ? physics.items.get(target.id)?.kind ?? null : target ? 'tree' : null,
    climbable: player.climbable(yaw), canDig: !sitting.isSitting && gear.digSpot() !== null, hasSoil: gear.hasSoil, icy: kick?.type === 'ice',
    kickable: kick ? kick.type === 'ice' || kick.owner.type === 'tree' || kick.owner.type === 'item' : footwork.leavesAhead() > 0, bothHands: !gear.canCollect,
    seat: sitting.canSit, sitting: sitting.isSitting,
  }
}

export const belongingsOf = ({ gear }: Simulation): Belongings => ({ pack: gear.backpack, held: gear.hands.item?.kind ?? null, selected: gear.selectedSlot })
