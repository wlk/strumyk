import { quatFromYaw, type Vec3 } from '../core/math'
import { STEP } from '../physics/physicsWorld'
import type { AnimalKind } from '../config/fauna'
import type { Settings } from '../config/settings'
import type { Manner, SkyBird } from '../config/skyBirds'
import type { ParticleKind } from '../render/particles'
import { EffectsPart } from '../render/parts/effectsPart'
import { InsectsPart } from '../render/parts/insectsPart'
import { LeafFallPart } from '../render/parts/leafFallPart'
import { LensPart } from '../render/parts/lensPart'
import { LitterPart } from '../render/parts/litterPart'
import { MudPart } from '../render/parts/mudPart'
import { MushroomsPart } from '../render/parts/mushroomsPart'
import { OthersPart } from '../render/parts/othersPart'
import { PlayerPart } from '../render/parts/playerPart'
import { SelfPart } from '../render/parts/selfPart'
import type { ViewPart, ViewPartType } from '../render/parts/studio'
import { birdAt, birdSpot } from '../sim/birds/flight'
import { sightThrough } from '../sim/fauna/watcher'
import { bedHeight, streamDistance, zAt } from '../world/stream'
import { eyesAt } from '../player/head'
import type { Bone } from '../player/skeleton'
import type { Game } from './game'
import type { Simulation } from './simulation'
import { Bending } from './systems/bending'
import { Birdlife } from './systems/birdlife'
import { Boots } from './systems/boots'
import { Building } from './systems/building'
import { Frogs } from './systems/frogs'
import { Sitting } from './systems/sitting'
import { Skies } from './systems/skies'

/** What the browser tests see and do goes through these three. */
interface Inside {
  readonly game: Game
  readonly sim: () => Simulation
  /** A part of the picture, or null while there is no picture. */
  readonly seen: <T extends ViewPart>(type: ViewPartType<T>) => T | null
}

const stateOf = ({ game, sim }: Inside) => {
  const s = sim()
  const { feet } = s.player
  return {
    feet, yaw: game.input.yaw, pitch: game.input.pitch, playing: game.playing, crouching: s.player.isCrouching, sitting: s.player.isSitting, stillness: s.get(Sitting).stillness, onIce: s.player.standsOnIce, hands: s.hands.state, aim: s.gear.aim(), speed: s.player.speed, time: s.time,
    fromStream: streamDistance(feet.x, feet.z), settings: game.settings, environment: s.environment, piece: game.piece, sound: game.sound, soundRunning: game.soundRunning,
    backpack: s.gear.backpack, digSpot: s.gear.digSpot(), shovelId: s.shovelId, discovered: s.discovered.map(({ id }) => id),
    fps: game.framesPerSecond, gpu: game.gameView?.gpu, draw: game.gameView?.drawInfo,
    room: game.room, look: s.companions.ownLook, dirt: s.get(Boots).dirt,
    /** The flight over the forest, and where the picture is taken from: the eyes of the player, or the camera of the flight. */
    flight: game.flyover.state, lookout: { on: game.lookout.on, height: game.lookout.height }, camera: game.gameView ? { x: game.gameView.camera.position.x, y: game.gameView.camera.position.y, z: game.gameView.camera.position.z } : null,
    companions: s.companions.all.map(({ id, now: { feet: place, yaw, held } }) => ({ id, ...place, yaw, held: held[0]?.id ?? null, name: s.companions.nameOf(id), look: s.companions.lookOf(id) })),
  }
}

/** The game around the forest: settings, time, rooms and the flight. */
const ofGame = ({ game, sim }: Inside) => ({
  /** Rooms without the settings panel. Null where no relay is known. */
  room: () => game.roomActions,
  /** As if the player had entered a room: the picture gets ready for others. */
  expectOthers: () => { sim().companions.expected = true },
  /** For measuring: lets a script switch parts of the picture off. */
  view: () => game.gameView,
  /** The next picture is made without the ones before: they are kept to calm it, and to mirror it in the water. */
  forgetPictures: () => game.gameView?.forget(),
  /** The flight over the forest goes on from so many seconds after its beginning: nobody waits minutes for the spring. */
  skipFlight: (seconds: number) => game.flyover.skip(seconds),
  set: (patch: Partial<Settings>) => game.change(patch),
  settle: () => sim().settleEnvironment(),
  /** The weather begins to change in the next step, as it would by itself some minutes later. */
  turnWeather: () => sim().get(Skies).hurry(),
  /** Let time pass without drawing. */
  advance: (seconds: number) => { for (let t = 0; t < seconds; t += STEP) game.advance() },
})

/** Where the player is and looks, and how the walkers appear in the picture. */
const ofPlayer = ({ game, sim, seen }: Inside) => {
  const look = (yaw: number, pitch: number): void => { game.input.yaw = yaw; game.input.pitch = pitch }
  return {
    look,
    lookAt(x: number, y: number, z: number) {
      // The eyes move when the head turns: a few rounds get close enough.
      for (let i = 0; i < 6; i++) {
        const eye = eyesAt(sim().player.eye(1), game.input.yaw, game.input.pitch)
        const [dx, dy, dz] = [x - eye.x, y - eye.y, z - eye.z]
        look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)))
      }
    },
    teleport: (x: number, distance: number) => sim().teleport(x, zAt(x, distance)),
    standAt: (x: number, z: number) => sim().teleport(x, z),
    /** On top of whatever lies there and can be stood on, up to so many metres above the ground: a trunk, a floor of the tower. */
    standOn(x: number, z: number, highest = 1) {
      const { physics, ground, player } = sim()
      const from = ground.heightAt(x, z) + highest
      const met = physics.castRay({ x, y: from, z }, { x: 0, y: -1, z: 0 }, highest)
      player.resume({ x, y: met ? from - met.distance : ground.heightAt(x, z), z }, false)
    },
    /** The own body and the other players, as they are drawn. */
    body: () => seen(PlayerPart)?.body ?? null,
    /** The own figure is seen from outside, and has a head. */
    seenWhole: () => seen(SelfPart)?.view.group.visible === true && seen(PlayerPart)?.body.group.visible === false,
    others: () => seen(OthersPart)?.walkers ?? null,
    /** Where a joint of the player appears in the picture: -1..1 from left to right and from bottom to top. Null behind the camera. */
    onScreen(bone: Bone) {
      const place = seen(PlayerPart)?.body.placeOf(bone)
      return place ? game.gameView?.inPicture(place) ?? null : null
    },
    /** What sticks to the lens: `marks` tells, `catch` puts something there. */
    lens: () => seen(LensPart)?.lens ?? null,
    kickTarget: () => sim().footwork.kickTarget(),
  }
}

/** Things that lie around, and what was built of them. */
const ofThings = ({ sim, seen }: Inside) => ({
  items: () => [...sim().physics.items.values()].map((item) => {
    const { x, y, z } = item.body.translation()
    return { id: item.id, kind: item.kind, x, y, z, mass: item.mass }
  }),
  /** With a `yaw` the thing is laid level and turned that way: wood points along +x for a yaw of 0. */
  moveItem(id: number, x: number, y: number, z: number, yaw?: number) {
    const item = sim().physics.items.get(id)
    item?.body.setTranslation({ x, y, z }, true)
    item?.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    if (yaw === undefined) return
    item?.body.setRotation(quatFromYaw(yaw), true)
    item?.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  },
  /** What was built: sticks and branches that stand by themselves, and the mud on them. */
  built() {
    const { physics } = sim()
    const { daub } = sim().get(Building)
    return { standing: [...physics.items.values()].filter((item) => physics.isFast(item)).map(({ id }) => id), lumps: [...daub.all].map(({ at: { x, y, z }, volume }) => ({ x, y, z, volume })), mud: daub.volume() }
  },
  /** Triangles that the mud is drawn with. */
  mudDrawn: () => seen(MudPart)?.view.triangles ?? 0,
  /** Throw mud at a point without a shovel. `out`: where the surface faces. */
  plaster: (at: Vec3, out: Vec3, volume: number) => sim().get(Building).daub.put(at, out, volume),
})

/** What lives and grows. */
const ofLife = ({ game, sim, seen }: Inside) => ({
  animals: () => sim().wildlife.animals.map(({ id, look, action, position: { x, y, z }, up, speed }) => ({ id, look, action, x, y, z, upY: up.y, speed })),
  /** Let somebody come now instead of waiting for them. Returns false if this is no place for them. */
  summon(kind: AnimalKind): boolean {
    const { wildlife, player: { feet: { x, z } }, environment } = sim()
    return wildlife.summon(kind, game.settings.season, wildlife.sceneAt({ x, z, yaw: game.input.yaw, range: sightThrough(environment.fogDensity) }))
  },
  /** Birds in the air at the moment. */
  birds() {
    const { sky } = sim().get(Birdlife)
    return sky.passages.flatMap((passage) => passage.members.flatMap((member) => {
      const spot = birdSpot()
      return birdAt(passage, member, sky.time, null, spot) ? [{ bird: passage.bird, flock: passage.id, x: spot.x, y: spot.y, z: spot.z, size: spot.size }] : []
    }))
  },
  /** The same for somebody who passes in the air. */
  summonBirds: (bird: SkyBird, manner: Manner): boolean => sim().get(Birdlife).summon(bird, manner, game.input.yaw),
  insects: () => seen(InsectsPart)?.count ?? 0,
  /** Frogs around the player, also those that hide in the water, and the clumps of spawn that were found so far. */
  frogs: () => sim().get(Frogs).life.frogs.map(({ id, look, isMale, doing, x, y, z, yaw }) => ({ id, look, isMale, doing, x, y, z, yaw })),
  spawn: () => sim().get(Frogs).spawn.clumps,
  /** Mushrooms that are up in this season. */
  mushrooms: () => (seen(MushroomsPart)?.view.standing ?? []).map(({ kind, at: { x, y, z }, size, soil }) => ({ kind, x, y, z, size, soil })),
  trees: () => sim().layout.trees.map(({ id, x, y, z, species, scale, leanX, leanZ }) => ({ id, x, y, z, species, scale, leanX, leanZ })),
  load: (id: number) => sim().forest.load(id),
  /** Where twigs and plants give way to somebody right now. */
  bends: () => sim().get(Bending).twigs.bendsAt(1),
})

/** Fallen leaves and particles. */
const ofLeaves = ({ seen }: Inside) => ({
  particles: (kind: ParticleKind) => seen(EffectsPart)?.particles.countOf(kind) ?? 0,
  /** Fallen leaves that move at the moment. They only do so in pictures, not while time passes without drawing. */
  leavesInMotion: () => seen(LitterPart)?.view.litter.flying ?? 0,
  /** Leaves that came from the trees: how many are in the air, on the ground and on the water, and how many have let go in all. */
  fallingLeaves() {
    const fall = seen(LeafFallPart)?.view.fall
    return { inAir: fall?.leaves.inAir ?? 0, lying: fall?.leaves.lying ?? 0, afloat: fall?.leaves.afloat ?? 0, fallen: fall?.fallen ?? 0 }
  },
  /** How high loose leaves lie at world x, z, metres. */
  leavesAt: (x: number, z: number) => seen(LitterPart)?.view.litter.loftAt(x, z) ?? 0,
})

/** Ground, water and ice. */
const ofGround = ({ sim }: Inside) => ({
  zAt,
  /** Metres of soil taken (-) or added (+) at world x, z. */
  dugAt: (x: number, z: number) => sim().ground.changeAt(x, z),
  /** Raise or lower the ground without walking there. */
  heap: (x: number, distance: number, volume: number) => sim().ground.heap(x, zAt(x, distance), volume),
  dig: (x: number, distance: number) => sim().ground.dig(x, zAt(x, distance)),
  /** Pour out so many cubic metres of water. */
  pour(x: number, distance: number, volume: number) {
    const field = sim().water.sim
    field.addWater(field.indexAt(x, zAt(x, distance)), volume / field.cell ** 2)
  },
  marks: () => sim().marks.slots.filter((mark) => mark !== null),
  /** Water that splashed onto dry ground and has not dried yet, and how many marks there have been in all. */
  wetMarks: () => ({ marks: sim().wetMarks.all, landed: sim().wetMarks.landed }),
  /** Ice at world x, z: 0 open water, 1 closed. */
  iceAt: (x: number, z: number) => sim().ice.coverAt(x, z),
  /** How much the ice takes there, in kicks: 0 where there is none. */
  iceStrengthAt: (x: number, z: number) => sim().ice.strengthAt(x, z),
  /** How muddy the water is at one place, 0..1, and whether it is muddy anywhere. */
  silt: (x: number, z: number) => ({ here: sim().silt.at(x, z), murky: sim().silt.murky }),
  water: (x: number, distance: number) => {
    const field = sim().water.sim
    const z = zAt(x, distance)
    return { depth: field.depthAt(x, z), surface: field.surfaceAt(x, z), velocity: field.velocityAt(x, z), bed: bedHeight(x), z, outflow: field.outflowRate }
  },
})

/** Window into the game for the browser tests. Only installed with ?test=1 or in development. */
export const createTestApi = (game: Game) => {
  const inside: Inside = {
    game,
    sim: () => {
      const { simulation } = game
      if (!simulation) throw new Error('The game is still loading')
      return simulation
    },
    seen: (type) => game.gameView?.get(type) ?? null,
  }
  return {
    get ready(): boolean { return game.gameView !== null },
    state: () => stateOf(inside),
    ...ofGame(inside), ...ofPlayer(inside), ...ofThings(inside), ...ofLife(inside), ...ofLeaves(inside), ...ofGround(inside),
  }
}

export type TestApi = ReturnType<typeof createTestApi>
declare global { interface Window { __strumyk?: TestApi } }
