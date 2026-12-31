import { lerp, levelDistance, turnBetween } from '../../core/math'
import { between } from '../../core/random'
import { move, stay, type Leg } from './route'
import { isInSight } from './sight'
import { cutWay, findWay, onGround, roughWay, toward, wandering, WALKERS, type Place, type Range, type Runner, type Scene, type Walker } from './walking'

/** How somebody gets away: at full speed for so many metres, and then it looks back for so many seconds. `hooks`: it jinks to both sides, radians. */
interface Escape { readonly runs: Range; readonly looksBack: Range; readonly hooks?: number }
const SHORT: Escape = { runs: [4, 8], looksBack: [0.5, 1.5] }
const ESCAPES: Readonly<Record<Runner, Escape>> = {
  roeDeer: { runs: [20, 32], looksBack: [1.5, 4] }, wildBoar: { runs: [15, 24], looksBack: [1, 2.5] }, fox: { runs: [13, 20], looksBack: [1.5, 4] },
  hare: { runs: [16, 28], looksBack: [1.5, 4], hooks: 0.6 }, squirrel: SHORT, hedgehog: SHORT, blackbird: SHORT, mallards: SHORT,
}
/** From running to standing it trots for so many metres. */
const CALMS = 4
/** A hare changes its side every so many metres, as long as it runs. */
const HOOK = 5

/**
 * Directions that are compared, radians from straight away from the player, and how far each of them is looked at, metres. Who finds none of them
 * tries to slip past whatever is there, between narrower gaps and to all sides.
 */
const TURNS = { usual: [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3], cornered: [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 2.8] } as const
const LOOKS = 12
/** What a direction is worth: the metres that it leads away, fewer for every metre up or down and every radian from where it looks now, and more if nobody sees it at the end. */
const WORTH = { climb: 1, turn: 1, hidden: 8 } as const
/** Shorter ways are none, metres. */
const LEAST = 1.6
const LONGEST = 48
/** Straight lines are for people: they waver by about so many radians. */
const WAVERS = 0.14
/** Who flees goes up a hill steeper than somebody who has time, by this share of the way to the steepest it can climb, and closer to trunks. */
const HASTE = { steep: 0.2, room: 0.85, squeezes: 0.6 } as const

const climbOf = ({ habitat }: Scene, way: readonly Place[]): number =>
  way.map(({ x, z }) => habitat.heightAt(x, z)).reduce((sum, height, n, all) => (n === 0 ? 0 : sum + Math.abs(height - all[n - 1]!)), 0)

/** The best direction to get away, or null where none leads anywhere. */
const directionOf = (scene: Scene, walker: Walker, from: Place, facing: number, turns: readonly number[]): number | null => {
  const { watcher } = scene
  const away = toward(watcher, from)
  let best: { readonly direction: number; readonly worth: number } | null = null
  for (const turn of turns) {
    const direction = away + turn
    const way = roughWay(scene, walker, from, () => direction, LOOKS, facing)
    const end = way.at(-1)!
    if (levelDistance(from, end) < LEAST) continue
    const hidden = isInSight(scene, end) ? 0 : WORTH.hidden
    const worth = levelDistance(watcher, end) - levelDistance(watcher, from) + hidden - WORTH.climb * climbOf(scene, way) - WORTH.turn * Math.abs(turnBetween(facing, direction))
    if (worth > (best?.worth ?? -Infinity)) best = { direction, worth }
  }
  return best?.direction ?? null
}

/**
 * Away from the player, to where it is easy to go and hard to see. `facing`: where it looks at the moment. `isChased`: it runs, and looks back when it
 * feels safe. Everybody else just goes home. Null for somebody who is cornered.
 */
export const runAway = (scene: Scene, kind: Runner, from: Place, facing: number, isChased: boolean): readonly Leg[] | null => {
  const { watcher, random } = scene
  const { runs, looksBack, hooks = 0 } = ESCAPES[kind]
  const walker = WALKERS[kind]
  // Somebody surprised closer than it likes must still be able to leave.
  const bold = { ...walker, shy: 0, room: walker.room * HASTE.room, easy: isChased ? lerp(walker.easy, walker.steep, HASTE.steep) : walker.easy }
  const squeezed = { ...bold, room: walker.room * HASTE.squeezes, easy: walker.steep }
  const usual = directionOf(scene, bold, from, facing, TURNS.usual)
  const [who, direction] = usual === null ? [squeezed, directionOf(scene, squeezed, from, facing, TURNS.cornered)] : [bold, usual]
  if (direction === null) return null
  const [wavers, side, far] = [wandering(0, random, WAVERS), random() < 0.5 ? 1 : -1, between(random, ...runs)]
  const course = (at: Place): number => {
    const gone = levelDistance(from, at)
    const jinks = isChased && gone < far ? side * hooks * Math.sign(Math.cos((gone / HOOK) * Math.PI)) : 0
    return (gone < LOOKS ? direction : toward(watcher, at)) + wavers(at) + jinks
  }
  const points = onGround(scene, who, findWay(scene, who, from, course, LONGEST, undefined, facing))
  if (points.length < 3) return null
  if (!isChased) return [move(points, ...walker.quick)]
  const [fast, calms, on] = cutWay(points, [far, far + CALMS])
  return [move(fast!, ...walker.flight), ...(calms ? [move(calms, ...walker.quick)] : []), ...(on ? [stay('watch', between(random, ...looksBack)), move(on, ...walker.quick)] : [])]
}
