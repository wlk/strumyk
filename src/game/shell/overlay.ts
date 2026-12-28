import type { PadKind } from '../../player/pad'
import type { GameView } from '../../render/gameView'
import type { Device } from '../../ui/device'
import { hints, NO_HINTS, type Hints, type Situation } from '../../ui/hints'
import { Hotbar, type Belongings } from '../../ui/hotbar'
import { Hud } from '../../ui/hud'
import { noticeFor } from '../../ui/messages'
import { Minimap } from '../../ui/minimap'
import { NameTags } from '../../ui/nameTags'
import { PadChart } from '../../ui/padChart'
import { padHints } from '../../ui/padTexts'
import { explanation } from '../../ui/touchButtons'
import { handleWith, type GameEvent, type Handlers } from '../events'
import type { Simulation } from '../simulation'
import { namesIn } from './viewpoint'

/** What is known at one picture. */
export interface Now {
  readonly situation: Situation
  readonly belongings: Belongings
  readonly yaw: number
  /** Share of the time between the last two steps. */
  readonly alpha: number
  /** The player walks, and no panel is open. */
  readonly playing: boolean
  /** What the player uses at the moment. */
  readonly device: Device
  /** Which controller is there, if any. */
  readonly controller: PadKind | null
}

/** The help on the screen, for every device. The buttons on a touch screen say themselves what they do. */
const HELP: Readonly<Record<Device, (situation: Situation, controller: PadKind | null) => Hints>> = {
  keys: hints,
  pad: (situation, controller) => padHints(hints(situation), controller ?? undefined),
  touch: (situation) => ({ ...NO_HINTS, around: explanation(situation) }),
}

/** What is written and drawn over the picture while the player walks: help, the bar with their things, the map and the names of others. */
export class Overlay {
  private readonly hotbar: Hotbar
  private readonly hud: Hud
  private readonly map = new Minimap()
  private readonly names = new NameTags()
  /** At the beginning, for those with a controller. The help waits below it. */
  readonly padChart = new PadChart()
  /** From the back to the front. */
  readonly roots: readonly HTMLElement[]
  /** Short messages. They also show while a panel is open, so they belong in front of the panels. */
  readonly notice: HTMLElement

  constructor(onSlot: (slot: number) => void) {
    this.hotbar = new Hotbar(onSlot)
    this.hud = new Hud(this.hotbar.root)
    this.hud.root.append(this.map.root)
    this.hud.update({ ...NO_HINTS, charge: 0, atLimit: false, canDig: false, active: false })
    this.roots = [this.names.root, this.hud.root, this.padChart.root]
    this.notice = this.hud.notice
  }

  notify(text: string, seconds?: number): void { this.hud.notify(text, seconds) }
  showMap(on: boolean): void { this.map.switchOn(on) }

  handle(event: GameEvent, device: Device): void { handleWith(this.written, event, device) }

  /** What can be read of which event. */
  private readonly written: Handlers<readonly [device: Device]> = {
    discovery: ({ landmark }) => this.map.announce(landmark.name),
    notice: ({ notice }, device) => this.hud.notify(noticeFor(notice, device)),
  }

  update(sim: Simulation, view: GameView, now: Now): void {
    const { situation, playing } = now
    const help = playing ? HELP[now.device](situation, now.controller) : NO_HINTS
    this.names.update(namesIn(view, sim, now.alpha))
    this.hud.update({ ...help, charge: sim.gear.charge, atLimit: sim.player.atLimit, canDig: playing && situation.canDig, active: playing })
    this.hotbar.update(now.belongings)
    if (playing) this.updateMap(sim, now.yaw)
  }

  private updateMap({ player: { feet: { x, z } }, companions, discovered }: Simulation, yaw: number): void {
    const others = companions.all.length === 0 ? undefined : companions.all.map(({ now: { feet, yaw } }) => ({ x: feet.x, z: feet.z, yaw }))
    this.map.update({ x, z, yaw }, discovered, others)
  }
}
