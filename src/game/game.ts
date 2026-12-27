import * as THREE from 'three'
import { Audio } from '../audio/audio'
import type { Listener } from '../audio/birds'
import { choirIn } from '../config/fauna'
import { ROOMS_ADDRESS } from '../config/rooms'
import { saveSettings, SEASONS, updateSettings, weathersOf, type Quality, type Settings } from '../config/settings'
import { BUILD } from '../config/version'
import { add } from '../core/math'
import { addressWith, invitationIn, type Invitation } from '../net/invitation'
import { openWire } from '../net/room'
import { STEP } from '../physics/physicsWorld'
import { nextSlot } from '../player/backpack'
import { kickedBody } from '../player/kickPose'
import { PadControls, type PanelPress } from '../player/padControls'
import { sightThrough } from '../sim/fauna/watcher'
import { Input, type Action } from '../player/input'
import { GameView, type Pose } from '../render/gameView'
import { presetOf } from '../render/quality'
import type { Layout } from '../world/layout'
import { halfWidth, streamDistance } from '../world/stream'
import { BackpackPanel } from '../ui/backpackPanel'
import { Controllers } from '../ui/controllers'
import { isHandheld, type Device } from '../ui/device'
import { Hotbar, type Belongings } from '../ui/hotbar'
import { hints, NO_HINTS, type Situation } from '../ui/hints'
import { Hud } from '../ui/hud'
import type { Loading } from '../ui/loading'
import { Menu } from '../ui/menu'
import { FlightCaption } from '../ui/flightCaption'
import { Minimap } from '../ui/minimap'
import { NameTags, type ShownName } from '../ui/nameTags'
import { FLIGHT_ALONE, FLIGHT_FAILED, noticeFor, padWelcome, ROOM_EVENTS, UNKNOWN_CONTROLLER, WALK_TROUBLES, welcomeFor } from '../ui/messages'
import { padHints } from '../ui/padTexts'
import { useWithPad } from '../ui/panelFocus'
import { ScreenLight } from '../ui/screenLight'
import { firstStep, startChoices, type StartId } from '../ui/startChoices'
import { StartScreen } from '../ui/startScreen'
import { explanation, touchButtons } from '../ui/touchButtons'
import { TouchControls } from '../ui/touchControls'
import { Veil } from '../ui/veil'
import { noteChosenWalk, takeChosenWalk } from './chosenWalk'
import { FlightShow, type FlightState } from './flyover/show'
import { nameTags } from './nameTags'
import { gazeOf } from './ownPosture'
import { Rooms, type Door, type RoomState } from './rooms'
import type { Climate } from './shared/messages'
import type { GameEvent, Simulation } from './simulation'
import type { SavedWalk } from './savedWalk'
import { WalkKeeper, type WalkTrouble } from './walkKeeper'
import type { WalkShelf, WalkStart } from './walkShelf'
import { START } from '../world/places'

/** After a hiccup the game slows down instead of simulating many steps at once. */
const MAX_STEPS = 4
/** On phones the simulation is the slow part: catching up only delays the next picture. Slow ones get twice the pictures this way. */
const HANDHELD_STEPS = 2
/** The head tilts this much toward the leg that carries the body, radians. */
const ROLL = 0.0022
/** And in a kick. */
const KICK_ROLL = 0.012
const FPS_WINDOW = 60
const WELCOME_SECONDS = 12
/** Milliseconds. Screens of phones with 120 pictures a second get every other one: more only heats the phone up. */
const SHORTEST_FRAME = 10
/** Milliseconds to wait for a lost graphics card before saying so. */
const PATIENCE = 5000

const WARM_UP_PICTURES = 3
/**
 * Keys that do not end the flight: those that are held together with others, and those of the browser and the device.
 * Whoever watches three minutes of forest may want the full screen first, a picture of it, or the sound less loud.
 */
const NOT_FOR_THE_FLIGHT = /^(Shift|Control|Alt|AltGraph|Meta|Fn|OS|CapsLock|NumLock|ScrollLock|PrintScreen|Unidentified|F\d+|Audio\w+|Media\w+|Brightness\w+)$/
/** The part of the settings that belongs to the room and not to the player. */
const CLIMATE = ['season', 'weather', 'intensity', 'wind', 'flow'] as const
const climateOf = ({ season, weather, intensity, wind, flow }: Settings): Climate => ({ season, weather, intensity, wind, flow })
const NOBODY: readonly { readonly x: number; readonly z: number; readonly yaw: number }[] = []
const NO_NAMES: readonly ShownName[] = []

const following = <T>(all: readonly T[], now: T): T => all[(all.indexOf(now) + 1) % all.length]!

export interface Beginning {
  readonly sim: Simulation
  readonly layout: Layout
  readonly shelf: WalkShelf
  /** The saved walk that goes on, or null for a new one. */
  readonly walk: SavedWalk | null
  readonly start: WalkStart
  /** The room that the address of the page names, where the player has knocked already. */
  readonly door: Door | null
}

/** Connects the simulation with picture, sound, controls and menus. */
export class Game {
  readonly input: Input
  private readonly audio = new Audio()
  private readonly hotbar = new Hotbar((slot) => this.selectSlot(slot))
  private readonly hud = new Hud(this.hotbar.root)
  private readonly map = new Minimap()
  private readonly names = new NameTags()
  private readonly bag: BackpackPanel
  private readonly menu: Menu
  private readonly startScreen = new StartScreen(startChoices({ rooms: ROOMS_ADDRESS !== '' }), (id) => this.choose(id, true))
  private readonly caption = new FlightCaption()
  private readonly veil = new Veil()
  /** The flight over the forest that can be watched before the walk. */
  private readonly flyover = new FlightShow({
    curtain: this.veil, caption: this.caption, settle: (seconds) => this.settle(seconds),
    onOver: () => {
      if (this.started) return
      // Whoever stood there when the walk was to begin has lost sight of the camera and is gone. It is still dark: they may be back.
      this.sim?.welcome(this.current.season, this.input.yaw)
      this.startScreen.open()
    },
    onFailed: (error) => {
      console.error(error)
      this.hud.notify(FLIGHT_FAILED)
      this.startScreen.open()
    },
  })
  private readonly touch: TouchControls
  private readonly handheld = isHandheld()
  /** What the player uses at the moment. A tablet can have a keyboard and a controller as well: the last thing used counts. */
  private device: Device = 'keys'
  private readonly controllers: Controllers
  private readonly pad: PadControls
  private readonly screenLight = new ScreenLight()
  /** The buttons of a controller were explained already. */
  private padExplained = false
  /** The graphics card was taken away, which phones do to pages in the background. */
  private blind = false
  private view: GameView | null = null
  private renderer: THREE.WebGLRenderer | null = null
  private started = false
  private rebuilding = false
  private last = 0
  private lag = 0
  private readonly frameTimes: number[] = []

  constructor(private readonly canvas: HTMLCanvasElement, private readonly ui: HTMLElement, private current: Settings,
    private readonly storage: Storage | null, private readonly loading: Loading) {
    this.input = new Input(canvas, (action) => this.act(action), (slot) => this.selectSlot(slot), () => this.useDevice('keys'))
    this.input.yaw = START.yaw
    this.menu = new Menu(current, {
      onChange: (patch) => this.change(patch), onPlay: () => this.play(),
      room: {
        onStart: () => void this.rooms?.start(), onJoin: (invitation) => this.visit(invitation),
        onLeave: () => this.rooms?.leave(), onLock: (on) => this.rooms?.lock(on), onName: (name) => this.change({ name }),
      },
      walks: {
        onChange: (id) => this.withWalks((keeper) => keeper.change(id)), onNew: () => this.withWalks((keeper) => keeper.beginNew()), onCopy: () => this.withWalks((keeper) => keeper.copy()),
        onRemove: (id) => this.withWalks((keeper) => keeper.remove(id)), onClear: () => this.withWalks((keeper) => keeper.clear()),
      },
      onSteam: () => this.controllers.connectSteam(),
    })
    this.bag = new BackpackPanel({
      onTake: (slot) => this.sim?.gear.selectSlot(slot),
      onDrop: (slot) => this.sim?.gear.dropFrom(slot),
      onStow: () => { this.sim?.gear.stowHeld() },
      onClose: () => this.toggleBag(false),
    })
    this.touch = new TouchControls(canvas, {
      onSteer: (steering) => this.input.steer(steering), onLook: (dx, dy) => this.input.drag(dx, dy),
      onJump: () => this.input.jump(), onCrouch: (on) => this.input.crouch(on), onAction: (action) => this.act(action),
    })
    this.pad = new PadControls({
      onUse: () => this.usePad(), onSteer: (steering) => this.input.steer(steering), onLook: (yaw, pitch) => this.input.turn(yaw, pitch),
      onJump: () => this.input.jump(), onCrouch: (on) => this.input.crouch(on), onAction: (action) => this.act(action),
      onSlot: (step) => this.stepSlot(step), onPanel: (press) => this.browse(press), onScroll: (pixels) => this.openPanel?.scrollBy(0, pixels),
    })
    this.controllers = new Controllers({ onSteam: (state) => this.menu.syncSteam(state), onUnknown: () => this.hud.notify(UNKNOWN_CONTROLLER, WELCOME_SECONDS) })
    if (this.controllers.knowsSteam) this.menu.syncSteam('none')
    this.map.switchOn(current.mapOn)
    this.hud.root.append(this.map.root)
    // Before the loading screen, which stays where it is: moving it on the page would interrupt its animations.
    ui.prepend(this.input.catcher, this.names.root, this.hud.root, this.touch.root, this.bag.root, this.hud.notice, this.startScreen.root, this.caption.root, this.veil.root, this.menu.root)
    this.hud.update({ ...NO_HINTS, charge: 0, atLimit: false, canDig: false, active: false })
    document.addEventListener('pointerlockchange', () => {
      // The mouse was captured only after a panel had opened.
      if (document.pointerLockElement && !this.playing) document.exitPointerLock()
      if (!document.pointerLockElement && this.playing && this.hadLock) this.pause()
      this.hadLock = document.pointerLockElement === canvas
    })
    canvas.addEventListener('click', () => { if (this.playing) this.lockPointer() })
    // Browsers allow sound only after the first key or click. Touching counts when the finger leaves the screen.
    for (const type of ['keydown', 'pointerdown', 'pointerup', 'touchend'] as const) addEventListener(type, () => { if (this.started) this.audio.start(this.current) }, { capture: true })
    // Whatever the player does ends the flight. Keys that are held down do not: one of them may have begun it.
    addEventListener('keydown', (event) => {
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !NOT_FOR_THE_FLIGHT.test(event.key)) this.endFlight(event, !event.repeat)
    }, { capture: true })
    addEventListener('pointerdown', (event) => {
      // A finger must not also become a click on what lies below when the flight is over.
      if (this.endFlight(event, true)) event.preventDefault()
    }, { capture: true })
    addEventListener('resize', () => this.resize())
    // Phones change the space for the page without telling the window, for example when their bars come and go.
    new ResizeObserver(() => this.resize()).observe(canvas)
    addEventListener('pointerdown', ({ pointerType }) => { if (pointerType !== 'pen') this.useDevice(pointerType === 'touch' ? 'touch' : 'keys') }, { capture: true })
    document.addEventListener('visibilitychange', () => {
      this.muteInBackground()
      if (this.blind && !document.hidden) this.waitForSight()
    })
    canvas.addEventListener('webglcontextlost', () => {
      this.blind = true
      this.waitForSight()
    })
    // The renderer listens as well and has to go first.
    canvas.addEventListener('webglcontextrestored', () => setTimeout(() => this.regainSight()))
    this.useDevice(this.handheld ? 'touch' : 'keys')
  }
  private hadLock = false
  private sim: Simulation | null = null
  private layout: Layout | null = null
  /** Null where no relay is known: then everybody walks alone. */
  private rooms: Rooms | null = null
  /** Season and weather of the player's own choice, while a room has others. They are what is saved. */
  private ownClimate: Climate | null = null
  private shelf: WalkShelf | null = null
  private keeper: WalkKeeper | null = null
  /** How the walk began, until the player has read it: with the first step into the forest. */
  private unwelcomed: WalkStart | null = null

  get settings(): Settings { return this.current }
  get simulation(): Simulation | null { return this.sim }
  get room(): RoomState | null { return this.rooms?.state ?? null }
  /** For tests: the same as the buttons in the settings. */
  get roomActions(): Pick<Rooms, 'start' | 'join' | 'leave' | 'lock'> | null { return this.rooms }
  get gameView(): GameView | null { return this.view }
  get playing(): boolean { return this.started && !this.menu.isOpen && !this.bag.isOpen }
  get mood(): string | null { return this.audio.mood }
  get sound(): Audio['levels'] { return this.audio.levels }
  get soundRunning(): boolean { return this.audio.running }
  /** How far the flight over the forest has got and what it shows, or null while nobody flies. */
  get flightState(): FlightState | null { return this.flyover.state }
  get framesPerSecond(): number {
    const sum = this.frameTimes.reduce((a, b) => a + b, 0)
    return sum > 0 ? this.frameTimes.length / sum : 0
  }

  private selectSlot(slot: number): void { if (this.playing) this.sim?.gear.selectSlot(slot) }

  /** The next thing from the backpack comes into the hand, or the one before. */
  private stepSlot(step: 1 | -1): void {
    if (!this.sim) return
    const { backpack, selectedSlot } = this.sim.gear
    const slot = nextSlot(backpack, selectedSlot, step)
    if (slot !== null) this.selectSlot(slot)
  }

  private useDevice(device: Device): void {
    if (device === this.device && this.ui.dataset.device) return
    this.device = device
    this.ui.dataset.device = device
    // Whatever a finger, a key or a button was holding is let go.
    this.act('cancel')
    // With a controller the keys stay within reach, except on a phone, which would bring up its own keyboard.
    this.input.useKeyboard(device === 'keys' || (device === 'pad' && !this.handheld))
  }

  /** Called for every picture while a controller is in use. */
  private usePad(): void {
    this.useDevice('pad')
    this.screenLight.keep()
    void this.flyover.land()
    // Not every browser counts the buttons of a controller as somebody who may switch the sound on.
    const mayPlay = navigator.userActivation?.hasBeenActive ?? true
    if (this.started && mayPlay && !this.audio.running) this.audio.start(this.current)
    if (this.padExplained || !this.playing) return
    this.padExplained = true
    this.hud.notify(padWelcome(!mayPlay && (this.current.musicOn || this.current.effectsOn)), WELCOME_SECONDS)
  }

  private get openPanel(): HTMLElement | null {
    return this.menu.isOpen ? this.menu.root : this.bag.isOpen ? this.bag.root : this.startScreen.isOpen ? this.startScreen.root : null
  }

  private browse(press: PanelPress): void {
    // The action for the settings closes whatever is open.
    if (press === 'back') this.act('menu')
    else if (this.openPanel) useWithPad(this.openPanel, press)
  }

  /** On a phone nobody expects a page to go on playing after switching to something else. */
  private muteInBackground(): void {
    if (!this.handheld) return
    if (document.hidden) this.audio.pause()
    else this.audio.resume(this.current)
  }

  /** Mostly the graphics card comes back at once. In the background it may take as long as it likes. */
  private waitForSight(): void {
    setTimeout(() => {
      if (!this.blind || document.hidden) return
      this.pause()
      this.menu.fail('The phone or computer took the graphics card away from the game. Please reload the page.')
    }, PATIENCE)
  }

  /** Everything on the graphics card is gone: build the picture again. */
  private regainSight(): void {
    this.blind = false
    void this.rebuildView()
  }

  progress(text: string): void { this.loading.progress(text) }
  fail(message: string): void { this.loading.fail(message) }

  /** With a `door` the walk begins in the room behind it, if that room lets the player in. */
  async begin({ sim, layout, shelf, walk, start, door }: Beginning): Promise<void> {
    this.sim = sim
    this.layout = layout
    sim.configure(this.current)
    sim.settleEnvironment()
    this.shelf = shelf
    if (walk) {
      this.input.yaw = walk.player.yaw
      this.input.pitch = walk.player.pitch
    }
    if (ROOMS_ADDRESS !== '') await this.openRooms(sim, door)
    // Only now: a room takes the player to the others, and into its own season.
    sim.welcome(this.current.season, this.input.yaw)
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
    this.unwelcomed = start
    // Not earlier: a walk that could not be shown must not replace the saved one.
    this.keeper = new WalkKeeper({
      shelf, remember: () => sim.remember(this.input, this.rooms?.shared.farThings), onTrouble: (trouble) => this.hud.notify(WALK_TROUBLES[trouble], WELCOME_SECONDS),
      // Another walk is another forest: the address must not lead back into the room of this one. And the walk is chosen: nothing is asked.
      onLeave: () => {
        this.rooms?.leave()
        noteChosenWalk()
      },
    })
    const step = firstStep(this.startScreen.choices, location.search, door !== null, takeChosenWalk())
    if (step === 'ask') this.startScreen.open()
    else if (step === 'invited') this.enter()
    else this.choose(step, false)
  }

  /** What each way to begin does. `byHand`: with a click, a tap or a key, which is what browsers want to see before they give the mouse away. */
  private readonly beginnings: Readonly<Record<StartId, (byHand: boolean) => void>> = {
    alone: (byHand) => (byHand ? this.play() : this.enter()),
    together: () => this.invite(),
    demo: () => this.fly(),
  }

  /**
   * A room is opened around the forest as it is. The walk waits with the settings open, where the address of the room
   * appears: that is what the others need, and nobody would look for it there. Without a room, the reason stands in its place.
   */
  private invite(): void {
    this.started = true
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.current)
    this.pause()
    this.menu.showRoom()
    // Once more when the room is there, or the reason why not: both are longer than the wait for them.
    void this.rooms?.start().then(() => { if (this.menu.isOpen) this.menu.showRoom() })
  }

  /** The player has chosen how to begin, or the address has. */
  private choose(id: StartId, byHand: boolean): void {
    this.startScreen.close()
    this.beginnings[id](byHand)
  }

  /**
   * Shows the forest from the air before the walk begins: from the lake up to the spring, past the places worth a look.
   * The player stays where the walk will begin, and the choices are back when the flight is over or was ended.
   */
  fly(): void {
    const { sim, layout } = this
    if (!sim || !layout || !this.view || this.started) return
    // The simulation goes with the camera. Others in a room count on this forest being alive where its player stands.
    if (this.rooms && this.rooms.state.status !== 'alone') {
      this.hud.notify(FLIGHT_ALONE)
      this.startScreen.open()
      return
    }
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.current)
    this.flyover.begin(sim, layout)
  }

  /**
   * A key or a finger during the flight ends it and means nothing else: no step, no menu. That also holds for the dark
   * moments before and after, when nothing can be seen. True if the flight took it.
   */
  private endFlight(event: Event, meant: boolean): boolean {
    if (!this.flyover.on) return false
    event.stopPropagation()
    if (meant) void this.flyover.land()
    return true
  }

  /** For tests: the flight goes on from so many seconds after its beginning. The forest there is made at once. */
  skipFlight(seconds: number): void { this.flyover.skip(seconds) }

  /**
   * After a jump of the camera the next pictures take long: the forest there is made, and the graphics card gets it.
   * Done when they are drawn, and not before the forest there has lived for so many seconds.
   */
  private async settle(seconds: number): Promise<void> {
    const until = performance.now() + seconds * 1000
    for (let i = 0; i < WARM_UP_PICTURES || performance.now() < until; i++) await new Promise(requestAnimationFrame)
  }

  /** Something in the list of saved walks was pressed. */
  private withWalks(act: (keeper: WalkKeeper) => WalkTrouble | null): void {
    const { keeper } = this
    if (!keeper) return
    const trouble = act(keeper)
    if (trouble) this.menu.fail(WALK_TROUBLES[trouble])
    else this.menu.progress('')
    this.menu.showWalks(keeper)
  }

  private async openRooms(sim: Simulation, door: Door | null): Promise<void> {
    this.rooms = new Rooms(sim, ROOMS_ADDRESS, BUILD, {
      open: openWire, climate: () => climateOf(this.current), onClimate: (climate, atOnce) => this.followRoom(climate, atOnce),
      onChange: (state) => this.showRoom(state), onEvent: (event) => this.hud.notify(ROOM_EVENTS[event]),
      // From here on the walk is no longer that of the room: coming back there must not write over what was done alone.
      onApart: () => this.shelf?.walkIn(null),
    })
    this.menu.syncRoom(this.rooms.state, null)
    // An address that differs only behind the # does not load the page again by itself: the password of a room stands there.
    addEventListener('hashchange', () => {
      if (this.rooms?.state.status === 'alone' && invitationIn(location.search, location.hash)?.key) location.reload()
    })
    if (!door) return
    this.loading.progress('Looking for the others…')
    await this.rooms.join(door.invitation, door.socket)
  }

  /** Whoever enters another room starts anew there: the page is loaded again with the room in its address. */
  private visit(invitation: Invitation): void {
    const address = addressWith(location.href, invitation)
    // After a failure the address still names the room: the same one again would load nothing.
    if (address === location.href) location.reload()
    else location.assign(address)
  }

  private showRoom(state: RoomState): void {
    this.menu.syncRoom(state, this.rooms?.invitation(location.href) ?? null)
    // The address of the page names the room, so that loading it again leads back there. After a failure it stays, for another try.
    const address = state.status === 'together' ? addressWith(location.href, this.rooms?.asInvitation ?? null) : state.status === 'alone' && !state.problem ? addressWith(location.href, null) : location.href
    if (address !== location.href) history.replaceState(history.state, '', address)
    // Alone again, the weather of the room stays until the player chooses another one: it is theirs now.
    if (state.status !== 'together') this.ownClimate = null
    // The saved walk is that of the room while the player is in it. After a failure it stays so: loading the page again leads back there.
    if (state.status === 'together') this.shelf?.walkIn(state.name)
    else if (state.status === 'alone' && !state.problem) this.shelf?.walkIn(null)
  }

  /** The room has another season or weather: it is shown and heard, but the player's own choice is what stays saved. */
  private followRoom(climate: Climate, atOnce: boolean): void {
    this.ownClimate ??= climateOf(this.current)
    this.current = updateSettings(this.current, climate)
    this.menu.sync(this.current)
    this.sim?.configure(this.current)
    if (atOnce) this.sim?.settleEnvironment()
    this.audio.apply(this.current)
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
    // Whoever walks does not fly.
    this.flyover.abandon()
    this.started = true
    this.startScreen.close()
    this.menu.close()
    this.input.sensitivity = this.current.sensitivity
    this.input.listen(true)
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.current)
    this.greet()
  }

  /** The keys, and how the walk began. Once, with the first step into the forest: nobody reads this while still choosing how to begin. */
  private greet(): void {
    if (this.unwelcomed === null) return
    this.hud.notify(welcomeFor(this.unwelcomed, this.device), WELCOME_SECONDS)
    this.unwelcomed = null
  }

  play(): void {
    if (!this.view) return
    this.enter()
    this.lockPointer()
  }

  pause(): void {
    this.letGoOfControls()
    if (this.keeper) {
      this.keeper.save()
      this.menu.showWalks(this.keeper)
    }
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
    if (this.device !== 'keys' || document.pointerLockElement === this.canvas) return
    // Missing on phones and tablets, even with a mouse.
    const canvas: { requestPointerLock?: () => Promise<void> | undefined } = this.canvas
    canvas.requestPointerLock?.()?.catch(() => undefined)
  }

  change(patch: Partial<Settings>): void {
    const next = updateSettings(this.current, patch)
    const newQuality = next.quality !== this.current.quality
    this.current = next
    const ofRoom = CLIMATE.some((key) => key in patch)
    // What the player chose themselves is theirs, also in a room.
    if (ofRoom) this.ownClimate = null
    saveSettings(this.storage, this.ownClimate ? { ...next, ...this.ownClimate } : next)
    if (ofRoom) this.rooms?.shared.changeClimate(climateOf(next))
    this.menu.sync(next)
    this.map.switchOn(next.mapOn)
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
      const next = await GameView.create(this.canvas, sim, layout, presetOf(built, this.handheld), this.renderer ?? undefined)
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
    if (action === 'cancel') {
      this.touch.release()
      this.pad.release()
    }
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
    else if (action === 'useEnd') gear.useEnd()
    else if (action === 'primaryStart') gear.primaryStart()
    else if (action === 'primaryEnd') gear.primaryEnd(player.motion)
    else if (action === 'cancel') gear.cancel()
    else if (action === 'secondary') gear.secondary()
    else if (action === 'stow') gear.stowHeld()
    else gear.putDown()
  }

  private resize(): void { this.view?.resize(this.canvas.clientWidth, this.canvas.clientHeight) }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame)
    if (this.handheld && now - this.last < SHORTEST_FRAME) return
    const { sim, view } = this
    const elapsed = Math.min(0.25, (now - this.last) / 1000)
    this.last = now
    this.pad.poll(this.controllers.read(elapsed), elapsed, this.playing ? 'forest' : this.openPanel ? 'panel' : 'nowhere')
    if (!sim || !view || this.rebuilding || this.blind) return
    this.frameTimes.push(elapsed)
    if (this.frameTimes.length > FPS_WINDOW) this.frameTimes.shift()
    this.lag = Math.min(this.lag + elapsed, STEP * (this.handheld ? HANDHELD_STEPS : MAX_STEPS))
    while (this.lag >= STEP) {
      this.lag -= STEP
      this.advance()
    }
    view.render(this.pose(this.lag / STEP), this.lag / STEP, elapsed)
    this.flyover.show()
    // Three minutes without a key or a touch: the screen must not go dark meanwhile.
    if (this.flyover.on) this.screenLight.keep()
    this.showNames(sim, view, this.lag / STEP)
    this.updateHud()
    this.audio.update()
  }

  /** The names of the others, where their heads are in this picture. */
  private showNames({ companions, ground }: Simulation, view: GameView, alpha: number): void {
    const others = companions.all
    if (others.length === 0) return this.names.update(NO_NAMES)
    const named = others.map((other) => {
      const { feet, eyes } = other.poseAt(alpha)
      return { id: other.id, name: companions.nameOf(other.id), eyes: add(feet, eyes) }
    })
    const tags = nameTags(view.camera.position, named, sightThrough(view.fogDensity), (x, z) => ground.heightAt(x, z))
    this.names.update(tags.flatMap(({ id, name, at, strength }) => {
      const place = view.inPicture(at)
      return place ? [{ id, name, ...place, strength }] : []
    }))
  }

  /** One fixed step of everything. */
  advance(): void {
    const { sim, view } = this
    if (!sim) return
    view?.beforeStep()
    this.flyover.step()
    sim.step(this.input.intent(STEP), this.input.pitch)
    const events = sim.takeEvents()
    view?.handle(events)
    for (const event of events) this.hear(event)
    this.rooms?.update(this.input.yaw, this.input.pitch, events)
  }

  private pose(alpha: number): Pose {
    const camera = this.flyover.cameraAt(alpha)
    if (camera) return { eye: new THREE.Vector3(camera.x, camera.y, camera.z), level: camera, yaw: camera.yaw, pitch: camera.pitch, roll: 0, apart: true }
    const { player, footwork } = this.sim!
    const kick = footwork.swingAt(alpha)
    const sway = this.sim!.swayAt(alpha)
    const { yaw, pitch } = this.input
    const kicking = kick && kickedBody(kick, player.feetAt(alpha), yaw)
    const gaze = gazeOf(this.sim!, yaw, pitch, alpha)
    return { ...gaze, eye: new THREE.Vector3(gaze.eye.x, gaze.eye.y, gaze.eye.z), roll: sway.weight * ROLL + (kicking ? kicking.sign * kicking.onOther * KICK_ROLL : 0) }
  }

  private get situation(): Situation {
    const { gear, physics, player, footwork } = this.sim!
    const target = gear.aim()
    const kick = footwork.kickTarget()
    return {
      held: gear.hands.item?.kind ?? null, dragging: gear.hands.state.mode === 'dragging',
      target: target?.type === 'item' ? physics.items.get(target.id)?.kind ?? null : target ? 'tree' : null,
      climbable: player.climbable(this.input.yaw), canDig: gear.digSpot() !== null, hasSoil: gear.hasSoil, icy: kick?.type === 'ice',
      kickable: kick ? kick.type === 'ice' || kick.owner.type === 'tree' || kick.owner.type === 'item' : footwork.leavesAhead() > 0, bothHands: !gear.canCollect,
    }
  }

  private get belongings(): Belongings {
    const { gear } = this.sim!
    return { pack: gear.backpack, held: gear.hands.item?.kind ?? null, selected: gear.selectedSlot }
  }

  private updateHud(): void {
    const sim = this.sim!
    const { playing, belongings, situation } = this
    const { device } = this
    const help = device === 'touch' ? { ...NO_HINTS, around: explanation(situation) } : device === 'pad' ? padHints(hints(situation)) : hints(situation)
    this.touch.update(playing && device === 'touch', touchButtons(situation))
    this.hud.update({
      ...(playing ? help : NO_HINTS), charge: sim.gear.charge, atLimit: sim.player.atLimit, canDig: playing && situation.canDig, active: playing,
    })
    this.hotbar.update(belongings)
    this.bag.update(belongings)
    const { feet } = sim.player
    const others = sim.companions.all
    if (playing) this.map.update({ x: feet.x, z: feet.z, yaw: this.input.yaw }, sim.discovered, others.length === 0 ? NOBODY : others.map(({ now }) => ({ x: now.feet.x, z: now.feet.z, yaw: now.yaw })))
    const { ambience } = this.audio
    if (!ambience) return
    const ears = this.listener
    ambience.update({
      env: sim.environment, streamDistance: Math.abs(streamDistance(ears.x, ears.z)) - halfWidth(ears.x), streamSpeed: this.speedNear(ears.x),
      choir: choirIn(this.current), listener: ears,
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

  /** Where the ears are: in the head of the player, or with the camera on its flight. */
  private get listener(): Listener {
    const camera = this.flyover.cameraAt(1)
    return camera ? { x: camera.x, z: camera.z, yaw: camera.yaw } : { x: this.sim!.player.feet.x, z: this.sim!.player.feet.z, yaw: this.input.yaw }
  }

  private hear(event: GameEvent): void {
    if (event.type === 'notice') this.hud.notify(noticeFor(event.notice, this.device))
    else if (event.type === 'discovery') this.map.announce(event.landmark.name)
    const { ambience } = this.audio
    if (!ambience) return
    const ears = this.listener
    const distance = 'position' in event ? Math.hypot(event.position.x - ears.x, event.position.z - ears.z) : 0
    if (event.type === 'impact') ambience.knock(event.surface, event.strength, distance)
    else if (event.type === 'splash') ambience.splash(event.strength, event.size, distance, event.drops)
    else if (event.type === 'step') ambience.step(event.surface, event.pace, event.leaves, distance)
    else if (event.type === 'leaves') ambience.leaves(event.depth, distance)
    else if (event.type === 'soil') ambience.soil(event.action)
    else if (event.type === 'ice') ambience.ice(event.strength, event.opened, distance)
    else if (event.type === 'grab') ambience.rustle()
    else if (event.type === 'swing') ambience.swing()
    else if (event.type === 'flush') ambience.flush()
    else if (event.type === 'call') ambience.cry(event.voice, event.position, this.listener)
    else if (event.type === 'shake') ambience.shake(event.drops, event.snow, this.sim!.environment.understorey)
  }
}
