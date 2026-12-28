import * as THREE from 'three'
import { FROG_LOOKS, type FrogLook } from '../../config/frogs'
import { ease, smoothstep } from '../../core/math'
import { createRandom } from '../../core/random'
import { traitsOf, type Frog, type FrogDoing } from '../../sim/frogs/frog'
import { SWIM } from '../../sim/frogs/habits'
import { FROGS_SEEN_FROM } from '../../sim/frogs/pondlife'
import { disposeOwn, ownGeometry } from '../animals/ownGeometry'
import { buildBody } from '../animals/shells'
import { drawnHeightAt } from './drawnGround'
import { frogBody, SIZE } from './frogBody'
import { FrogFigure } from './frogFigure'
import { moveFrog } from './frogMoves'
import { createFrogSkin } from './frogSkin'

/** They grow into the picture over the last metres before nobody could see them. */
const GROWN_AT = FROGS_SEEN_FROM - 3.5
/** Shadows of something so small are not worth their time further away, metres. */
const SHADOW_UNTIL = 9
/** How fast bodies turn into a new direction, per second. */
const TURN = 18
/** How fast they come to lie on the ground as it is drawn, per second. */
const TOUCH_DOWN = 12
/** For the first pictures one body is drawn out of sight: compiling the shader later would stop the picture. */
const REHEARSAL = { frames: 3, below: 40 } as const
/** Strength of the rings on the water: a head that comes up, one that goes down, a frog that climbs out, one stroke, a call. */
const RINGS = { up: 0.2, down: 0.3, out: 0.28, stroke: 0.13, call: 0.12 } as const

/** What frogs find around them in the picture. */
export interface Bank {
  heightAt(x: number, z: number): number
  /** Metres between two points of the drawn ground. */
  readonly cell: number
  /** Presses loose leaves flat below a frog. Returns how high they lie there then, metres. */
  flatten(x: number, y: number, z: number): number
  /** Another number whenever leaves have come into reach. */
  readonly arrivals: number
  /** `strength` as for whatever falls into the water, 0..1. */
  addRing(x: number, z: number, strength: number): void
}

interface Shown {
  readonly figure: FrogFigure
  readonly geometry: THREE.InstancedBufferGeometry
  readonly turn: THREE.Quaternion
  time: number
  doing: FrogDoing
  strokes: number
  isCalling: boolean
  /** Metres from the ground of the simulation to what it sits on in the picture, and how much of that is taken over by now. */
  gap: number
  lifted: number
  /** How high the leaves lie that it sits on, metres. */
  nest: number
  /** Height where it was seen sitting last, and which leaves were there then. */
  satAt: number
  arrivals: number
}

/** Draws the frogs around the player. */
export class FrogsView {
  readonly group = new THREE.Group()
  private readonly skin = createFrogSkin()
  /** Built at once while the game loads. */
  private readonly bodies: ReadonlyMap<FrogLook, THREE.InstancedBufferGeometry> = new Map(FROG_LOOKS.map((look) => [look, buildBody(frogBody(look))]))
  private readonly shown = new Map<number, Shown>()
  private readonly rehearsal: Shown
  private pictures = 0
  private readonly wanted = new THREE.Quaternion()
  private readonly basis = new THREE.Matrix4()
  private readonly axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const

  constructor(private readonly bank: Bank) {
    this.rehearsal = this.create('moorFrog', traitsOf(createRandom(1), true), 'sits')
  }

  private create(look: FrogLook, self: Frog['self'], doing: FrogDoing): Shown {
    const geometry = ownGeometry(this.bodies.get(look)!, self)
    const figure = new FrogFigure(geometry, this.skin)
    this.group.add(figure.mesh)
    return { figure, geometry, turn: this.wanted.clone(), time: self.seed * 60, doing, strokes: 0, isCalling: false, gap: 0, lifted: 0, nest: 0, satAt: NaN, arrivals: -1 }
  }

  private remove({ figure, geometry }: Shown): void {
    this.group.remove(figure.mesh)
    figure.dispose()
    disposeOwn(geometry)
  }

  update(frogs: readonly Frog[], alpha: number, dt: number, eye: THREE.Vector3): void {
    this.rehearse(eye)
    for (const [id, shown] of this.shown) {
      if (frogs.some((frog) => frog.id === id && frog.doing !== 'hides')) continue
      this.remove(shown)
      this.shown.delete(id)
    }
    for (const frog of frogs) if (frog.doing !== 'hides') this.draw(frog, alpha, dt, eye)
  }

  private rehearse(eye: THREE.Vector3): void {
    const { mesh } = this.rehearsal.figure
    mesh.visible = this.pictures++ < REHEARSAL.frames
    mesh.position.set(eye.x, eye.y - REHEARSAL.below, eye.z)
  }

  private draw(frog: Frog, alpha: number, dt: number, eye: THREE.Vector3): void {
    this.direct(frog)
    let shown = this.shown.get(frog.id)
    const isNew = shown === undefined
    if (!shown) {
      shown = this.create(frog.look, frog.self, frog.doing)
      this.shown.set(frog.id, shown)
      moveFrog(shown.figure, frog, shown.time, Infinity)
    }
    const { figure: { mesh }, turn } = shown
    this.touchDown(shown, frog, isNew ? Infinity : dt)
    turn.slerp(this.wanted, ease(TURN, dt))
    mesh.quaternion.copy(turn)
    const { x, y, z, before } = frog
    mesh.position.set(before.x + (x - before.x) * alpha, before.y + (y - before.y) * alpha + shown.lifted, before.z + (z - before.z) * alpha)
    const away = mesh.position.distanceTo(eye)
    mesh.visible = away < FROGS_SEEN_FROM
    this.stir(shown, frog)
    shown.time += dt
    if (!mesh.visible) return
    mesh.scale.setScalar(SIZE[frog.look] * frog.self.size * smoothstep(FROGS_SEEN_FROM, GROWN_AT, away))
    mesh.castShadow = away < SHADOW_UNTIL
    moveFrog(shown.figure, frog, shown.time, dt)
  }

  /**
   * The ground is drawn with fewer points than it has: without this a frog would hover over a bank, or sink into it. Loose
   * leaves would hide it. It sits on them.
   */
  private touchDown(shown: Shown, { doing, x, y, z }: Frog, dt: number): void {
    const { bank } = this
    const sits = doing === 'sits'
    if (sits && (shown.satAt !== y || shown.arrivals !== bank.arrivals)) {
      const floor = drawnHeightAt(bank, x, z)
      const nest = bank.flatten(x, floor, z)
      // The leaves below it are pressed flat already when more of them come into reach, and do not count as a heap any more.
      shown.nest = shown.satAt === y ? Math.max(shown.nest, nest) : nest
      shown.gap = floor + shown.nest - y
      shown.satAt = y
      shown.arrivals = bank.arrivals
    }
    shown.lifted += ((sits ? shown.gap : 0) - shown.lifted) * ease(TOUCH_DOWN, dt)
  }

  /** What the water shows of it. */
  private stir(shown: Shown, { doing, x, z, since, calling }: Frog): void {
    const isNew = shown.doing !== doing
    if (isNew && doing === 'floats' && shown.doing === 'rises') this.bank.addRing(x, z, RINGS.up)
    if (isNew && doing === 'climbs') this.bank.addRing(x, z, RINGS.out)
    // Out of the air it is a splash, which others show.
    if (isNew && doing === 'dives' && shown.doing !== 'leaps') this.bank.addRing(x, z, RINGS.down)
    shown.doing = doing
    const strokes = doing === 'swims' ? Math.floor(since / SWIM.stroke) : 0
    if (strokes > shown.strokes) this.bank.addRing(x, z, RINGS.stroke)
    shown.strokes = strokes
    const isCalling = calling > 0
    if (isCalling && !shown.isCalling && doing === 'floats') this.bank.addRing(x, z, RINGS.call)
    shown.isCalling = isCalling
  }

  /** Writes the rotation of the body into `wanted`: along its way, and on the slope where it sits. */
  private direct({ yaw, pitch, slope }: Frog): void {
    const [ahead, up, right] = this.axes
    const [x, z] = [Math.cos(yaw), -Math.sin(yaw)]
    ahead.set(x, slope.x * x + slope.z * z + Math.tan(pitch), z).normalize()
    up.set(-slope.x, 1, -slope.z)
    right.crossVectors(ahead, up).normalize()
    up.crossVectors(right, ahead)
    this.wanted.setFromRotationMatrix(this.basis.makeBasis(ahead, up, right))
  }

  dispose(): void {
    for (const shown of [this.rehearsal, ...this.shown.values()]) this.remove(shown)
    for (const body of this.bodies.values()) body.dispose()
    this.skin.dispose()
  }
}
