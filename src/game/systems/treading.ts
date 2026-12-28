import { vec3, type Vec3 } from '../../core/math'
import { BootMarks } from '../../sim/bootMarks'
import { IceSheet } from '../../sim/iceSheet'
import { Footwork, type FootworkEvent } from '../footwork'
import { Boots } from './boots'
import { Building } from './building'
import { Environment } from './environment'
import { Footsteps } from './footsteps'
import { Gaze } from './gaze'
import { Handiwork } from './handiwork'
import { Splashes } from './splashes'
import type { Stage, System } from './stage'

/** A boot that goes through the ice, m/s forward and down. */
const BOOT_PLUNGE = { ahead: 3, down: 1 } as const

/** What the boots do to ground, ice and leaves. */
export class Treading implements System {
  readonly ice: IceSheet
  readonly marks = new BootMarks()
  readonly footwork: Footwork

  constructor(private readonly stage: Stage) {
    const { physics, ground, water: { sim: water }, player, events, deeds } = stage
    this.ice = new IceSheet(water)
    const keepsDry = (place: Vec3): boolean => stage.get(Building).keepsDry(place)
    this.footwork = new Footwork({ physics, ground, water, ice: this.ice, marks: this.marks, keepsDry }, player,
      (event) => this.hear(event), (strike) => events.add(strike), (deed) => deeds.add(deed), (side, under) => stage.get(Boots).tread(side, under))
  }

  step(): void {
    const { stage } = this
    this.footwork.step(stage.get(Gaze).view, stage.get(Environment).now, stage.get(Footsteps).steps.stride, stage.get(Handiwork).gear.hands.lunge)
  }

  private hear(event: FootworkEvent): void {
    if (event.type !== 'splash') return this.stage.events.add(event)
    const { x, z } = this.stage.get(Gaze).view.direction
    const flat = Math.max(1e-6, Math.hypot(x, z))
    const velocity = vec3((x / flat) * BOOT_PLUNGE.ahead, -BOOT_PLUNGE.down, (z / flat) * BOOT_PLUNGE.ahead)
    this.stage.get(Splashes).splash({ itemId: null, position: event.position, velocity, size: event.size, strength: event.strength })
  }
}
