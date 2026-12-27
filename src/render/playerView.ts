import type * as THREE from 'three'
import { rotate, vec3, type Vec3 } from '../core/math'
import type { Simulation } from '../game/simulation'
import { FILTER, type Item } from '../physics/physicsWorld'
import type { HandState } from '../player/hands'
import { Figure } from '../player/figure'
import { footingAround } from '../player/footing'
import { gripsOn, gripsOnTree, gripsWhilePulling, NO_GRIPS, type Grips } from '../player/grips'
import { aheadOf } from '../player/head'
import type { Bone, BonePose } from '../player/skeleton'
import { solesOf, type Sole } from '../player/soles'
import type { Pose } from './gameView'
import { PlayerBody } from './playerBody'

/** From the eyes down to the hands, and how far ahead they need room, metres. */
const HANDS = { below: 0.28, ahead: 0.75 } as const
/** Something that leaves the hand faster than this was thrown, m/s. */
const THROWN = 2.5

/** Reads what the player does from the simulation and moves the body accordingly. */
export class PlayerView {
  private readonly figure = new Figure()
  private readonly body = new PlayerBody()
  private held: Item | null = null
  /** Both boots as they are drawn. */
  soles: readonly Sole[] = []

  get group(): THREE.Group { return this.body.group }
  placeOf(bone: Bone): THREE.Vector3 { return this.body.placeOf(bone) }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, { eye, level, yaw, pitch }: Pose, drawn: (item: Item) => BonePose, alpha: number, dt: number, shadow: boolean): void {
    const { player, physics } = sim
    const feet = player.feetAt(alpha)
    const free = physics.castRay(vec3(level.x, level.y - HANDS.below, level.z), aheadOf(yaw), HANDS.ahead, FILTER.solid)
    const { hands } = sim
    this.body.wear(sim.companions.ownLook)
    const figure = this.figure.update({
      feet, level, yaw, pitch, motion: player.motion, grounded: player.isGrounded, stride: sim.stride,
      footing: footingAround(physics, feet), kick: sim.footwork.swing, grips: gripsOf(hands.item, hands.state, hands.shaking, eye, yaw, drawn), thrown: this.hasThrown(sim),
      free: free?.distance ?? HANDS.ahead,
    }, dt)
    this.body.update(figure, shadow)
    this.soles = solesOf(figure)
    this.held = sim.hands.state.mode === 'holding' ? sim.hands.item : null
  }

  private hasThrown({ hands }: Simulation): boolean {
    if (!this.held || hands.item === this.held || !this.held.body.isDynamic()) return false
    const { x, y, z } = this.held.body.linvel()
    return Math.hypot(x, y, z) > THROWN
  }

  dispose(): void { this.body.dispose() }
}

/** Where the hands of a walker are: on what they carry or pull, or on the trunk they shake. */
export const gripsOf = (item: Item | null, state: HandState, shaking: { readonly point: Vec3; readonly push: number } | null, eye: Vec3, yaw: number, drawn: (item: Item) => BonePose): Grips => {
  const held = !item ? NO_GRIPS : state.mode === 'holding' ? gripsOn(item, drawn(item), eye, yaw) : pulling(item, state, yaw, drawn(item))
  if (!shaking) return held
  const pushing = gripsOnTree(shaking.point, yaw, shaking.push)
  return { left: held.left ?? pushing.left, right: held.right ?? pushing.right }
}

const pulling = (item: Item, state: HandState, yaw: number, at: BonePose): Grips => {
  if (state.mode !== 'dragging' || item.shape.kind === 'rock') return NO_GRIPS
  const turned = (v: Vec3): Vec3 => rotate(at.rotation, v)
  const near = [...item.shape.capsules].sort((a, b) => distanceTo(state.anchor, a, item.scale) - distanceTo(state.anchor, b, item.scale))[0]!
  const [a, b] = [near.a, near.b]
  const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
  const anchor = turned(state.anchor)
  return gripsWhilePulling(vec3(at.position.x + anchor.x, at.position.y + anchor.y, at.position.z + anchor.z),
    turned(vec3((b.x - a.x) / l, (b.y - a.y) / l, (b.z - a.z) / l)), near.radius * item.scale, yaw)
}

const distanceTo = (point: Vec3, { a, b }: { readonly a: Vec3; readonly b: Vec3 }, size: number): number =>
  Math.hypot(point.x - ((a.x + b.x) / 2) * size, point.y - ((a.y + b.y) / 2) * size, point.z - ((a.z + b.z) / 2) * size)
