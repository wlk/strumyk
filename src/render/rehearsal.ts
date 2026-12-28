import * as THREE from 'three'
import type { Clothing } from '../player/clothing'
import type { Skins } from './head/skinGeometry'
import { PlayerBody } from './playerBody'
import { faceSteps, isReady } from './wardrobe'

/** Lets the graphics card build the shaders of something while pictures go on. Done when they are ready to draw with. */
export type Compile = (group: THREE.Object3D) => Promise<unknown>

/** Each material of the spare body is drawn in so many pictures: only every other one has a new mirror image. */
const DRAWN = 2
/** After so many pictures the faces are asked for again if they could not be loaded. */
const ASK_AGAIN = 300

/** Where the work may be interrupted until the next picture, and where it has to be. */
type Pause = 'may' | 'must'

/**
 * What has to be there before somebody else can be seen: faces, shapes and shaders. All at once they would stop the picture for
 * several tenths of a second when the first one comes. So it is done as soon as others are expected, a little in every picture.
 */
export class Rehearsal {
  private readonly work: Generator<Pause, Skins>
  private skins: Skins | null = null
  /** A body for nobody, drawn as a point. It stays, and keeps the shaders on the graphics card when everybody has left. */
  private spare: PlayerBody | null = null
  private unseen = false

  /**
   * `group`: where the others will be. `clothes`: what they may wear in this weather. Without `compile` the shaders are built when
   * they are drawn for the first time.
   */
  constructor(private readonly load: () => Promise<Skins>, private readonly group: THREE.Group, private readonly clothes: readonly Clothing[], private readonly compile?: Compile) {
    this.work = this.prepare()
  }

  /**
   * Call once in every picture. As soon as nothing is left to do, it gives the skins that the others are drawn with.
   * `unseen`: nobody sees how long this picture takes, so as much as possible is done in it.
   */
  step(unseen: boolean): Skins | null {
    this.unseen = unseen
    while (!this.skins) {
      const { done, value } = this.work.next()
      // After an error there is no more work, and no result either: the others stay unseen, but the walk goes on.
      if (done) this.skins = value ?? null
      if (done || value === 'must' || !unseen) break
    }
    return this.skins
  }

  private *prepare(): Generator<Pause, Skins> {
    const skins = yield* this.loaded()
    for (const clothing of this.clothes) while (!isReady(clothing, true, this.unseen)) yield this.unseen ? 'may' : 'must'
    for (const make of faceSteps(skins)) {
      make()
      yield 'may'
    }
    yield* this.drawSpare(skins)
    return skins
  }

  /** The faces come over the network. Whoever walks alone never needs them, and does not have to wait for them. */
  private *loaded(): Generator<Pause, Skins> {
    for (;;) {
      const answer: { skins: Skins | null; hasFailed: boolean } = { skins: null, hasFailed: false }
      this.load().then((skins) => { answer.skins = skins }, (error: unknown) => {
        console.error(error)
        answer.hasFailed = true
      })
      for (let pictures = 0; pictures <= ASK_AGAIN; pictures += Number(answer.hasFailed)) {
        yield 'must'
        if (answer.skins) return answer.skins
      }
    }
  }

  /** Has the shaders of the spare body built, and draws its materials: one after the other where somebody would see the picture stop. */
  private *drawSpare(skins: Skins): Generator<Pause, void> {
    const { group } = (this.spare = new PlayerBody(skins, this.clothes[0]))
    const meshes = group.children.filter((child) => child instanceof THREE.SkinnedMesh)
    const show = (shown: readonly THREE.Object3D[]): void => { for (const mesh of meshes) mesh.visible = shown.includes(mesh) }
    show([])
    this.group.add(group)

    const shaders = { areBuilt: !this.compile }
    // A shader that cannot be built is reported when it is drawn. Others must not stay unseen for ever because of it.
    this.compile?.(group).catch(() => undefined).finally(() => { shaders.areBuilt = true })
    while (!shaders.areBuilt) yield 'must'

    const firstOfEach = meshes.filter(({ material }, n) => meshes.findIndex((mesh) => mesh.material === material) === n)
    for (let drawn = 0; drawn < firstOfEach.length;) {
      const next = this.unseen ? firstOfEach.length : drawn + 1
      show(firstOfEach.slice(drawn, next))
      for (let n = 0; n < DRAWN; n++) yield 'must'
      drawn = next
    }
    group.visible = false
  }

  dispose(): void {
    if (!this.spare) return
    this.group.remove(this.spare.group)
    this.spare.dispose()
    this.spare = null
  }
}
