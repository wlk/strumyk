import * as THREE from 'three'
import { LOOKS, type Look } from '../../config/fauna'
import { ease } from '../../core/math'
import { createRandom } from '../../core/random'
import { individual, type Individual } from '../../sim/fauna/individual'
import type { Animal } from '../../sim/fauna/route'
import { createCoat, FUR_UNTIL } from './coatShader'
import type { Floor } from './footing'
import { MODELS, type Pose } from './models'
import { ownGeometry } from './ownGeometry'
import { Puppet } from './puppet'
import { buildBody, type Joint } from './shells'
import { Trail } from './trail'

/** Beyond this distance shadows of animals are not worth their time, metres. */
const SHADOW_UNTIL = 26
/** How fast bodies turn into a new direction, per second. */
const TURN = 9
/** In the air a body points where it flies, up and down as well. Everybody else is carried by legs, which make up for a slope. */
const AIRBORNE: ReadonlySet<Animal['action']> = new Set(['fly', 'glide'])
/** Those hold on to something else than the ground. */
const HOLDING: ReadonlySet<Animal['action']> = new Set([...AIRBORNE, 'climb', 'cling', 'swim', 'float'])
/**
 * Ways are planned with fewer points than the ground has: whoever is this close to the ground stands on it, metres. Further away it is on something
 * else, such as a log. `change`: from one to the other, per second. But whoever lets go of the ground does so at once: a squirrel that has leapt
 * onto a trunk would be pulled down after it, and into the bark.
 */
const GROUNDED = { within: 0.3, change: 9 } as const
/** For the first pictures one body is drawn out of sight: compiling the shader later would stop the picture. */
const REHEARSAL = { look: 'squirrel', frames: 3, below: 40 } as const

interface Shape { readonly geometry: THREE.InstancedBufferGeometry; readonly joints: readonly Joint[] }
interface Shown {
  readonly puppet: Puppet
  readonly pose: Pose
  readonly look: Look
  readonly turn: THREE.Quaternion
  readonly trail: Trail
  time: number
  /** Whether its feet are on the ground, 0..1. */
  grounded: number
}

/** Draws whoever is around at the moment. */
export class AnimalRenderer {
  readonly group = new THREE.Group()
  private readonly coat: THREE.MeshStandardMaterial
  private readonly shapes: ReadonlyMap<Look, Shape>
  private readonly shown = new Map<number, Shown>()
  private readonly rehearsal: Puppet
  private frame = 0
  private readonly basis = new THREE.Matrix4()
  private readonly axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const
  private readonly wanted = new THREE.Quaternion()
  private readonly back = new THREE.Quaternion()
  private readonly toEye = new THREE.Vector3()
  private readonly size: [long: number, tall: number, wide: number] = [1, 1, 1]
  /** The body that is posed at the moment: where it is, where it looks, and whether it is on the ground. */
  private readonly at = new THREE.Vector3()
  private readonly nose = new THREE.Vector2()
  private grounded = 0
  private readonly floor: Floor = (ahead, right) => {
    const { at, nose, size, grounded } = this
    if (grounded === 0) return 0
    const [along, aside] = [ahead * size[0], right * size[2]]
    return (grounded * (this.heightAt(at.x + nose.x * along - nose.y * aside, at.z + nose.y * along + nose.x * aside) - at.y)) / size[1]
  }

  /**
   * All bodies are built at once while the game loads: building one takes longer than a picture may.
   * `heightAt`: of the ground as it is drawn.
   */
  constructor(private readonly layers: number, private readonly heightAt: (x: number, z: number) => number) {
    this.coat = createCoat(layers)
    this.shapes = new Map(LOOKS.map((look) => {
      const body = MODELS[look].body()
      return [look, { geometry: buildBody(body), joints: body.joints }]
    }))
    this.rehearsal = this.create(REHEARSAL.look, individual(createRandom(1), REHEARSAL.look))
    this.rehearsal.mesh.frustumCulled = false
    this.group.add(this.rehearsal.mesh)
  }

  private create(look: Look, self: Individual): Puppet {
    const { geometry, joints } = this.shapes.get(look)!
    const { sizes = {} } = MODELS[look]
    const own = { head: self.head, earRight: self.ears, earLeft: self.ears, tail: self.tail, tail1: self.tail, crown: self.antlers }
    const all = Object.fromEntries([...Object.entries(sizes), ...Object.entries(own)].map(([joint, size]) => [joint, size * (joint in own ? sizes[joint] ?? 1 : 1)]))
    return new Puppet(ownGeometry(geometry, self), this.coat, joints, all)
  }

  update(animals: readonly Animal[], alpha: number, dt: number, eye: THREE.Vector3): void {
    this.rehearse(eye)
    const here = new Set(animals.map(({ id }) => id))
    for (const [id, { puppet }] of this.shown) if (!here.has(id)) {
      this.group.remove(puppet.mesh)
      puppet.dispose()
      this.shown.delete(id)
    }
    for (const animal of animals) this.draw(animal, alpha, dt, eye)
  }

  private rehearse(eye: THREE.Vector3): void {
    this.frame++
    const { mesh } = this.rehearsal
    mesh.visible = this.frame <= REHEARSAL.frames
    mesh.position.set(eye.x, eye.y - REHEARSAL.below, eye.z)
  }

  private draw(animal: Animal, alpha: number, dt: number, eye: THREE.Vector3): void {
    const { id, look, position, before, scale, self } = animal
    let shown = this.shown.get(id)
    this.direct(animal)
    if (!shown) {
      const puppet = this.create(look, self)
      shown = { look, puppet, pose: MODELS[look].actor(this.shapes.get(look)!.joints, self.seed), turn: this.wanted.clone(), trail: new Trail(), time: 0, grounded: NaN }
      this.shown.set(id, shown)
      this.group.add(puppet.mesh)
    }
    const { puppet, turn } = shown
    const { mesh } = puppet
    const { size } = this
    shown.time += dt * self.tempo
    turn.slerp(this.wanted, ease(TURN, dt))
    mesh.quaternion.copy(turn)
    mesh.position.set(before.x + (position.x - before.x) * alpha, before.y + (position.y - before.y) * alpha, before.z + (position.z - before.z) * alpha)
    size[0] = scale * self.long
    size[1] = scale * self.tall
    size[2] = scale * self.wide
    mesh.scale.set(size[0], size[1], size[2])
    this.stand(animal, shown, dt)
    const away = mesh.position.distanceTo(eye)
    puppet.layers = away < FUR_UNTIL * Math.max(1, scale) ? this.layers : 1
    mesh.castShadow = away < SHADOW_UNTIL
    puppet.rest()
    shown.pose(puppet, {
      action: animal.action, tracks: animal.tracks, speed: animal.speed, travelled: animal.travelled / scale, time: shown.time, seed: self.seed, carriage: self.carriage, toward: this.toward(mesh, eye),
      dt, step: shown.trail.follow(mesh.position, turn), size, floor: this.floor,
    })
    puppet.settle(dt, MODELS[look].isQuick)
  }

  /** Finds out what is below its feet. */
  private stand({ action }: Animal, shown: Shown, dt: number): void {
    const { at, nose } = this
    const { mesh } = shown.puppet
    at.copy(mesh.position)
    this.back.copy(mesh.quaternion)
    const ahead = this.toEye.set(1, 0, 0).applyQuaternion(this.back)
    nose.set(ahead.x, ahead.z).normalize()
    const isHolding = HOLDING.has(action)
    const wanted = !isHolding && Math.abs(this.heightAt(at.x, at.z) - at.y) < GROUNDED.within ? 1 : 0
    shown.grounded = isHolding || Number.isNaN(shown.grounded) ? wanted : shown.grounded + (wanted - shown.grounded) * ease(GROUNDED.change, dt)
    if (Math.abs(shown.grounded - wanted) < 1e-3) shown.grounded = wanted
    this.grounded = shown.grounded
  }

  /** Radians from the direction of the body to the player, to the left. */
  private toward({ position, quaternion }: THREE.Object3D, eye: THREE.Vector3): number {
    const { x, z } = this.toEye.subVectors(eye, position).applyQuaternion(this.back.copy(quaternion).invert())
    return Math.atan2(-z, x)
  }

  /** Writes the rotation of the body into `wanted`: forward along +x, feet away from `up`. Upright on its feet, however steep the way is, and along the way in the air. */
  private direct({ action, forward, up }: Animal): void {
    const [x, y, z] = this.axes
    x.set(forward.x, forward.y, forward.z).normalize()
    y.set(up.x, up.y, up.z)
    z.crossVectors(x, y).normalize()
    if (AIRBORNE.has(action)) y.crossVectors(z, x)
    else x.crossVectors(y, z)
    this.wanted.setFromRotationMatrix(this.basis.makeBasis(x, y, z))
  }

  dispose(): void {
    this.rehearsal.dispose()
    for (const { puppet } of this.shown.values()) puppet.dispose()
    for (const { geometry } of this.shapes.values()) geometry.dispose()
    this.coat.dispose()
  }
}
