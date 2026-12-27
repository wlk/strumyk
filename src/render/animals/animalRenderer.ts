import * as THREE from 'three'
import { LOOKS, type Look } from '../../config/fauna'
import { ease } from '../../core/math'
import { createRandom } from '../../core/random'
import { individual, type Individual } from '../../sim/fauna/individual'
import type { Animal } from '../../sim/fauna/route'
import { createCoat, FUR_UNTIL } from './coatShader'
import { MODELS, type Pose } from './models'
import { ownGeometry } from './ownGeometry'
import { Puppet } from './puppet'
import { buildBody, type Joint } from './shells'
import { Trail } from './trail'

/** Beyond this distance shadows of animals are not worth their time, metres. */
const SHADOW_UNTIL = 26
/** How fast bodies turn into a new direction, per second. */
const TURN = 9
/** For the first pictures one body is drawn out of sight: compiling the shader later would stop the picture. */
const REHEARSAL = { look: 'squirrel', frames: 3, below: 40 } as const

interface Shape { readonly geometry: THREE.InstancedBufferGeometry; readonly joints: readonly Joint[] }
interface Shown { readonly puppet: Puppet; readonly pose: Pose; readonly look: Look; readonly turn: THREE.Quaternion; readonly trail: Trail; time: number }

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

  /** All bodies are built at once while the game loads: building one takes longer than a picture may. */
  constructor(private readonly layers: number) {
    this.coat = createCoat(layers)
    this.shapes = new Map(LOOKS.map((look) => {
      const body = MODELS[look].body()
      return [look, { geometry: buildBody(body), joints: body.joints }]
    }))
    this.rehearsal = this.create(REHEARSAL.look, individual(createRandom(1), REHEARSAL.look))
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
      shown = { look, puppet, pose: MODELS[look].actor(this.shapes.get(look)!.joints, self.seed), turn: this.wanted.clone(), trail: new Trail(), time: 0 }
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
    const away = mesh.position.distanceTo(eye)
    puppet.layers = away < FUR_UNTIL * Math.max(1, scale) ? this.layers : 1
    mesh.castShadow = away < SHADOW_UNTIL
    puppet.rest()
    shown.pose(puppet, {
      action: animal.action, speed: animal.speed, travelled: animal.travelled / scale, time: shown.time, seed: self.seed, carriage: self.carriage, toward: this.toward(mesh, eye),
      dt, step: shown.trail.follow(mesh.position, turn), size,
    })
    puppet.settle(dt, MODELS[look].isQuick)
  }

  /** Radians from the direction of the body to the player, to the left. */
  private toward({ position, quaternion }: THREE.Object3D, eye: THREE.Vector3): number {
    const { x, z } = this.toEye.subVectors(eye, position).applyQuaternion(this.back.copy(quaternion).invert())
    return Math.atan2(-z, x)
  }

  /** Writes the rotation of the body into `wanted`: forward along +x, feet away from `up`. */
  private direct({ forward, up }: Animal): void {
    const [x, y, z] = this.axes
    x.set(forward.x, forward.y, forward.z).normalize()
    y.set(up.x, up.y, up.z)
    z.crossVectors(x, y).normalize()
    y.crossVectors(z, x)
    this.wanted.setFromRotationMatrix(this.basis.makeBasis(x, y, z))
  }

  dispose(): void {
    this.rehearsal.dispose()
    for (const { puppet } of this.shown.values()) puppet.dispose()
    for (const { geometry } of this.shapes.values()) geometry.dispose()
    this.coat.dispose()
  }
}
