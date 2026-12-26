import * as THREE from 'three'
import { Audio } from '../audio/audio'
import { saveSettings, SEASONS, updateSettings, weathersOf, type Quality, type Settings } from '../config/settings'
import { vec3 } from '../core/math'
import { STEP } from '../physics/physicsWorld'
import { eyesAt } from '../player/head'
import { Input, type Action } from '../player/input'
import { GameView, type Pose } from '../render/gameView'
import type { Layout } from '../world/layout'
import { halfWidth, streamDistance } from '../world/stream'
import { BackpackPanel } from '../ui/backpackPanel'
import { Hotbar, type Belongings } from '../ui/hotbar'
import { hints, NO_HINTS, type Situation } from '../ui/hints'
import { Hud } from '../ui/hud'
import { Loading } from '../ui/loading'
import { Menu } from '../ui/menu'
import { NOTICES, WELCOME } from '../ui/messages'
import type { GameEvent, Simulation } from './simulation'
import { START } from '../world/places'

/** After a hiccup the game slows down instead of simulating many steps at once. */
const MAX_STEPS = 4
const BOB = { height: 0.022, side: 0.014, roll: 0.0022, stride: 0.78 } as const
/** The body goes down on one knee a little and leans back while the other leg kicks. */
const KICK_LEAN = { down: 0.07, back: 0.03, roll: 0.012 } as const
const FPS_WINDOW = 60
const WELCOME_SECONDS = 12

const WARM_UP_PICTURES = 3

const following = <T>(all: readonly T[], now: T): T => all[(all.indexOf(now) + 1) % all.length]!

/** Connects the simulation with picture, sound, controls and menus. */
export class Game {
  readonly input: Input
  private readonly audio = new Audio()
  private readonly hotbar = new Hotbar()
  private readonly hud = new Hud(this.hotbar.root)
  private readonly bag: BackpackPanel
  private readonly menu: Menu
  private readonly loading = new Loading()
  private view: GameView | null = null
  private renderer: THREE.WebGLRenderer | null = null
  private started = false
  private rebuilding = false
  private last = 0
  private lag = 0
  private readonly frameTimes: number[] = []

  constructor(private readonly canvas: HTMLCanvasElement, ui: HTMLElement, private current: Settings,
    private readonly storage: Storage | null) {
    this.input = new Input(canvas, (action) => this.act(action), (slot) => this.simulation?.gear.selectSlot(slot))
    this.input.yaw = START.yaw
    this.menu = new Menu(current, { onChange: (patch) => this.change(patch), onPlay: () => this.play() })
    this.bag = new BackpackPanel({
      onTake: (slot) => this.sim?.gear.selectSlot(slot),
      onDrop: (slot) => this.sim?.gear.dropFrom(slot),
      onStow: () => { this.sim?.gear.stowHeld() },
      onClose: () => this.toggleBag(false),
    })
    ui.append(this.input.catcher, this.hud.root, this.bag.root, this.hud.notice, this.menu.root, this.loading.root)
    this.hud.update({ ...NO_HINTS, charge: 0, atLimit: false, canDig: false, active: false })
    document.addEventListener('pointerlockchange', () => {
      // The mouse was captured only after a panel had opened.
      if (document.pointerLockElement && !this.playing) document.exitPointerLock()
      if (!document.pointerLockElement && this.playing && this.hadLock) this.pause()
      this.hadLock = document.pointerLockElement === canvas
    })
    canvas.addEventListener('click', () => { if (this.playing) this.lockPointer() })
    // Browsers allow sound only after the first key or click.
    for (const type of ['keydown', 'pointerdown', 'pointerup'] as const) addEventListener(type, () => { if (this.started) this.audio.start(this.current) }, { capture: true })
    addEventListener('resize', () => this.resize())
  }
  private hadLock = false
  private sim: Simulation | null = null
  private layout: Layout | null = null

  get settings(): Settings { return this.current }
  get simulation(): Simulation | null { return this.sim }
  get gameView(): GameView | null { return this.view }
  get playing(): boolean { return this.started && !this.menu.isOpen && !this.bag.isOpen }
  get mood(): string | null { return this.audio.mood }
  get sound(): Audio['levels'] { return this.audio.levels }
  get soundRunning(): boolean { return this.audio.running }
  get framesPerSecond(): number {
    const sum = this.frameTimes.reduce((a, b) => a + b, 0)
    return sum > 0 ? this.frameTimes.length / sum : 0
  }

  progress(text: string): void { this.loading.progress(text) }
  fail(message: string): void { this.loading.fail(message) }

  async begin(sim: Simulation, layout: Layout): Promise<void> {
    this.sim = sim
    this.layout = layout
    sim.configure(this.current)
    sim.settleEnvironment()
    this.rebuilding = true
    try {
      await this.buildView(sim, layout)
      await this.warmUp()
    } finally {
      this.rebuilding = false
    }
    this.last = performance.now()
    requestAnimationFrame(this.frame)
    this.loading.done()
    this.enter()
    this.hud.notify(WELCOME, WELCOME_SECONDS)
  }

  /** The first pictures take long, because the graphics card gets its programs then. Nobody should be walking yet. */
  private async warmUp(): Promise<void> {
    for (let i = 0; i < WARM_UP_PICTURES; i++) {
      this.view?.render(this.pose(1), 1, STEP)
      await new Promise(requestAnimationFrame)
    }
  }

  /** Walk on, without anything that needs a click first. */
  private enter(): void {
    this.started = true
    this.menu.close()
    this.input.sensitivity = this.current.sensitivity
    this.input.listen(true)
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.current)
  }

  play(): void {
    if (!this.view) return
    this.enter()
    this.lockPointer()
  }

  pause(): void {
    this.letGoOfControls()
    this.menu.open()
  }

  private letGoOfControls(): void {
    this.input.listen(false)
    if (document.pointerLockElement) document.exitPointerLock()
  }

  private toggleBag(open: boolean): void {
    if (!this.started || this.menu.isOpen) return
    // Release the keyboard first: the panel takes the focus when it opens.
    if (open) this.letGoOfControls()
    this.bag.toggle(open)
    if (!open) this.play()
  }

  /** Without pointer lock the game still works: arrow keys turn, and dragging looks around. */
  private lockPointer(): void {
    if (document.pointerLockElement === this.canvas) return
    const request = this.canvas.requestPointerLock() as Promise<void> | undefined
    request?.catch(() => undefined)
  }

  change(patch: Partial<Settings>): void {
    const next = updateSettings(this.current, patch)
    const newQuality = next.quality !== this.current.quality
    this.current = next
    saveSettings(this.storage, next)
    this.menu.sync(next)
    this.sim?.configure(next)
    this.input.sensitivity = next.sensitivity
    this.audio.apply(next)
    if (newQuality) void this.rebuildView()
  }

  /** Replaces the view, again if another quality was chosen in the meantime. */
  private async buildView(sim: Simulation, layout: Layout): Promise<void> {
    let built: Quality | null = null
    while (built !== this.current.quality) {
      built = this.current.quality
      // Nothing may draw or resize the old view once it is freed. The renderer itself is kept.
      this.view?.dispose()
      this.view = null
      const next = await GameView.create(this.canvas, sim, layout, built, this.renderer ?? undefined)
      this.renderer = next.renderer
      this.view = next
      this.resize()
    }
  }

  private async rebuildView(): Promise<void> {
    if (!this.sim || !this.layout || this.rebuilding) return
    this.rebuilding = true
    try {
      this.menu.progress('Changing picture quality…')
      await this.buildView(this.sim, this.layout)
      this.menu.progress('')
    } catch (error) {
      console.error(error)
      // There is no picture left to walk in: the message must not stay behind a closed panel.
      this.pause()
      this.menu.fail('Changing the picture quality failed. Please reload the page.')
    } finally {
      this.rebuilding = false
    }
  }

  private act(action: Action): void {
    if (action === 'menu') {
      if (this.bag.isOpen) this.toggleBag(false)
      else if (this.playing) this.pause()
      else if (this.started) this.play()
      return
    }
    if (action === 'backpack') { this.toggleBag(!this.bag.isOpen); return }
    if (action === 'nextSeason') { this.change({ season: following(SEASONS, this.current.season) }); return }
    if (action === 'nextWeather') { this.change({ weather: following(weathersOf(this.current.season), this.current.weather) }); return }
    if (this.sim) this.handle(action, this.sim)
  }

  private handle(action: Exclude<Action, 'menu' | 'backpack' | 'nextSeason' | 'nextWeather'>, { gear, player, footwork }: Simulation): void {
    // Empty hands have nothing to hit with, but there are still the boots.
    if (action === 'kick' || (action === 'primaryStart' && gear.isEmptyHanded)) footwork.kick()
    else if (action === 'use') gear.use()
    else if (action === 'primaryStart') gear.primaryStart()
    else if (action === 'primaryEnd') gear.primaryEnd(player.motion)
    else if (action === 'cancel') gear.cancel()
    else if (action === 'secondary') gear.secondary()
    else if (action === 'stow') gear.stowHeld()
    else gear.putDown()
  }

  private resize(): void { this.view?.resize(innerWidth, innerHeight) }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame)
    const { sim, view } = this
    const elapsed = Math.min(0.25, (now - this.last) / 1000)
    this.last = now
    if (!sim || !view || this.rebuilding) return
    this.frameTimes.push(elapsed)
    if (this.frameTimes.length > FPS_WINDOW) this.frameTimes.shift()
    this.lag = Math.min(this.lag + elapsed, STEP * MAX_STEPS)
    while (this.lag >= STEP) {
      this.lag -= STEP
      this.advance()
    }
    view.render(this.pose(this.lag / STEP), this.lag / STEP, elapsed)
    this.updateHud()
    this.audio.update()
  }

  /** One fixed step of everything. */
  advance(): void {
    const { sim, view } = this
    if (!sim) return
    view?.beforeStep()
    sim.step(this.input.intent(STEP), this.input.pitch)
    const events = sim.takeEvents()
    view?.handle(events)
    for (const event of events) this.hear(event)
  }

  private pose(alpha: number): Pose {
    const { player, footwork } = this.sim!
    const eye = player.eye(alpha)
    const lean = footwork.swing?.stretch ?? 0
    const phase = (player.distanceWalked / BOB.stride) * Math.PI
    const size = Math.min(1, player.speed / 2) * (player.isGrounded ? 1 : 0)
    const sway = Math.sin(phase) * size
    const { yaw, pitch } = this.input
    const level = vec3(
      eye.x + Math.cos(yaw) * sway * BOB.side + Math.sin(yaw) * lean * KICK_LEAN.back,
      eye.y - Math.abs(Math.sin(phase)) * size * BOB.height + BOB.height * 0.5 * size - lean * KICK_LEAN.down,
      eye.z - Math.sin(yaw) * sway * BOB.side + Math.cos(yaw) * lean * KICK_LEAN.back,
    )
    const { x, y, z } = eyesAt(level, yaw, pitch)
    return { eye: new THREE.Vector3(x, y, z), level, yaw, pitch, roll: sway * BOB.roll + lean * KICK_LEAN.roll }
  }

  private get situation(): Situation {
    const { gear, physics, player, footwork } = this.sim!
    const target = gear.aim()
    return {
      held: gear.hands.item?.kind ?? null, dragging: gear.hands.state.mode === 'dragging',
      target: target?.type === 'item' ? physics.items.get(target.id)?.kind ?? null : target ? 'tree' : null,
      climbable: player.climbable(this.input.yaw), canDig: gear.digSpot() !== null, hasSoil: gear.hasSoil, icy: footwork.kickTarget()?.type === 'ice',
    }
  }

  private get belongings(): Belongings {
    const { gear } = this.sim!
    return { pack: gear.backpack, held: gear.hands.item?.kind ?? null, selected: gear.selectedSlot }
  }

  private updateHud(): void {
    const sim = this.sim!
    const { playing, belongings, situation } = this
    this.hud.update({
      ...(playing ? hints(situation) : NO_HINTS), charge: sim.gear.charge, atLimit: sim.player.atLimit, canDig: playing && situation.canDig, active: playing,
    })
    this.hotbar.update(belongings)
    this.bag.update(belongings)
    const { ambience } = this.audio
    if (!ambience) return
    const { feet } = sim.player
    const { season, weather } = this.current
    const birds = weather === 'rain' || weather === 'snow' ? 0 : season === 'spring' ? 1 : season === 'summer' ? 0.7 : season === 'winter' ? 0.05 : 0.16
    ambience.update({
      env: sim.environment, streamDistance: Math.abs(streamDistance(feet.x, feet.z)) - halfWidth(feet.x), streamSpeed: this.speedNear(feet.x), birds,
    })
  }

  private speedNear(x: number): number {
    const { sim } = this.sim!.water
    const speeds = [-1, 0, 1, 2].map((offset) => {
      const v = sim.velocityAt(x + offset, this.streamMiddle(x + offset))
      return Math.hypot(v.x, v.z)
    })
    return Math.max(...speeds)
  }

  private streamMiddle(x: number): number { return -streamDistance(x, 0) }

  private hear(event: GameEvent): void {
    if (event.type === 'notice') this.hud.notify(NOTICES[event.notice])
    const { ambience } = this.audio
    if (!ambience) return
    const eye = this.sim!.player.feet
    const distance = 'position' in event ? Math.hypot(event.position.x - eye.x, event.position.z - eye.z) : 0
    if (event.type === 'impact') ambience.knock(event.surface, event.strength, distance)
    else if (event.type === 'splash') ambience.knock('water', event.strength * 9, distance)
    else if (event.type === 'step') ambience.step(event.surface, event.pace)
    else if (event.type === 'soil') ambience.soil(event.action)
    else if (event.type === 'ice') ambience.ice(event.strength, event.opened, distance)
    else if (event.type === 'grab') ambience.rustle()
    else if (event.type === 'swing') ambience.swing()
    else if (event.type === 'shake') ambience.shake(event.drops, event.snow, this.sim!.environment.understorey)
  }
}
