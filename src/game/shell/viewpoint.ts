import * as THREE from 'three'
import { add } from '../../core/math'
import { kickedBody } from '../../player/kickPose'
import type { GameView, Pose } from '../../render/gameView'
import { sightThrough } from '../../sim/fauna/watcher'
import type { ShownName } from '../../ui/nameTags'
import type { FlightPose } from '../flyover/flight'
import { nameTags } from '../nameTags'
import { gazeOf } from '../ownPosture'
import type { Simulation } from '../simulation'

/** The head tilts this much toward the leg that carries the body, radians. */
const ROLL = 0.0022
/** And in a kick. */
const KICK_ROLL = 0.012
const NO_NAMES: readonly ShownName[] = []

/** Where the player looks from, between the last two steps. */
export const poseOf = (sim: Simulation, yaw: number, pitch: number, alpha: number): Pose => {
  const { player, footwork } = sim
  const kick = footwork.swingAt(alpha)
  const kicking = kick && kickedBody(kick, player.feetAt(alpha), yaw)
  const { eye, ...gaze } = gazeOf(sim, yaw, pitch, alpha)
  return { ...gaze, eye: new THREE.Vector3(eye.x, eye.y, eye.z), roll: sim.swayAt(alpha).weight * ROLL + (kicking ? kicking.sign * kicking.onOther * KICK_ROLL : 0) }
}

/** The view of a camera that flies by itself, away from the player. */
export const poseOfCamera = (camera: FlightPose): Pose =>
  ({ eye: new THREE.Vector3(camera.x, camera.y, camera.z), level: camera, yaw: camera.yaw, pitch: camera.pitch, roll: 0, apart: true })

/** The names of the others, where their heads are in this picture. */
export const namesIn = (view: Pick<GameView, 'camera' | 'fogDensity' | 'inPicture'>, { companions, ground }: Simulation, alpha: number): readonly ShownName[] => {
  if (companions.all.length === 0) return NO_NAMES
  const named = companions.all.map((other) => {
    const { feet, eyes } = other.poseAt(alpha)
    return { id: other.id, name: companions.nameOf(other.id), eyes: add(feet, eyes) }
  })
  return nameTags(view.camera.position, named, sightThrough(view.fogDensity), (x, z) => ground.heightAt(x, z)).flatMap(({ id, name, at, strength }) => {
    const place = view.inPicture(at)
    return place ? [{ id, name, ...place, strength }] : []
  })
}
