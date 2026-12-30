import { Audio } from '../audio/audio'
import type { Listener } from '../audio/fromAfar'
import { soundOf } from '../audio/eventSounds'
import { ROOMS_ADDRESS } from '../config/rooms'
import { saveSettings, type Settings } from '../config/settings'
import { STEP } from '../physics/physicsWorld'
import { nextSlot } from '../player/backpack'
import type { Action, Input } from '../player/input'
import type { PanelPress } from '../player/padControls'
import type { GameView } from '../render/gameView'
import { PortraitsPart } from '../render/parts/portraitsPart'
import type { TextureOrder } from '../render/textures'
import { BackpackPanel } from '../ui/backpackPanel'
import { ClosedDoor } from '../ui/closedDoor'
import type { Cheat } from '../ui/commandLine'
import { isHandheld } from '../ui/device'
import type { Loading } from '../ui/loading'
import { Menu } from '../ui/menu'
import { FLIGHT_ALONE, FLIGHT_FAILED, NO_SOUND_YET, ROOM_EVENTS, ROOM_PROBLEMS, UNKNOWN_CONTROLLER, WALK_TROUBLES, welcomeFor } from '../ui/messages'
import { useWithPad } from '../ui/panelFocus'
import { onPressBeside } from '../ui/pressBeside'
import { firstStep, startChoices, type StartId } from '../ui/startChoices'
import { StartScreen } from '../ui/startScreen'
import { Terminal } from '../ui/terminal'
import type { Layout } from '../world/layout'
import { START } from '../world/places'
import { noteChosenWalk, takeChosenWalk } from './chosenWalk'
import { FlownForest } from './flyover/flownForest'
import type { Door, Rooms, RoomState } from './rooms'
import type { SavedWalk } from './savedWalk'
import { Album } from './shell/album'
import { choose, choosesWeather, chosen, climateNow, concernsClimate, followRoom, followSky, toSave, walkAlone, type Choices } from './shell/choices'
import { DOES } from './shell/cheats'
import { COMMANDS, type Commanded } from './shell/commands'
import { Devices } from './shell/devices'
import { Flyover } from './shell/flyover'
import { Introduction } from './shell/introduction'
import { Lobby, visit } from './shell/lobby'
import { Lookout } from './shell/lookout'
import { Loop } from './shell/loop'
import { Overlay } from './shell/overlay'
import { Picture } from './shell/picture'
import { PointerLock } from './shell/pointerLock'
import { belongingsOf, situationOf } from './shell/situation'
import { listenerOf, soundscapeOf } from './shell/soundscape'
import { TurnToSeat } from './shell/turnToSeat'
import { poseOf, poseOfCamera } from './shell/viewpoint'
import type { Simulation } from './simulation'
import { Environment } from './systems/environment'
import { Logbook } from './systems/logbook'
import { Sitting } from './systems/sitting'
import { Skies } from './systems/skies'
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
  readonly textures: TextureOrder
}

/**
 * Connects the simulation with picture, sound, controls and menus. Each of them has a file of its own in `shell/`: here is only who
 * tells whom.
 */
export class Game implements Commanded {
  private readonly handheld = isHandheld()
  private readonly audio = new Audio()
  private readonly overlay: Overlay
  /** What the buttons of a controller do. */
  private readonly introduction: Introduction
  private readonly devices: Devices
  private readonly bag: BackpackPanel
  private readonly album = new Album()
  private readonly menu: Menu
  private readonly terminal = new Terminal({ onRun: (cheat) => this.cheat(cheat), onClose: () => this.goOn() })
  private readonly startScreen = new StartScreen(startChoices({ rooms: ROOMS_ADDRESS !== '' }), (id) => this.beginWith(id, true))
  /** In front of the forest when an invitation did not lead into its room. The address still names the room, so loading the page again knocks once more. */
  private readonly closedDoor = new ClosedDoor({ onAgain: () => location.reload(), onAlone: () => this.play() })
  /** The flight over the forest that can be watched before the walk. */
  readonly flyover: Flyover
  /** The view from above for whoever sits and does nothing. */
  readonly lookout: Lookout
  private readonly picture: Picture
  private readonly pointer: PointerLock
  private readonly loop: Loop
  private readonly turnToSeat = new TurnToSeat()
  private choices: Choices
  /** Music and birds go by these: the settings of the player, or the season that passes while the camera flies. */
  private heard: Settings
  private sim: Simulation | null = null
  /** Null where no relay is known: then everybody walks alone. */
  private lobby: Lobby | null = null
  private keeper: WalkKeeper | null = null
  private started = false
  /** How the walk began, until the player has read it: with the first step into the forest. */
  private unwelcomed: WalkStart | null = null
  /** Somebody with a controller was told already why there is no sound. */
  private silenceExplained = false

  constructor(private readonly canvas: HTMLCanvasElement, private readonly ui: HTMLElement, settings: Settings,
    private readonly storage: Storage | null, private readonly loading: Loading) {
    this.choices = chosen(settings)
    this.heard = settings
    this.overlay = new Overlay((slot) => this.selectSlot(slot))
    this.overlay.showMap(settings.mapOn)
    this.introduction = new Introduction(this.overlay.padChart)
    this.bag = this.createBag()
    this.menu = this.createMenu()
    this.devices = this.createDevices()
    this.flyover = this.createFlyover()
    this.lookout = new Lookout(ui)
    this.input.yaw = START.yaw
    this.picture = new Picture(canvas, this.handheld, {
      quality: () => this.settings.quality, onProgress: (text) => this.menu.progress(text),
      onTrouble: (message) => {
        // The message must not stay behind a closed panel.
        this.pause()
        this.menu.fail(message)
      },
    })
    // Browsers take Escape for themselves while they hold the mouse. As any other key it only brings the camera back.
    this.pointer = new PointerLock(canvas, () => this.playing, () => { if (this.lookout.height > 0) this.lookout.stir(); else this.pause() })
    this.loop = new Loop(this.handheld, {
      poll: (elapsed) => this.devices.poll(elapsed, this.lookout.on ? 'nowhere' : this.playing ? 'forest' : this.openPanel ? 'panel' : 'nowhere'),
      isReady: () => this.picture.shown !== null, step: () => this.advance(), draw: (alpha, elapsed) => this.draw(alpha, elapsed),
    })
    // Before the loading screen, which stays where it is: moving it on the page would interrupt its animations.
    ui.prepend(this.input.catcher, ...this.overlay.roots, this.devices.buttons, this.bag.root, this.terminal.root, this.overlay.notice, this.startScreen.root, this.closedDoor.root, this.lookout.root, ...this.flyover.roots, this.menu.root)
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
      onCheats: () => {
        this.menu.close()
        this.openTerminal()
      },
    })
  }

  private createFlyover(): Flyover {
    return new Flyover({
      onOver: () => {
        if (this.started) return
        // Whoever stood there when the walk was to begin has lost sight of the camera and is gone. It is still dark: they may be back.
        this.sim?.welcome(this.settings.season, this.input.yaw)
        this.startScreen.open()
      },
      onFailed: (error) => {
        console.error(error)
        this.overlay.notify(FLIGHT_FAILED)
        this.startScreen.open()
      },
    })
  }

  private listen(): void {
    this.canvas.addEventListener('click', () => { if (this.playing) this.capturePointer() })
    onPressBeside(this.canvas, () => this.paused, () => this.goOn())
    // Browsers allow sound only after the first key or click. Touching counts when the finger leaves the screen.
    for (const type of ['keydown', 'pointerdown', 'pointerup', 'touchend'] as const) addEventListener(type, () => { if (this.started) this.audio.start(this.heard) }, { capture: true })
    // On a phone nobody expects a page to go on playing after switching to something else.
    if (this.handheld) document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.pause(); else this.audio.resume(this.heard) })
  }

  get input(): Input { return this.devices.input }
  get settings(): Settings { return this.choices.settings }
  get simulation(): Simulation | null { return this.sim }
  private get rooms(): Rooms | null { return this.lobby?.rooms ?? null }
  get room(): RoomState | null { return this.rooms?.state ?? null }
  /** For tests: the same as the buttons in the settings. */
  get roomActions(): Pick<Rooms, 'start' | 'join' | 'leave' | 'lock'> | null { return this.rooms }
  get gameView(): GameView | null { return this.picture.view }
  get playing(): boolean { return this.started && !this.menu.isOpen && !this.bag.isOpen && !this.terminal.isOpen }
  /** The walk waits behind the settings, the backpack or the terminal. */
  private get paused(): boolean { return this.started && !this.playing }
  private get openPanel(): HTMLElement | null { return [this.menu, this.bag, this.terminal, this.startScreen, this.closedDoor].find(({ isOpen }) => isOpen)?.root ?? null }
  get piece(): Audio['piece'] { return this.audio.piece }
  get sound(): Audio['levels'] { return this.audio.levels }
  get soundRunning(): boolean { return this.audio.running }
  get framesPerSecond(): number { return this.loop.framesPerSecond }

  progress(text: string): void { this.loading.progress(text) }
  fail(message: string): void { this.loading.fail(message) }

  /** With a `door` the walk begins in the room behind it, if that room lets the player in. */
  async begin({ sim, layout, shelf, walk, start, door, textures }: Beginning): Promise<void> {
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
    await this.picture.begin(sim, layout, () => poseOf(sim, this.input.yaw, this.input.pitch, 1), textures)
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
    else if (step === 'invited') this.enterInvited()
    else this.beginWith(step, false)
  }

  /** The invitation in the address leads into its room. If it did not, the walk waits until the player has read why. */
  private enterInvited(): void {
    const problem = this.room?.problem
    if (problem) this.closedDoor.open(ROOM_PROBLEMS[problem])
    else this.enter()
  }

  /** What each way to begin does. `byHand`: with a click, a tap or a key, which is what browsers want to see before they give the mouse away. */
  private readonly beginnings: Readonly<Record<StartId, (byHand: boolean) => void>> = {
    alone: (byHand) => (byHand ? this.play() : this.enter()),
    together: () => this.invite(),
    demo: () => this.fly(),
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

  /**
   * Shows the forest from the air before the walk begins: from the lake up to the spring and back again, without end, past the places
   * worth a look. The player stays where the walk will begin, and the choices are back when somebody ends the flight.
   */
  private fly(): void {
    const { sim } = this
    if (!sim || !this.picture.view || this.started) return
    // The simulation goes with the camera. Others in a room count on this forest being alive where its player stands.
    if (this.rooms && this.rooms.state.status !== 'alone') {
      this.overlay.notify(FLIGHT_ALONE)
      this.startScreen.open()
      return
    }
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.heard)
    this.flyover.begin(new FlownForest(sim, () => this.settings, (settings) => this.listenTo(settings)), sim.layout)
  }

  private listenTo(settings: Settings): void {
    this.heard = settings
    this.audio.apply(settings)
  }

  private async openRooms(sim: Simulation, shelf: WalkShelf, door: Door | null): Promise<void> {
    this.lobby = new Lobby(sim, shelf, {
      climate: () => climateNow(this.choices), onEvent: (event) => this.overlay.notify(ROOM_EVENTS[event]),
      onClimate: (now, atOnce) => {
        this.choices = followRoom(this.choices, now)
        this.apply()
        if (atOnce) this.sim?.settleEnvironment()
      },
      onChange: (state, url) => {
        this.menu.syncRoom(state, url)
        if (state.status !== 'together') this.choices = walkAlone(this.choices)
        // Why nobody answered turns out a moment later.
        if (state.problem && this.closedDoor.isOpen) this.closedDoor.open(ROOM_PROBLEMS[state.problem])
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
    if (concernsClimate(patch)) this.rooms?.shared.changeClimate(choosesWeather(patch))
    this.apply()
    if (choosesWeather(patch)) this.sim?.get(Skies).choose()
    if (this.settings.quality !== quality) void this.picture.rebuild()
  }

  /** Everybody who goes by the settings hears of the new ones. */
  private apply(): void {
    const { settings } = this
    this.menu.sync(settings)
    this.overlay.showMap(settings.mapOn)
    this.sim?.configure(settings)
    this.input.sensitivity = settings.sensitivity
    this.listenTo(settings)
    this.flyover.remind()
  }

  /** Walk on, without anything that needs a click first. */
  private enter(): void {
    // Whoever walks does not fly.
    this.flyover.abandon()
    this.started = true
    this.startScreen.close()
    this.closedDoor.close()
    this.menu.close()
    this.input.sensitivity = this.settings.sensitivity
    this.input.listen(true)
    if (navigator.userActivation?.hasBeenActive) this.audio.start(this.settings)
    this.greet()
    // Also for somebody who came here with a click: whoever has switched a controller on wants to use it.
    this.introduceController()
  }

  /** The keys, and how the walk began. Once, with the first step into the forest: nobody reads this while still choosing how to begin. */
  private greet(): void {
    if (this.unwelcomed === null) return
    const words = welcomeFor(this.unwelcomed, this.devices.now)
    if (words !== '') this.overlay.notify(words, WELCOME_SECONDS)
    this.unwelcomed = null
  }

  private introduceController(): void {
    const { controller } = this.devices
    if (controller) this.introduction.give(controller)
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

  /** A panel opens. */
  private letGoOfControls(): void {
    this.input.listen(false)
    this.pointer.letGo()
    this.introduction.cover()
  }

  /** Out of whatever panel is open, back into the forest. */
  private goOn(): void {
    if (this.bag.isOpen) return this.toggleBag(false)
    this.terminal.close()
    this.play()
  }

  private toggleBag(open: boolean): void {
    if (!this.started || this.menu.isOpen || this.terminal.isOpen) return
    // Release the keyboard first: the panel takes the focus when it opens.
    if (open) this.letGoOfControls()
    this.bag.toggle(open)
    if (!open) this.play()
  }

  switchBackpack(): void { this.toggleBag(!this.bag.isOpen) }

  switchMenu(): void {
    if (this.playing) this.pause()
    else if (this.started) this.goOn()
  }

  switchTerminal(): void {
    if (this.playing) this.openTerminal()
    else if (this.terminal.isOpen) this.goOn()
  }

  private openTerminal(): void {
    if (!this.started) return
    this.letGoOfControls()
    this.terminal.open(this.devices.now)
  }

  private cheat(cheat: Cheat): void {
    if (!this.sim) return
    const answer = DOES[cheat](this.sim)
    if ('inside' in answer) return this.terminal.say(answer.inside)
    this.goOn()
    this.overlay.notify(answer.over)
  }

  releaseDevices(): void { this.devices.release() }

  private act(action: Action): void {
    // Nobody has pressed `cancel`: another device is used now, or the window has lost the focus.
    if (action !== 'cancel') this.introduction.acted()
    COMMANDS[action](this)
  }

  private selectSlot(slot: number): void {
    if (!this.playing) return
    this.introduction.acted()
    this.sim?.gear.selectSlot(slot)
  }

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
    void this.flyover.land()
    this.lookout.stir()
    // Not every browser counts the buttons of a controller as somebody who may switch the sound on.
    const mayPlay = navigator.userActivation?.hasBeenActive ?? true
    if (this.started && mayPlay && !this.audio.running) this.audio.start(this.settings)
    if (!this.playing) return
    this.introduceController()
    if (mayPlay || this.silenceExplained || !(this.settings.musicOn || this.settings.effectsOn)) return
    this.silenceExplained = true
    this.overlay.notify(NO_SOUND_YET, WELCOME_SECONDS)
  }

  /** One fixed step of everything. */
  advance(): void {
    const { sim, input } = this
    if (!sim) return
    const { view } = this.picture
    view?.beforeStep()
    this.flyover.step()
    const intent = input.intent(STEP)
    // Only now: keys that are held have just turned the view.
    const { yaw, pitch } = input
    this.introduction.step(intent, pitch, this.devices.controller)
    sim.get(Logbook).pause(!this.started || this.menu.isOpen)
    sim.step(intent, pitch)
    const events = sim.takeEvents()
    view?.handle(events)
    const { ambience } = this.audio
    for (const event of events) {
      if (event.type === 'weather') {
        this.choices = followSky(this.choices, event)
        this.apply()
      }
      this.overlay.handle(event, this.devices.now)
      if (ambience) soundOf(event, ambience, { listener: this.ears(sim, yaw), env: sim.environment })
    }
    this.rooms?.update(yaw, pitch, events)
    this.lookout.step(sim, view, input, this.playing)
  }

  /** In the head of the player, or with the camera. */
  private ears(sim: Simulation, yaw: number): Listener { return this.flyover.cameraAt(1) ?? this.lookout.earsOf(sim, listenerOf(sim, yaw)) }

  private draw(alpha: number, elapsed: number): void {
    const { sim, playing, devices, input } = this
    const { shown: view } = this.picture
    if (!sim || !view) return
    this.turnToSeat.update(sim.get(Sitting).seat, sim.time - (1 - alpha) * STEP, input)
    const { yaw, pitch } = input
    const camera = this.flyover.cameraAt(alpha)
    view.render(camera ? poseOfCamera(camera) : this.lookout.poseOf(poseOf(sim, yaw, pitch, alpha), alpha), alpha, elapsed)
    this.flyover.show()
    // Minutes without a key or a touch.
    if (this.flyover.on || this.lookout.isWatched) devices.keepAwake()
    const [situation, belongings] = [situationOf(sim, yaw), this.album.show(belongingsOf(sim), view.get(PortraitsPart))]
    this.overlay.update(sim, view, { situation, belongings, yaw, alpha, playing, device: devices.now, controller: devices.controller })
    devices.update(situation, playing)
    this.bag.update(belongings)
    const ears = this.ears(sim, yaw)
    this.audio.ambience?.update(soundscapeOf(sim, this.heard, ears))
    this.audio.update(ears, { stillness: sim.get(Sitting).stillness, isDrifting: sim.get(Environment).isDrifting })
  }
}
