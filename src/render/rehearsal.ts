import * as THREE from 'three'
import type { Skins } from './head/skinGeometry'
import { PlayerBody, preparations } from './playerBody'

/** Lets the graphics card build the shaders of something while pictures go on. Done when they are ready to draw with. */
export type Compile = (group: THREE.Object3D) => Promise<unknown>

/** Each material of the spare body is drawn in so many pictures: only every other one has a new mirror image. */
const DRAWN = 2
/** After so many pictures the faces are asked for again if they could not be loaded. */
const ASK_AGAIN = 300

/** Does something in one picture, and tells what has to follow it before everything else. */
type Step = () => readonly Step[]
const last = (work: () => void): Step => () => { work(); return [] }

/**
 * What has to be there before somebody else can be seen: faces, shapes and shaders. All at once they would stop the picture for
 * several tenths of a second when the first one comes. So it is done as soon as others are expected, one step in every picture.
 */
export class Rehearsal {
  private steps: readonly Step[] = [() => this.askForSkins()]
  private skins: Skins | null = null
  /** A body for nobody, drawn as a point. It stays, and keeps the shaders on the graphics card when everybody has left. */
  private spare: PlayerBody | null = null

  /** `group`: where the others will be. Without `compile` the shaders are built when they are drawn for the first time. */
  constructor(private readonly load: () => Promise<Skins>, private readonly group: THREE.Group, private readonly compile?: Compile) {}

  /** Goes on with the next step. As soon as nothing is left to do, it gives the skins that the others are drawn with. */
  step(): Skins | null {
    if (this.steps.length === 0) return this.skins
    const [now, ...later] = this.steps
    this.steps = [...now!(), ...later]
    return null
  }

  /** The faces come over the network. Whoever walks alone never needs them, and does not have to wait for them. */
  private askForSkins(): readonly Step[] {
    let skins: Skins | null = null
    let [hasFailed, pictures] = [false, 0]
    this.load().then((loaded) => { skins = loaded }, (error: unknown) => { console.error(error); hasFailed = true })
    const untilHere: Step = () => {
      if (skins) return this.withSkins(skins)
      return hasFailed && ++pictures > ASK_AGAIN ? this.askForSkins() : [untilHere]
    }
    return [untilHere]
  }

  private withSkins(skins: Skins): readonly Step[] {
    this.skins = skins
    return [...preparations(skins).map(last), () => this.withSpare(skins)]
  }

  /** What to do with the spare body: have its shaders built, then draw one material after the other. */
  private withSpare(skins: Skins): readonly Step[] {
    const { group } = (this.spare = new PlayerBody(skins))
    const meshes = group.children.filter((child) => child instanceof THREE.SkinnedMesh)
    const show = (shown: THREE.Object3D | null): Step => last(() => { for (const mesh of meshes) mesh.visible = mesh === shown })
    show(null)()
    this.group.add(group)

    let isBuilt = !this.compile
    // A shader that cannot be built is reported when it is drawn. Others must not stay unseen for ever because of it.
    this.compile?.(group).catch(() => undefined).finally(() => { isBuilt = true })
    const untilBuilt: Step = () => (isBuilt ? [] : [untilBuilt])
    const firstOfEach = meshes.filter(({ material }, n) => meshes.findIndex((mesh) => mesh.material === material) === n)
    return [untilBuilt, ...firstOfEach.flatMap((mesh) => Array.from({ length: DRAWN }, () => show(mesh))), last(() => { group.visible = false })]
  }

  dispose(): void {
    this.steps = []
    this.skins = null
    if (!this.spare) return
    this.group.remove(this.spare.group)
    this.spare.dispose()
    this.spare = null
  }
}
