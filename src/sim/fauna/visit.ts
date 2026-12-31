import type { Season } from '../../config/settings'
import { levelDistance } from '../../core/math'
import { inFile, type Guest, type Member, type Walkers } from './company'
import { busy, homesAround, isGoodPlace, nextStop, noseOf, REACH, stopHere, usualRest, type Owner, type Stop } from './errands'
import { crossView, toward, wayTo, WALKERS, type Place, type Runner, type Scene, type Tracks, type Walker } from './walking'

/** A visit of four-legged ones: out of the forest into the view of the player, half a minute or more of looking for something, and on. */

const STAYS = { all: [42, 75], least: 6 } as const
/** Their tracks end so far from the outermost of their places, metres. */
const GATE = 0.8
/** On their way in and out they keep so many times the length of both of their noses away from the middle of the place of somebody who is busy there. */
const AWAY = 0.9

/** What is left of the tracks beyond the places where they are busy. */
const outside = ({ come, go }: Tracks, reach: number): Tracks => {
  const middle = come[0]!
  const cut = (track: readonly Place[]): readonly Place[] => {
    const gate = track.findIndex((at) => levelDistance(at, middle) > reach + GATE)
    return track.slice(gate < 0 ? -1 : gate)
  }
  return { come: cut(come), go: cut(go) }
}

/** The first one has the middle, and the others are between it and the track on which they come: so nobody walks through the place of another. */
const ownersOf = (scene: Scene, kind: Runner, season: Season, { looks }: Walkers, middle: Place, gate: Place): readonly Owner[] => {
  const walker = WALKERS[kind]
  const noses = looks.map(([look, scale]) => noseOf(look) * scale)
  const homes = homesAround(scene, middle, noses, (at) => isGoodPlace(scene, walker, at), toward(middle, gate))
  const places = homes.flatMap((home, n) => (home ? [{ ...home, nose: noses[n]!, n }] : []))
  const [first, ...others] = places.map((home): Owner => ({
    kind, season, walker, home, look: looks[home.n]![0], scale: looks[home.n]![1], others: places.filter((other) => other !== home),
  }))
  return [first!, ...others.toSorted((a, b) => levelDistance(gate, b.home) - levelDistance(gate, a.home))]
}

/** `heading`: of the track on which they come. `ahead`, `behind`: those who came before it, and those who leave after it. */
const guestOf = (scene: Scene, owner: Owner, heading: number, ahead: readonly Owner[], behind: readonly Owner[]): Guest => {
  const { look, scale, walker, kind, home } = owner
  const around = (others: readonly Owner[]): Walker => ({ ...walker, avoids: others.map((other) => ({ ...other.home, r: (noseOf(look) * scale + noseOf(other.look) * other.scale) * AWAY })) })
  const [coming, going] = [around(ahead), around(behind)]
  let first: Stop | null = null
  return {
    look, scale, walker, waits: usualRest(kind),
    wayIn: (gate) => {
      first = nextStop(scene, { ...owner, walker: coming }, { at: gate, heading })
      if (first) return first.way
      const way = isGoodPlace(scene, walker, home) ? wayTo(scene, coming, gate, home, heading) : null
      first = way && { ...stopHere(scene, owner, { at: home, heading: toward(way.at(-2)!, home) }), way }
      return way
    },
    busy: (seconds) => busy(scene, owner, first!, seconds),
    wayOut: ({ at, heading: facing }, gate) => (wayTo(scene, going, at, gate, facing) ?? wayTo(scene, walker, at, gate, facing))?.slice(0, -1) ?? null,
  }
}

/** Null where there is no way across the view for them. */
export const visit = (scene: Scene, kind: Runner, season: Season, walkers: Walkers): readonly Member[] | null => {
  const isAlone = walkers.looks.length === 1
  const tracks = crossView(scene, WALKERS[kind], isAlone)
  if (!tracks) return null
  const { come, go } = outside(tracks, isAlone ? REACH.alone : REACH.shared)
  const [middle, gate] = [tracks.come[0]!, come[0]!]
  const heading = toward(come[1] ?? gate, gate)
  const owners = ownersOf(scene, kind, season, walkers, middle, gate)
  const guests = owners.map((owner, n) => guestOf(scene, owner, heading, owners.slice(0, n), owners.slice(n + 1)))
  const members = inFile(scene, kind, walkers, { come, go }, guests, STAYS)
  return members.length > 0 ? members : null
}
