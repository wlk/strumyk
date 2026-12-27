import { STEP } from '../physics/physicsWorld'
import type { AnimalKind } from '../config/fauna'
import type { Settings } from '../config/settings'
import type { ParticleKind } from '../render/particles'
import { sightThrough } from '../sim/fauna/watcher'
import { bedHeight, streamDistance, zAt } from '../world/stream'
import { eyesAt } from '../player/head'
import type { Bone } from '../player/skeleton'
import type { Game } from './game'

/** Window into the game for the browser tests. Only installed with ?test=1 or in development. */
export const createTestApi = (game: Game) => {
  const sim = () => {
    const { simulation } = game
    if (!simulation) throw new Error('The game is still loading')
    return simulation
  }
  return {
    get ready(): boolean { return game.gameView !== null },
    state() {
      const s = sim()
      const { feet } = s.player
      return {
        feet, yaw: game.input.yaw, pitch: game.input.pitch, playing: game.playing, crouching: s.player.isCrouching, hands: s.hands.state, aim: s.gear.aim(), speed: s.player.speed, time: s.time,
        fromStream: streamDistance(feet.x, feet.z), settings: game.settings, environment: s.environment, mood: game.mood, sound: game.sound, soundRunning: game.soundRunning,
        backpack: s.gear.backpack, digSpot: s.gear.digSpot(), shovelId: s.shovelId, discovered: s.discovered.map(({ id }) => id),
        fps: game.framesPerSecond, gpu: game.gameView?.gpu, draw: game.gameView?.drawInfo,
        room: game.room, look: s.companions.ownLook,
        /** The flight over the forest, and where the picture is taken from: the eyes of the player, or the camera of the flight. */
        flight: game.flightState, camera: game.gameView ? { x: game.gameView.camera.position.x, y: game.gameView.camera.position.y, z: game.gameView.camera.position.z } : null,
        companions: s.companions.all.map(({ id, now: { feet: place, yaw, held } }) => ({ id, ...place, yaw, held: held[0]?.id ?? null, name: s.companions.nameOf(id), look: s.companions.lookOf(id) })),
      }
    },
    /** Rooms without the settings panel. Null where no relay is known. */
    room: () => game.roomActions,
    /** As if the player had entered a room: the picture gets ready for others. */
    expectOthers: () => { sim().companions.expected = true },
    /** For measuring: lets a script switch parts of the picture off. */
    view: () => game.gameView,
    particles: (kind: ParticleKind) => game.gameView?.particles.countOf(kind) ?? 0,
    /** Fallen leaves that move at the moment. They only do so in pictures, not while time passes without drawing. */
    leavesInMotion: () => game.gameView?.litter.litter.flying ?? 0,
    /** Leaves that came from the trees: how many are in the air, on the ground and on the water, and how many have let go in all. */
    fallingLeaves() {
      const fall = game.gameView?.leafFall.fall
      return { inAir: fall?.leaves.inAir ?? 0, lying: fall?.leaves.lying ?? 0, afloat: fall?.leaves.afloat ?? 0, fallen: fall?.fallen ?? 0 }
    },
    /** How high loose leaves lie at world x, z, metres. */
    leavesAt: (x: number, z: number) => game.gameView?.litter.litter.loftAt(x, z) ?? 0,
    teleport: (x: number, distance: number) => sim().teleport(x, zAt(x, distance)),
    /** The flight over the forest goes on from so many seconds after its beginning: nobody waits three minutes for its end. */
    skipFlight: (seconds: number) => game.skipFlight(seconds),
    standAt: (x: number, z: number) => sim().teleport(x, z),
    look: (yaw: number, pitch: number) => { game.input.yaw = yaw; game.input.pitch = pitch },
    /** Where a joint of the player appears in the picture: -1..1 from left to right and from bottom to top. Null behind the camera. */
    onScreen: (bone: Bone) => game.gameView?.onScreen(bone) ?? null,
    lookAt(x: number, y: number, z: number) {
      // The eyes move when the head turns: a few rounds get close enough.
      for (let i = 0; i < 6; i++) {
        const eye = eyesAt(sim().player.eye(1), game.input.yaw, game.input.pitch)
        const [dx, dy, dz] = [x - eye.x, y - eye.y, z - eye.z]
        this.look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)))
      }
    },
    set: (patch: Partial<Settings>) => game.change(patch),
    settle: () => sim().settleEnvironment(),
    /** Let time pass without drawing. */
    advance: (seconds: number) => { for (let t = 0; t < seconds; t += STEP) game.advance() },
    items: () => [...sim().physics.items.values()].map((item) => {
      const { x, y, z } = item.body.translation()
      return { id: item.id, kind: item.kind, x, y, z, mass: item.mass }
    }),
    moveItem(id: number, x: number, y: number, z: number) {
      const item = sim().physics.items.get(id)
      item?.body.setTranslation({ x, y, z }, true)
      item?.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    },
    animals: () => sim().wildlife.animals.map(({ id, look, action, position: { x, y, z }, up, speed }) => ({ id, look, action, x, y, z, upY: up.y, speed })),
    insects: () => game.gameView?.insectCount ?? 0,
    /** Mushrooms that are up in this season. */
    mushrooms: () => (game.gameView?.mushrooms.standing ?? []).map(({ kind, at: { x, y, z }, size, soil }) => ({ kind, x, y, z, size, soil })),
    /** Let somebody come now instead of waiting for them. Returns false if this is no place for them. */
    summon(kind: AnimalKind): boolean {
      const { wildlife, player: { feet: { x, z } }, environment } = sim()
      return wildlife.summon(kind, game.settings.season, wildlife.sceneAt({ x, z, yaw: game.input.yaw, range: sightThrough(environment.fogDensity) }))
    },
    trees: () => sim().layout.trees.map(({ id, x, y, z, species, scale, leanX, leanZ }) => ({ id, x, y, z, species, scale, leanX, leanZ })),
    /** Metres of soil taken (-) or added (+) at world x, z. */
    dugAt: (x: number, z: number) => sim().ground.changeAt(x, z),
    /** Raise or lower the ground without walking there. */
    heap: (x: number, distance: number, volume: number) => sim().ground.heap(x, zAt(x, distance), volume),
    /** Ice at world x, z: 0 open water, 1 closed. */
    iceAt: (x: number, z: number) => sim().ice.coverAt(x, z),
    kickTarget: () => sim().footwork.kickTarget(),
    marks: () => sim().marks.slots.filter((mark) => mark !== null),
    /** Water that splashed onto dry ground and has not dried yet, and how many marks there have been in all. */
    wetMarks: () => ({ marks: sim().wetMarks.all, landed: sim().wetMarks.landed }),
    /** How muddy the water is at one place, 0..1, and whether it is muddy anywhere. */
    silt: (x: number, z: number) => ({ here: sim().silt.at(x, z), murky: sim().silt.murky }),
    load: (id: number) => sim().forest.load(id),
    water: (x: number, distance: number) => {
      const field = sim().water.sim
      const z = zAt(x, distance)
      return { depth: field.depthAt(x, z), surface: field.surfaceAt(x, z), velocity: field.velocityAt(x, z), bed: bedHeight(x), z, outflow: field.outflowRate }
    },
    zAt,
  }
}

export type TestApi = ReturnType<typeof createTestApi>
declare global { interface Window { __strumyk?: TestApi } }
