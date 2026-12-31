import type { AnimalKind } from '../../config/fauna'
import type { Season } from '../../config/settings'
import { levelDistance } from '../../core/math'
import { FEEDER } from '../../world/feeder/place'
import { atTray } from './atTray'
import type { Member } from './company'
import { birdsAtTray, squirrelAtTray } from './crumbs'
import { boars, deer, hares, squirrelLook, type Plan } from './plans'
import type { Scene } from './walking'
import type { Watcher } from './watcher'

/**
 * The feeder draws animals a little: while somebody is near it, those that eat hay and maize come half as often again as elsewhere, and about
 * every second of these visits goes to the tray. Anywhere else nothing of this counts: the factor is exactly 1 and no random number is used,
 * so the same animals come at the same moments as if there were no feeder, until one of them has to go around its wood.
 */
const FEEDS = {
  /** So near the feeder, metres. The hide is well within, the beginning of the walk is not. */
  near: 30,
  /** So many times as many visits. */
  often: 1.5,
  /** The part of them that goes to the tray. */
  share: 0.5,
  /** So many times somebody looks for a way before they think again: from the hide no tree is to be seen that a squirrel could come down on its usual way. */
  tries: 12,
} as const

const MEALS: Readonly<Partial<Record<AnimalKind, Plan>>> = {
  roeDeer: (scene, season) => atTray(scene, 'roeDeer', deer(scene, season)),
  wildBoar: (scene, season) => atTray(scene, 'wildBoar', boars(scene, season)),
  hare: (scene, season) => atTray(scene, 'hare', hares(scene, season)),
  squirrel: (scene, season) => {
    const visit = squirrelAtTray(scene, season)
    return visit && [{ look: squirrelLook(scene, season), scale: 1, wait: 0, ...visit }]
  },
  tits: birdsAtTray('tits'),
  blackbird: birdsAtTray('blackbird'),
  jay: birdsAtTray('jay'),
  bullfinches: birdsAtTray('bullfinches'),
}

const isNear = (watcher: Watcher): boolean => watcher.isCamera !== true && levelDistance(watcher, FEEDER) < FEEDS.near

/** So many times as often as elsewhere they come to somebody who is there. */
export const appetite = (kind: AnimalKind, watcher: Watcher): number => (MEALS[kind] && isNear(watcher) ? FEEDS.often : 1)

interface Mind { readonly isHungry: boolean; readonly tries: number }

/** Decides who goes to the tray. */
export class Guests {
  /**
   * Made up once for a visit and not for every try: who finds no way through the view looks for one again and again, and would end up at the
   * tray nearly every time.
   */
  private minds: ReadonlyMap<AnimalKind, Mind> = new Map()

  /** A visit to the tray, or null for those who pass by as they do everywhere. */
  plan(kind: AnimalKind, scene: Scene, season: Season): readonly Member[] | null {
    const meal = MEALS[kind]
    if (!meal || !isNear(scene.watcher)) return null
    const before = this.minds.get(kind)
    const { isHungry, tries } = before && before.tries < FEEDS.tries ? before : { isHungry: scene.random() < FEEDS.share, tries: 0 }
    this.minds = new Map([...this.minds, [kind, { isHungry, tries: tries + 1 }]])
    return isHungry ? meal(scene, season) : null
  }

  /** They are on their way: the next ones make up their own mind. */
  came(kind: AnimalKind): void { this.minds = new Map([...this.minds].filter(([other]) => other !== kind)) }
}
