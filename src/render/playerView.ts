import type * as THREE from 'three'
import { rotate, vec3, type Vec3 } from '../core/math'
import type { Simulation } from '../game/simulation'
import { FILTER, type Item } from '../physics/physicsWorld'
import { Figure } from '../player/figure'
import { gripsOn, gripsOnTree, gripsWhilePulling, NO_GRIPS, type Grips } from '../player/grips'
import { aheadOf } from '../player/head'
import type { Bone, BonePose } from '../player/skeleton'
import type { Pose } from './gameView'
import { PlayerBody } from './playerBody'

/** A foot finds ground this far above and below the feet of the player, metres. */
const STEP = { up: 0.36, down: 0.5 } as const
/** From the eyes down to the hands, and how far ahead they need room, metres. */
const HANDS = { below: 0.28, ahead: 0.75 } as const
/** Something that leaves the hand faster than this was thrown, m/s. */
const THROWN = 2.5
const DOWN = vec3(0, -1, 0)

/** Reads what the player does from the simulation and moves the body accordingly. */
export class PlayerView {
  private readonly figure = new Figure()
  private readonly body = new PlayerBody()
  private held: Item | null = null

  get group(): THREE.Group { return this.body.group }
  placeOf(bone: Bone): THREE.Vector3 { return this.body.placeOf(bone) }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, { eye, level, yaw, pitch }: Pose, drawn: (item: Item) => BonePose, alpha: number, dt: number, shadow: boolean): void {
    const { player, physics } = sim
    const feet = player.feetAt(alpha)
    // A ray that begins inside a trunk or a rock hits at once: there is no place for a foot.
    const footing = (x: number, z: number): number | null => {
      const hit = physics.castRay(vec3(x, feet.y + STEP.up, z), DOWN, STEP.up + STEP.down, FILTER.walk)
      return hit && hit.distance > 0 ? hit.point.y : null
    }
    const free = physics.castRay(vec3(level.x, level.y - HANDS.below, level.z), aheadOf(yaw), HANDS.ahead, FILTER.solid)
    this.body.update(this.figure.update({
      feet, level, yaw, pitch, motion: player.motion, grounded: player.isGrounded, stride: sim.stride,
      footing, grips: this.grips(sim, eye, yaw, drawn), thrown: this.hasThrown(sim), free: free?.distance ?? HANDS.ahead,
    }, dt), shadow)
    this.held = sim.hands.state.mode === 'holding' ? sim.hands.item : null
  }

  private hasThrown({ hands }: Simulation): boolean {
    if (!this.held || hands.item === this.held || !this.held.body.isDynamic()) return false
    const { x, y, z } = this.held.body.linvel()
    return Math.hypot(x, y, z) > THROWN
  }

  private grips({ hands }: Simulation, eye: Vec3, yaw: number, drawn: (item: Item) => BonePose): Grips {
    const { item, state, shaking } = hands
    const held = !item ? NO_GRIPS : state.mode === 'holding' ? gripsOn(item, drawn(item), eye, yaw) : this.pulling(item, state, yaw, drawn(item))
    if (!shaking) return held
    const pushing = gripsOnTree(shaking.point, yaw, shaking.push)
    return { left: held.left ?? pushing.left, right: held.right ?? pushing.right }
  }

  private pulling(item: Item, state: Simulation['hands']['state'], yaw: number, at: BonePose): Grips {
    if (state.mode !== 'dragging' || item.shape.kind === 'rock') return NO_GRIPS
    const turned = (v: Vec3): Vec3 => rotate(at.rotation, v)
    const near = [...item.shape.capsules].sort((a, b) => distanceTo(state.anchor, a, item.scale) - distanceTo(state.anchor, b, item.scale))[0]!
    const [a, b] = [near.a, near.b]
    const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
    const anchor = turned(state.anchor)
    return gripsWhilePulling(vec3(at.position.x + anchor.x, at.position.y + anchor.y, at.position.z + anchor.z),
      turned(vec3((b.x - a.x) / l, (b.y - a.y) / l, (b.z - a.z) / l)), near.radius * item.scale, yaw)
  }

  dispose(): void { this.body.dispose() }
}

const distanceTo = (point: Vec3, { a, b }: { readonly a: Vec3; readonly b: Vec3 }, size: number): number =>
  Math.hypot(point.x - ((a.x + b.x) / 2) * size, point.y - ((a.y + b.y) / 2) * size, point.z - ((a.z + b.z) / 2) * size)
