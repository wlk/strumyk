import { clamp01, lerp3, vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'
import { elbowOf, HANGING_ELBOW, type Hold } from './carrying'
import { onThing } from './grasp'
import type { Grips } from './grips'
import { turnFist } from './handle'
import type { HandPose } from './handPose'
import type { Hands, View } from './hands'
import { reachToLay, stillLifted, type Laying } from './layingDown'
import { holdDuring, liftedDuring, type Launch } from './launch'
import { pressingDuring, type Climb } from './ontoTrunk'
import { liftedAt, reachAt, type PickUp } from './pickUp'
import { gripsOnWood } from './pulling'
import { gripsRaising, type Raising } from './raising'
import type { Reach, Reaching, Thing, Things } from './reach'
import { reachedTrunk } from './shaking'
import { handsOnRock, reachedRock, type Shoving } from './shoving'
import { barOf, gripShovel, sideUp } from './shovelling'
import { SIDES, type BonePose, type Side } from './skeleton'
import { FIXED } from './still'
import { yawOf } from './stoop'

/** A hand that does something with a thing, and how far it is on its way there. Null for one that holds what it holds. */
export interface Busy { readonly grip: HandPose; readonly thing: Thing; readonly reach: Reach | null }
type Both = Readonly<Record<Side, Busy | null>>
const NOTHING: Both = Object.freeze({ left: null, right: null })
const onTrunk = (grips: Grips): Thing => ({ what: grips, at: FIXED, id: null })

/** Elbows of somebody who pushes: outward and back, the forearms point to where the push goes. */
const PUSHING_ELBOW = vec3(0.75, -0.35, 0.5)

export interface Handling { readonly grips: Grips; readonly things: Things; readonly reaching: Reaching }
export const handlingBy = (left?: Busy | null, right?: Busy | null): Handling => ({
  grips: { left: left?.grip ?? null, right: right?.grip ?? null }, things: { left: left?.thing ?? null, right: right?.thing ?? null },
  reaching: { left: left?.reach ?? null, right: right?.reach ?? null },
})
/** Where a thing appears in the picture: hands follow it, never the other way round. */
export type Drawn = (item: Item) => BonePose

const both = (grips: Grips, thing: Thing, reach: Reach | null): Both => {
  const one = (side: Side): Busy | null => { const grip = grips[side]; return grip && { grip, thing, reach } }
  return { left: one('left'), right: one('right') }
}

const pulling = (item: Item, { pull, time, reaching }: NonNullable<Hands['work']['dragging']>, view: View, twist: number, drawn: Drawn, ago: number): Both => {
  const done = clamp01((time - ago) / Math.max(reaching, 1e-6))
  const at = drawn(item)
  // Whenever a hand has to take the wood in another way, that is something new for it.
  return both(gripsOnWood(pull, at, view, twist), { what: pull.thumbs, at, id: item.id }, done < 1 ? { hand: done, body: done } : null)
}

/** Elbows point where they have to for what the arms do, unless the grip itself knows better. `share` 0..1: only from the moment on when the thing is lifted. */
const withElbows = (hands: Both, view: View, hold: Hold | null, share: number): Both => {
  if (!hold || share <= 0) return hands
  const elbow = lerp3(HANGING_ELBOW, hold.elbow, share)
  const one = (side: Side): Busy | null => {
    const busy = hands[side]
    return busy && { ...busy, grip: { ...busy.grip, elbow: busy.grip.elbow ?? elbowOf(side, elbow, yawOf(view)) } }
  }
  return { left: one('left'), right: one('right') }
}

/** On the way to a thing, or with it. */
const holding = (pickUp: PickUp, drawn: Drawn, ago: number): Both => {
  const [reach, at] = [reachAt(pickUp, ago), drawn(pickUp.item)]
  return both(onThing(pickUp.grasp(liftedAt(pickUp, ago)), at), { what: pickUp.item, at, id: pickUp.item.id }, reach.hand < 1 || reach.body > 0 ? reach : null)
}
/** Hands move on a shovel while it moves in front of the body, and the left one comes while it is lifted. */
const taking = (pickUp: PickUp, view: View, twist: number, forearm: number, drawn: Drawn, ago: number): Both => {
  const [held, lifted] = [holding(pickUp, drawn, ago), liftedAt(pickUp, ago)]
  if (pickUp.item.kind !== 'shovel' || lifted === 0 || !held.right) return held
  const [at, up] = [drawn(pickUp.item), sideUp(pickUp.grasp)]
  const { left, right } = gripShovel(at, view, twist, up, forearm)
  const hanging = elbowOf('right', HANGING_ELBOW, yawOf(view))
  return {
    left: { grip: left, thing: { what: pickUp.item, at, id: pickUp.item.id }, reach: lifted < 1 ? { hand: lifted, body: 0 } : null },
    right: { ...held.right, grip: turnFist({ ...held.right.grip, elbow: hanging }, right, 'right', barOf(at, up), lifted) },
  }
}

const throwing = (launch: Launch, view: View, drawn: Drawn): Both => {
  const [at, lifted] = [drawn(launch.item), liftedDuring(launch)]
  return withElbows(both(onThing(launch.grasp(lifted), at), { what: launch.item, at, id: launch.item.id }, null), view, holdDuring(launch), lifted)
}

const raisingWood = (raising: Raising, view: View, twist: number, drawn: Drawn): Both => {
  const at = drawn(raising.item)
  const { hold } = raising
  return both(gripsRaising(raising, at, view, twist), { what: hold.type === 'stick' ? raising.item : hold.pull.thumbs, at, id: raising.item.id }, null)
}

/** Hands against a rock, whether it moves or not. */
const shoving = (shove: Shoving, view: View, drawn: Drawn, ago: number): Both => {
  const { item, grips, again } = shove
  const [done, at] = [reachedRock(shove, ago), item ? drawn(item) : FIXED]
  const on = handsOnRock(shove, at)
  const placed = (side: Side): HandPose | null => { const grip = on[side]; return grip && { ...grip, elbow: elbowOf(side, PUSHING_ELBOW, yawOf(view)) } }
  return both({ left: placed('left'), right: placed('right') }, { what: grips, at, id: item?.id ?? null }, done < 1 ? { hand: done, body: again ? 1 : done } : null)
}

/** Down to the ground with it, the way it was lifted. */
const layingDown = (laying: Laying, view: View, hold: Hold | null, drawn: Drawn, ago: number): Both => {
  const { item, grasp } = laying
  const [at, lifted] = [drawn(item), stillLifted(laying, ago)]
  return withElbows(both(onThing(grasp(lifted), at), { what: item, at, id: item.id }, reachToLay(laying, ago)), view, hold, lifted)
}

/** What both hands do at the moment, `ago` seconds before the last step. */
export const handlingOf = (hands: Hands, view: View, drawn: Drawn, ago: number, climb: Climb | null = null): Handling => {
  const { taken, dragging, launch, raising, laying, hold, stowing, shaking, shove, forearm } = hands.work
  const twist = hands.twistAt()
  // Whatever was taken in the meantime has to wait until the hand has thrown the last thing, laid it down or stood it up.
  const main = launch ? throwing(launch, view, drawn)
    : laying ? layingDown(laying, view, hold, drawn, ago)
      : raising ? raisingWood(raising, view, twist, drawn)
        : taken ? withElbows(taking(taken, view, twist, forearm, drawn, ago), view, hold, liftedAt(taken, ago))
          : dragging && hands.item ? pulling(hands.item, dragging, view, twist, drawn, ago) : NOTHING
  // A hand that brings something into the backpack finishes that first.
  const packing = SIDES.map((side) => (stowing[side] ? holding(stowing[side], drawn, ago) : NOTHING))
  // It leans against a rock although the other one, or both, held something before.
  const against = shove ? shoving(shove, view, drawn, ago) : NOTHING
  const reached = shaking ? reachedTrunk(shaking, ago) : 0
  const pushing = shaking ? both(shaking.grips, onTrunk(shaking.grips), reached < 1 ? { hand: reached, body: reached } : null) : NOTHING
  // Only a hand that has nothing else to do is free to press on a trunk.
  const reaching = climb && pressingDuring(climb)
  const pressing = climb && reaching !== null ? both(climb.grips, onTrunk(climb.grips), reaching < 1 ? { hand: reaching, body: 0 } : null) : NOTHING
  const [left, right] = SIDES.map((side) => packing[0]![side] ?? packing[1]![side] ?? against[side] ?? main[side] ?? pushing[side] ?? pressing[side])
  return handlingBy(left, right)
}
