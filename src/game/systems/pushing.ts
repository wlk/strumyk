import { add, clamp01, dot, length, scale, sub, vec3, type Vec3 } from '../../core/math'
import { STEP, type Item, type Owner } from '../../physics/physicsWorld'
import type { AimTarget, Hands } from '../../player/hands'
import { aheadOf, rightOf } from '../../player/head'
import type { KickTarget } from '../../player/kick'
import { SPEED, type MoveIntent } from '../../player/player'
import { TWO_HANDED } from '../../player/grips'
import { canMove } from '../../player/pushForce'
import type { Effort, Pushable } from '../../player/shoving'
import { BootPush } from '../bootPush'
import type { Footwork } from '../footwork'
import type { Notice } from '../gear'
import { every } from './clock'
import { Handiwork } from './handiwork'
import type { Moment, Stage, System } from './stage'
import { Treading } from './treading'

/** Who lets go of the key sooner than this kicks, and who still holds it then pushes, seconds. */
const HOLD_SECONDS = 0.2
/** Whoever steps back lets go of the rock, and so does whoever jumps. */
const BACKWARDS = -0.3
/** After pushing for so long at something that does not move the player is told that it never will, seconds. */
const GIVES_UP = 1.6
/** How often somebody looks whether there is a boulder in front of the hands, seconds. */
const LOOK_SECONDS = 0.25
const STANDS = vec3(0, 0, 0)
/** Whoever has one of these at the boot means that, and not a rock behind it. */
const OTHERS: readonly Owner['type'][] = ['item', 'planks', 'tree', 'wood']
/** A rock grinds over the ground: once for so many metres, at its front, share of its size. */
const SCRAPES = { every: 0.13, front: 0.8 } as const

/** `strength` 0..1: how hard it is to push. */
export interface ScrapeEvent { readonly type: 'scrape'; readonly position: Vec3; readonly strength: number }

/** Why a rock does not move although somebody pushes as hard as they can. */
const whyStuck = ({ item }: Effort): Notice => (item && canMove(item.mass) ? 'jammed' : 'wontMove')

/** The keys that can do this. Only the one that began it ends it: the other one, or the mouse, is let go for reasons of its own. */
export type PushKey = 'kick' | 'primary'
/**
 * What the held key is for: a kick that waits, then a push, and in the end nothing until it is pressed again. `kicks`: the leg is
 * drawn back for this one. It is not when the kick before has not ended yet.
 */
type Held = { readonly by: PushKey } & (
  | { readonly type: 'waits'; readonly time: number; readonly kicks: boolean }
  | { readonly type: 'pushes'; readonly told: boolean }
  | { readonly type: 'over' })

/**
 * One key for two things: a tap kicks, and whoever holds it in front of a rock pushes it ahead. With both hands, if they are free and
 * the rock is worth bending down for, and otherwise with a boot.
 */
export class Pushing implements System {
  private held: Held | null = null
  private boot: BootPush | null = null
  /** Where the rock was when it was last heard. */
  private scraped: Vec3 | null = null
  private atBoulder = false
  private readonly looks = every(LOOK_SECONDS)

  constructor(private readonly stage: Stage) {}

  /** The key goes down. Whoever pushes already, or is about to, goes on with that. */
  press(by: PushKey): void {
    if (this.held && this.held.type !== 'over') return
    const waits = this.rockAhead() !== null
    const kicks = this.footwork.kick(waits)
    this.held = waits ? { by, type: 'waits', time: 0, kicks } : null
  }

  /** The key is let go: a kick that was waiting lands, and the hands let go of the rock. */
  release(by: PushKey): void {
    if (this.held?.by !== by) return
    if (this.held.type === 'waits' && this.held.kicks) this.footwork.kickOn()
    this.end()
  }

  /** Keys were lost: no kick either. */
  cancel(): void {
    this.end()
  }

  /** What the player wants, as long as they do not push. Then the feet go along with the rock, and the eyes say where to. */
  steered(intent: MoveIntent): MoveIntent {
    const pace = this.hands.shovePace ?? this.boot?.paceFor(intent.yaw)
    if (!pace) return intent
    const wanted = scale(pace, 1 / SPEED.walk)
    return { ...intent, run: false, slow: false, crouch: false, jump: false, forward: dot(wanted, aheadOf(intent.yaw)), right: dot(wanted, rightOf(intent.yaw)) }
  }
  get effort(): Effort | null { return this.hands.shoving ?? this.boot }
  get isPushing(): boolean { return this.effort !== null }

  /** Whether there is a boulder or a wall to lean against. */
  get isAtBoulder(): boolean { return this.atBoulder }

  step({ intent }: Moment): void {
    const { held } = this
    if (held?.type === 'waits') this.wait(held, intent)
    if (this.held?.type === 'pushes') this.push(this.held, intent)
    if (this.looks()) this.atBoulder = this.rockAhead() === 'boulder'
  }

  private get hands(): Hands { return this.stage.get(Handiwork).gear.hands }
  private get footwork(): Footwork { return this.stage.get(Treading).footwork }

  private end(): void {
    this.letGo()
    this.held = null
  }
  private letGo(): void {
    this.footwork.keepLeg()
    this.hands.stopShove()
    this.hands.brace(STANDS)
    this.boot?.end()
    this.boot = null
  }

  private wait(held: Extract<Held, { readonly type: 'waits' }>, { jump }: MoveIntent): void {
    const { footwork, hands } = this
    const { by, kicks } = held
    const time = held.time + STEP
    // Nobody leans against a rock in the air.
    if (jump) return this.kickAfterAll(held)
    // The kick before has to end first: that leg is still in the air.
    if (time < HOLD_SECONDS || (!kicks && footwork.swingAt())) { this.held = { ...held, time }; return }
    const rock = this.rockAhead()
    // It rolled away, or the player looks elsewhere by now. Or no boot gets at it, because it lies up on others.
    if (!rock || (!this.usesHands(rock) && !footwork.soleOn(rock))) return this.kickAfterAll(held)
    this.scraped = null
    // The boot that is drawn back already goes to the rock, if that is close enough.
    if (!this.usesHands(rock)) this.boot = new BootPush(footwork, this.stage.player, rock)
    else {
      footwork.keepLeg()
      hands.startShove(rock, this.stage.player.feet.y)
    }
    this.held = { by, type: 'pushes', told: false }
  }
  private kickAfterAll({ by, kicks }: Extract<Held, { readonly type: 'waits' }>): void {
    if (kicks) this.footwork.kickOn()
    this.held = { by, type: 'over' }
  }

  private push(held: Extract<Held, { readonly type: 'pushes' }>, { forward, jump, crouch, yaw }: MoveIntent): void {
    const { effort } = this
    if (!effort || jump || crouch || forward < BACKWARDS || !this.footwork.canKick || (effort.item && this.isGone(effort.item)) || this.boot?.step(yaw) === false) {
      this.letGo()
      this.held = { by: held.by, type: 'over' }
      return
    }
    if (this.boot) this.hands.brace(this.boot.bendFor(yaw))
    if (effort.item && effort.leaning > 0) this.scrape(effort.item, effort.strain)
    if (held.told || effort.stuck < GIVES_UP) return
    this.stage.events.add({ type: 'notice', notice: whyStuck(effort) })
    this.held = { ...held, told: true }
  }

  /** Nobody can push it any more: it is in a hand, in a backpack, or with somebody else. */
  private isGone(item: Item): boolean { return !item.body.isEnabled() || !item.body.isDynamic() || this.hands.item === item || this.isOthers(item) }
  /** Somebody else in the room moves it or has it in the hand. Two who push the same rock would tear it to and fro. */
  private isOthers({ id }: Item): boolean { return this.stage.physics.isTaken(id) || this.stage.physics.led.has(id) }
  private meetsBoulder(): boolean { return this.hands.state.mode === 'empty' && this.hands.meetsBoulder(this.stage.player.feet.y) }
  /** Nobody bends down for a small rock, and hands that hold something do not let go of it. */
  private usesHands(rock: Pushable): boolean {
    return rock === 'boulder' ? this.meetsBoulder() : this.hands.state.mode === 'empty' && rock.mass > TWO_HANDED
  }

  private scrape({ body, shape, scale: size }: Item, strain: number): void {
    const at = body.translation()
    const from = this.scraped ?? at
    this.scraped = from
    const way = sub(vec3(at.x, 0, at.z), vec3(from.x, 0, from.z))
    const far = length(way)
    if (far < SCRAPES.every || shape.kind !== 'rock') return
    this.scraped = at
    const { x, z } = add(at, scale(way, (shape.radii.x * size * SCRAPES.front) / far))
    this.stage.events.add({ type: 'scrape', position: vec3(x, this.stage.ground.heightAt(x, z), z), strength: clamp01(strain) })
  }

  /** What somebody leans against who holds the key: a loose rock, or one that belongs to the ground. */
  private rockAhead(): Pushable | null {
    const kicked = this.footwork.kickTarget()
    const loose = this.looseAhead(kicked)
    if (loose || !this.footwork.canKick || this.hands.state.mode === 'dragging' || (kicked && (kicked.type === 'ice' || OTHERS.includes(kicked.owner.type)))) return loose
    return this.meetsBoulder() || this.footwork.meetsBoulder ? 'boulder' : null
  }

  /** The loose rock at the boot, or else the one that the player looks at, if hands can push it. `kicked`: what the boot would hit. */
  looseAhead(kicked: KickTarget | null, seen: AimTarget | null = this.stage.get(Handiwork).gear.aim()): Item | null {
    if (!this.footwork.canKick || this.hands.state.mode === 'dragging' || kicked?.type === 'ice') return null
    if (kicked && OTHERS.includes(kicked.owner.type)) return kicked.owner.type === 'item' ? this.loose(kicked.owner.id) : null
    return seen?.type === 'item' ? this.loose(seen.id) : null
  }

  private loose(id: number): Item | null {
    const item = this.stage.physics.items.get(id)
    return item?.kind === 'rock' && !this.isGone(item) ? item : null
  }
}
