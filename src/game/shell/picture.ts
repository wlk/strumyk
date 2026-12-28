import type { WebGLRenderer } from 'three'
import type { Quality } from '../../config/settings'
import { STEP } from '../../physics/physicsWorld'
import { GameView, type Pose } from '../../render/gameView'
import { presetOf } from '../../render/quality'
import type { Layout } from '../../world/layout'
import type { Simulation } from '../simulation'

/** Milliseconds to wait for a lost graphics card before saying so. */
const PATIENCE = 5000
const WARM_UP_PICTURES = 3
/** After so many milliseconds more the walk begins, whatever is still missing for the others in the room. */
const WARM_UP_ENDS = 5000

export interface PictureHooks {
  /** The quality that is wanted now. */
  readonly quality: () => Quality
  /** What takes a while, in words, and nothing when it is done. */
  readonly onProgress: (text: string) => void
  /** There is no picture left to walk in. */
  readonly onTrouble: (message: string) => void
}

/** Keeps the view on the graphics card: builds it, and builds it again for another quality or when the card was taken away. */
export class Picture {
  private current: GameView | null = null
  private renderer: WebGLRenderer | null = null
  private scene: { readonly sim: Simulation; readonly layout: Layout } | null = null
  private building = false
  /** The graphics card was taken away, which phones do to pages in the background. */
  private blind = false

  constructor(private readonly canvas: HTMLCanvasElement, private readonly handheld: boolean, private readonly hooks: PictureHooks) {
    addEventListener('resize', () => this.resize())
    // Phones change the space for the page without telling the window, for example when their bars come and go.
    new ResizeObserver(() => this.resize()).observe(canvas)
    document.addEventListener('visibilitychange', () => { if (this.blind && !document.hidden) this.waitForSight() })
    canvas.addEventListener('webglcontextlost', () => {
      this.blind = true
      this.waitForSight()
    })
    // The renderer listens as well and has to go first.
    canvas.addEventListener('webglcontextrestored', () => setTimeout(() => this.regainSight()))
  }

  /** Null while there is none, for example between two qualities. */
  get view(): GameView | null { return this.current }
  /** What can be drawn now. */
  get shown(): GameView | null { return this.building || this.blind ? null : this.current }

  /** The first pictures of a walk take long, because the graphics card gets its programs then, and in a room also what the others are drawn with. Nobody should be walking yet. */
  async begin(sim: Simulation, layout: Layout, pose: () => Pose): Promise<void> {
    this.scene = { sim, layout }
    this.building = true
    try {
      await this.build(sim, layout)
      const draw = async (): Promise<void> => {
        this.current?.render(pose(), 1, STEP)
        await new Promise(requestAnimationFrame)
      }
      for (let i = 0; i < WARM_UP_PICTURES; i++) await draw()
      const end = performance.now() + WARM_UP_ENDS
      while (this.current?.isReady === false && performance.now() < end) await draw()
    } finally {
      this.building = false
    }
  }

  /** Once more from the beginning. */
  async rebuild(): Promise<void> {
    if (!this.scene || this.building) return
    this.building = true
    try {
      this.hooks.onProgress('Changing picture quality…')
      await this.build(this.scene.sim, this.scene.layout)
      this.hooks.onProgress('')
    } catch (error) {
      console.error(error)
      this.hooks.onTrouble('Changing the picture quality failed. Please reload the page.')
    } finally {
      this.building = false
    }
  }

  /** Replaces the view, again if another quality was chosen in the meantime. */
  private async build(sim: Simulation, layout: Layout): Promise<void> {
    let built: Quality | null = null
    while (built !== this.hooks.quality()) {
      built = this.hooks.quality()
      // Nothing may draw or resize the old view once it is freed. The renderer itself is kept.
      this.current?.dispose()
      this.current = null
      const next = await GameView.create(this.canvas, sim, layout, presetOf(built, this.handheld), this.renderer ?? undefined)
      this.renderer = next.renderer
      this.current = next
      this.resize()
    }
  }

  private resize(): void { this.current?.resize(this.canvas.clientWidth, this.canvas.clientHeight) }

  /** Mostly the graphics card comes back at once. In the background it may take as long as it likes. */
  private waitForSight(): void {
    setTimeout(() => {
      if (this.blind && !document.hidden) this.hooks.onTrouble('The phone or computer took the graphics card away from the game. Please reload the page.')
    }, PATIENCE)
  }

  /** Everything on the graphics card is gone: build the picture again. */
  private regainSight(): void {
    this.blind = false
    void this.rebuild()
  }
}
