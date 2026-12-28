import { Audio } from '../audio/audio'
import { soundOf } from '../audio/eventSounds'
import { ROOMS_ADDRESS } from '../config/rooms'
import { saveSettings, type Settings } from '../config/settings'
import { STEP } from '../physics/physicsWorld'
import { nextSlot } from '../player/backpack'
import type { Action, Input } from '../player/input'
import type { PanelPress } from '../player/padControls'
import type { GameView } from '../render/gameView'
import { BackpackPanel } from '../ui/backpackPanel'
import { isHandheld } from '../ui/device'
import type { Loading } from '../ui/loading'
import { Menu } from '../ui/menu'
import { padWelcome, ROOM_EVENTS, UNKNOWN_CONTROLLER, WALK_TROUBLES, welcomeFor } from '../ui/messages'
import { useWithPad } from '../ui/panelFocus'
import { firstStep, startChoices, type StartId } from '../ui/startChoices'
import { StartScreen } from '../ui/startScreen'
import type { Layout } from '../world/layout'
import { START } from '../world/places'
import { noteChosenWalk, takeChosenWalk } from './chosenWalk'
import type { Door, Rooms, RoomState } from './rooms'
import type { SavedWalk } from './savedWalk'
import { choose, climateOf, concernsClimate, followRoom, toSave, walkAlone, type Choices } from './shell/choices'
import { COMMANDS, type Commanded } from './shell/commands'
import { Devices } from './shell/devices'
import { Lobby, visit } from './shell/lobby'
import { Loop } from './shell/loop'
import { Overlay } from './shell/overlay'
import { Picture } from './shell/picture'
import { PointerLock } from './shell/pointerLock'
import { belongingsOf, situationOf } from './shell/situation'
import { listenerOf, soundscapeOf } from './shell/soundscape'
import { poseOf } from './shell/viewpoint'
import type { Simulation } from './simulation'
import { WalkKeeper, type WalkTrouble } from './walkKeeper'
import type { WalkShelf, WalkStart } from './walkShelf'

const WELCOME_SECONDS = 12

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

/**
 * Connects the simulation with picture, sound, controls and menus. Each of them has a file of its own in `shell/`: here is only who
 * tells whom.
 */
export class Game implements Commanded {
  private readonly handheld = isHandheld()
  private readonly audio = new Audio()
  private readonly overlay: Overlay
  private readonly devices: Devices
  private readonly bag: BackpackPanel
  private readonly menu: Menu
  private readonly startScreen = new StartScreen(startChoices({ rooms: ROOMS_ADDRESS !== '' }), (id) => this.beginWith(id, true))
  private readonly picture: Picture
  private readonly pointer: PointerLock
  private readonly loop: Loop
  private choices: Choices
  private sim: Simulation | null = null
  /** Null where no relay is known: then everybody walks alone. */
  private lobby: Lobby | null = null
  private keeper: WalkKeeper | null = null
  private started = false
  /** How the walk began, until the player has read it: with the first step into the forest. */
  private unwelcomed: WalkStart | null = null
  /** The buttons of a controller were explained already. */
  private padExplained = false

  constructor(private readonly canvas: HTMLCanvasElement, private readonly ui: HTMLElement, settings: Settings,
    private readonly storage: Storage | null, private readonly loading: Loading) {
    this.choices = { settings, own: null }
    this.overlay = new Overlay((slot) => this.selectSlot(slot))
    this.overlay.showMap(settings.mapOn)
    this.bag = this.createBag()
    this.menu = this.createMenu()
    this.devices = this.createDevices()
    this.input.yaw = START.yaw
    this.picture = new Picture(canvas, this.handheld, {
      quality: () => this.settings.quality, onProgress: (text) => this.menu.progress(text),
      onTrouble: (message) => {
        // The message must not stay behind a closed panel.
        this.pause()
        this.menu.fail(message)
      },
    })
    this.pointer = new PointerLock(canvas, () => this.playing, () => this.pause())
    this.loop = new Loop(this.handheld, {
      poll: (elapsed) => this.devices.poll(elapsed, this.playing ? 'forest' : this.openPanel ? 'panel' : 'nowhere'),
      isReady: () => this.picture.shown !== null, step: () => this.advance(), draw: (alpha, elapsed) => this.draw(alpha, elapsed),
    })
    // Before the loading screen, which stays where it is: moving it on the page would interrupt its animations.
    ui.prepend(this.input.catcher, ...this.overlay.roots, this.devices.buttons, this.bag.root, this.overlay.notice, this.startScreen.root, this.menu.root)
    this.listen()
  }

  private createDevices(): Devices {
    const devices = new Devices(this.canvas, this.ui, this.handheld, {
      onAction: (action) => this.act(action), onSlot: (slot) => this.selectSlot(slot), onNextSlot: (step) => this.stepSlot(step),
      onPanel: (press) => this.browse(press), onScroll: (pixels) => this.openPanel?.scrollBy(0, pixels), onPad: () => this.welcomePad(),
      onSteam: (state) => this.menu.syncSteam(state), onUnknown: () => this.overlay.notify(UNKNOWN_CONTROLLER, WELCOME_SECONDS),
    })
    if (devices.knowsSteam) this.menu.syncSteam('none')
    return devices
  }

  private createBag(): BackpackPanel {
    return new BackpackPanel({
      onTake: (slot) => this.sim?.gear.selectSlot(slot), onDrop: (slot) => this.sim?.gear.dropFrom(slot),
      onStow: () => { this.sim?.gear.stowHeld() }, onClose: () => this.toggleBag(false),
    })
  }

  private createMenu(): Menu {
    return new Menu(this.settings, {
      onChange: (patch) => this.change(patch), onPlay: () => this.play(),
      room: {
        onStart: () => void this.rooms?.start(), onJoin: visit, onLeave: () => this.rooms?.leave(),
        onLock: (on) => this.rooms?.lock(on), onName: (name) => this.change({ name }),
      },
      walks: {
        onChange: (id) => this.withWalks((keeper) => keeper.change(id)), onNew: () => this.withWalks((keeper) => keeper.beginNew()), onCopy: () => this.withWalks((keeper) => keeper.copy()),
        onRemove: (id) => this.withWalks((keeper) => keeper.remove(id)), onClear: () => this.withWalks((keeper) => keeper.clear()),
      },
      onSteam: () => this.devices.connectSteam(),
    })
  }

  private listen(): void {
    this.canvas.addEventListener('click', () => { if (this.playing) this.capturePointer() })
    // Browsers allow sound only after the first key or click. Touching counts when the finger leaves the screen.
    for (const type of ['keydown', 'pointerdown', 'pointerup', 'touchend'] as const) addEventListener(type, () => { if (this.started) this.audio.start(this.settings) }, { capture: true })
    // On a phone nobody expects a page to go on playing after switching to something else.
    if (this.handheld) document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.pause(); else this.audio.resume(this.settings) })
  }

  get input(): Input { return this.devices.input }
  get settings(): Settings { return this.choices.settings }
  get simulation(): Simulation | null { return this.sim }
  private get rooms(): Rooms | null { return this.lobby?.rooms ?? null }
  get room(): RoomState | null { return this.rooms?.state ?? null }
  /** For tests: the same as the buttons in the settings. */
  get roomActions(): Pick<Rooms, 'start' | 'join' | 'leave' | 'lock'> | null { return this.rooms }
  get gameView(): GameView | null { return this.picture.view }
  get playing(): boolean { return this.started && !this.menu.isOpen && !this.bag.isOpen }
  private get openPanel(): HTMLElement | null { return [this.menu, this.bag, this.startScreen].find(({ isOpen }) => isOpen)?.root ?? null }
  get mood(): string | null { return this.audio.mood }
  get sound(): Audio['levels'] { return this.audio.levels }
  get soundRunning(): boolean { return this.audio.running }
  get framesPerSecond(): number { return this.loop.framesPerSecond }

  progress(text: string): void { this.loading.progress(text) }
  fail(message: string): void { this.loading.fail(message) }

  /** With a `door` the walk begins in the room behind it, if that room lets the player in. */
  async begin({ sim, layout, shelf, walk, start, door }: Beginning): Promise<void> {
    this.sim = sim
    sim.configure(this.settings)
    sim.settleEnvironment()
    if (walk) {
      this.input.yaw = walk.player.yaw
      this.input.pitch = walk.player.pitch
    }
    if (ROOMS_ADDRESS !== '') await this.openRooms(sim, shelf, door)
    // Only now: a room takes the player to the others, and into its own season.
    sim.welcome(this.settings.season, this.input.yaw)
    await this.picture.begin(sim, layout, () => poseOf(sim, this.input.yaw, this.input.pitch, 1))
    this.loop.run()
    this.loading.done()
    this.unwelcomed = start
    // Not earlier: a walk that could not be shown must not replace the saved one.
    this.keeper = new WalkKeeper({
      shelf, remember: () => sim.remember(this.input, this.rooms?.shared.farThings), onTrouble: (trouble) => this.overlay.notify(WALK_TROUBLES[trouble], WELCOME_SECONDS),
      // Another walk is another forest: the address must not lead back into the room of this one. And the walk is chosen: nothing is asked.
      onLeave: () => {
        this.rooms?.leave()
        noteChosenWalk()
      },
    })
    const step = firstStep(this.startScreen.choices, location.search, door !== null, takeChosenWalk())
    if (step === 'ask') this.startScreen.open()
    else if (step === 'invited') this.enter()
    else this.beginWith(step, false)
  }

  /** What each way to begin does. `byHand`: with a click, a tap or a key, which is what browsers want to see before they give the mouse away. */
  private readonly beginnings: Readonly<Record<StartId, (byHand: boolean) => void>> = {
    alone: (byHand) => (byHand ? this.play() : this.enter()),
    together: () => this.invite(),
  }

  /** The player has chosen how to begin, or the address has. */
  private beginWith(id: StartId, byHand: boolean): void {
    this.startScreen.close()
    this.beginnings[id](byHand)
  }

  /**
   * A room is opened around the forest as it is. The walk waits with the settings open, where the address of the room
   * appears: that is what the others need, and nobody would look for it there. Without a room, the reason stands in its place.
   */
  private invite(): void {
    this.started = true
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.settings)
    this.pause()
    this.menu.showRoom()
    // Once more when the room is there, or the reason why not: both are longer than the wait for them.
    void this.rooms?.start().then(() => { if (this.menu.isOpen) this.menu.showRoom() })
  }

  private async openRooms(sim: Simulation, shelf: WalkShelf, door: Door | null): Promise<void> {
    this.lobby = new Lobby(sim, shelf, {
      climate: () => climateOf(this.settings), onEvent: (event) => this.overlay.notify(ROOM_EVENTS[event]),
      onClimate: (climate, atOnce) => {
        this.choices = followRoom(this.choices, climate)
        this.apply()
        if (atOnce) this.sim?.settleEnvironment()
      },
      onChange: (state, url) => {
        this.menu.syncRoom(state, url)
        if (state.status !== 'together') this.choices = walkAlone(this.choices)
      },
    })
    if (!door) return
    this.progress('Looking for the others…')
    await this.lobby.rooms.join(door.invitation, door.socket)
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

  change(patch: Partial<Settings>): void {
    const { quality } = this.settings
    this.choices = choose(this.choices, patch)
    saveSettings(this.storage, toSave(this.choices))
    if (concernsClimate(patch)) this.rooms?.shared.changeClimate(climateOf(this.settings))
    this.apply()
    if (this.settings.quality !== quality) void this.picture.rebuild()
  }

  /** Everybody who goes by the settings hears of the new ones. */
  private apply(): void {
    const { settings } = this
    this.menu.sync(settings)
    this.overlay.showMap(settings.mapOn)
    this.sim?.configure(settings)
    this.input.sensitivity = settings.sensitivity
    this.audio.apply(settings)
  }

  /** Walk on, without anything that needs a click first. */
  private enter(): void {
    this.started = true
    this.startScreen.close()
    this.menu.close()
    this.input.sensitivity = this.settings.sensitivity
    this.input.listen(true)
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.settings)
    this.greet()
  }

  /** The keys, and how the walk began. Once, with the first step into the forest: nobody reads this while still choosing how to begin. */
  private greet(): void {
    if (this.unwelcomed === null) return
    this.overlay.notify(welcomeFor(this.unwelcomed, this.devices.now), WELCOME_SECONDS)
    this.unwelcomed = null
  }

  play(): void {
    if (!this.picture.view) return
    this.enter()
    this.capturePointer()
  }

  pause(): void {
    this.letGoOfControls()
    if (this.keeper) {
      this.keeper.save()
      this.menu.showWalks(this.keeper)
    }
    this.menu.open()
  }

  private capturePointer(): void { if (this.devices.now === 'keys') this.pointer.capture() }

  private letGoOfControls(): void {
    this.input.listen(false)
    this.pointer.letGo()
  }

  private toggleBag(open: boolean): void {
    if (!this.started || this.menu.isOpen) return
    // Release the keyboard first: the panel takes the focus when it opens.
    if (open) this.letGoOfControls()
    this.bag.toggle(open)
    if (!open) this.play()
  }

  switchBackpack(): void { this.toggleBag(!this.bag.isOpen) }

  switchMenu(): void {
    if (this.bag.isOpen) this.toggleBag(false)
    else if (this.playing) this.pause()
    else if (this.started) this.play()
  }

  releaseDevices(): void { this.devices.release() }

  private act(action: Action): void { COMMANDS[action](this) }
  private selectSlot(slot: number): void { if (this.playing) this.sim?.gear.selectSlot(slot) }

  /** The next thing from the backpack comes into the hand, or the one before. */
  private stepSlot(step: 1 | -1): void {
    if (!this.sim) return
    const { backpack, selectedSlot } = this.sim.gear
    const slot = nextSlot(backpack, selectedSlot, step)
    if (slot !== null) this.selectSlot(slot)
  }

  private browse(press: PanelPress): void {
    // The action for the settings closes whatever is open.
    if (press === 'back') this.act('menu')
    else if (this.openPanel) useWithPad(this.openPanel, press)
  }

  /** Called for every picture while a controller is in use. */
  private welcomePad(): void {
    // Not every browser counts the buttons of a controller as somebody who may switch the sound on.
    const mayPlay = navigator.userActivation?.hasBeenActive ?? true
    if (this.started && mayPlay && !this.audio.running) this.audio.start(this.settings)
    if (this.padExplained || !this.playing) return
    this.padExplained = true
    this.overlay.notify(padWelcome(!mayPlay && (this.settings.musicOn || this.settings.effectsOn)), WELCOME_SECONDS)
  }

  /** One fixed step of everything. */
  advance(): void {
    const { sim, input } = this
    if (!sim) return
    const { view } = this.picture
    view?.beforeStep()
    const intent = input.intent(STEP)
    // Only now: keys that are held have just turned the view.
    const { yaw, pitch } = input
    sim.step(intent, pitch)
    const events = sim.takeEvents()
    view?.handle(events)
    const { ambience } = this.audio
    for (const event of events) {
      this.overlay.handle(event, this.devices.now)
      if (ambience) soundOf(event, ambience, { listener: listenerOf(sim, yaw), env: sim.environment })
    }
    this.rooms?.update(yaw, pitch, events)
  }

  private draw(alpha: number, elapsed: number): void {
    const { sim, playing, devices, input: { yaw, pitch } } = this
    const { shown: view } = this.picture
    if (!sim || !view) return
    view.render(poseOf(sim, yaw, pitch, alpha), alpha, elapsed)
    const [situation, belongings] = [situationOf(sim, yaw), belongingsOf(sim)]
    this.overlay.update(sim, view, { situation, belongings, yaw, alpha, playing, device: devices.now })
    devices.update(situation, playing)
    this.bag.update(belongings)
    this.audio.ambience?.update(soundscapeOf(sim, this.settings, yaw))
    this.audio.update()
  }
}
