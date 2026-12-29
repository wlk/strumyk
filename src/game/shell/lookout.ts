import * as THREE from 'three'
import type { Listener } from '../../audio/fromAfar'
import type { GameView, Pose } from '../../render/gameView'
import { SelfPart } from '../../render/parts/selfPart'
import { LookoutCaption } from '../../ui/lookoutCaption'
import { BirdsEye } from '../lookout/birdsEye'
import { SpotSearch, type Lens } from '../lookout/spot'
import { worksAround } from '../lookout/works'
import { gazeOf } from '../ownPosture'
import type { Simulation } from '../simulation'
import { onAnyKey } from './anyKey'

/** The sitter has come to rest: this share of the way down. */
const SEATED = 0.98

const lensOf = ({ fov, aspect }: THREE.PerspectiveCamera): Lens => {
  const up = Math.tan(THREE.MathUtils.degToRad(fov / 2))
  return { up, across: up * aspect }
}

/** The view from above for whoever sits and does nothing, with what is seen of it on the page and what ends it. */
export class Lookout {
  private readonly eyes = new BirdsEye()
  private readonly caption = new LookoutCaption()

  /** `page` carries everything that is written over the picture: only the way back is left of it meanwhile. */
  constructor(private readonly page: HTMLElement) {
    onAnyKey((meant) => (meant ? this.stir() : this.eyes.on))
    // Nobody gets back by moving the mouse, and nobody shall look somewhere else without seeing it.
    addEventListener('mousemove', (event) => { if (this.eyes.on) event.stopPropagation() }, { capture: true })
  }

  get root(): HTMLElement { return this.caption.root }
  /** The camera is up there or on its way. */
  get on(): boolean { return this.eyes.on }
  /** Somebody may be looking at it, without touching anything. */
  get isWatched(): boolean { return this.eyes.isWatched }
  /** 0..1: how far it is from the head of the player, also on its way back. */
  get height(): number { return this.eyes.height }

  /** The player does something. True if that only brings the camera back. */
  stir(): boolean { return this.eyes.stir() }

  /** After every step of the simulation. `playing`: the player could walk. */
  step(sim: Simulation, view: GameView | null, { yaw, pitch }: { readonly yaw: number; readonly pitch: number }, playing: boolean): void {
    const { player, physics, ground } = sim
    const gaze = gazeOf(sim, yaw, pitch)
    const look = (): SpotSearch => new SpotSearch(
      { physics, groundAt: (x, z) => ground.heightAt(x, z) }, { eye: gaze.eye, feet: player.feet, yaw, works: worksAround(sim, player.feet) }, lensOf(view!.camera),
    )
    const sits = !player.isRising && (player.seatAt()?.share ?? 0) > SEATED
    this.eyes.step({ sits, playing: playing && view !== null, ready: view?.get(SelfPart).view.isReady === true, gaze }, look)
    this.page.classList.toggle('watched', this.on)
    this.caption.show(this.on)
  }

  /** The camera, for a player who looks from `pose`: in their head, above them, or on its way. */
  poseOf(pose: Pose, alpha: number): Pose {
    const raised = this.eyes.cameraAt(alpha, pose)
    if (!raised) return pose
    const { camera, share, outside, place: { middle, reach } } = raised
    return { eye: new THREE.Vector3(camera.x, camera.y, camera.z), level: camera, yaw: camera.yaw, pitch: camera.pitch, roll: pose.roll * (1 - share), above: { gaze: pose, outside, share, middle, reach } }
  }

  /** The ears are where the camera is. */
  earsOf(sim: Simulation, listener: Listener): Listener { return this.eyes.cameraAt(1, gazeOf(sim, listener.yaw, 0))?.camera ?? listener }
}
