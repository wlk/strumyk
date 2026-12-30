import type { WebGLRenderer } from 'three'
import type { Quality } from '../../config/settings'
import { STEP } from '../../physics/physicsWorld'
import { GameView, type Pose } from '../../render/gameView'
import { presetOf, type QualityPreset } from '../../render/quality'
import { orderTextures, type TextureOrder } from '../../render/textures'
import type { Layout } from '../../world/layout'
import type { Simulation } from '../simulation'
import { warmUp } from './warmUp'

/** Milliseconds to wait for a lost graphics card before saying so. */
const PATIENCE = 5000

export interface PictureHooks {
  /** The quality that is wanted now. */
  readonly quality: () => Quality
  /** What takes a while, in words, and nothing when it is done. */
  readonly onProgress: (text: string) => void
  /** There is no picture left to walk in. */
  readonly onTrouble: (message: string) => void
}

const fits = ({ sizes }: TextureOrder, { textureSize, reliefSize }: QualityPreset): boolean => sizes.textureSize === textureSize && sizes.reliefSize === reliefSize

/** Keeps the view on the graphics card: builds it, and builds it again for another quality or when the card was taken away. */
export class Picture {
  private current: GameView | null = null
  private renderer: WebGLRenderer | null = null
  private scene: { readonly sim: Simulation; readonly layout: Layout } | null = null
  private building = false
  /** The graphics card was taken away, which phones do to pages in the background. */
  private blind = false
  /** It has come back since the building began, without anything that was on it. */
  private isEmptied = false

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

  /**
   * The first pictures of a walk take long, because the graphics card gets its programs then, and in a room also what the others are drawn with.
   * Nobody should be walking yet. `textures`: on their way since the page was opened.
   */
  async begin(sim: Simulation, layout: Layout, pose: () => Pose, textures: TextureOrder): Promise<void> {
    this.scene = { sim, layout }
    const draw = async (): Promise<void> => {
      if (!this.isEmptied) this.current?.render(pose(), 1, STEP, true)
      await new Promise(requestAnimationFrame)
    }
    await this.make(async () => {
      await this.build(sim, layout, textures)
      await warmUp(draw, () => this.isEmptied || this.current?.isReady !== false)
    })
  }

  /** Once more from the beginning. */
  async rebuild(): Promise<void> {
    if (!this.scene || this.building) return
    const { sim, layout } = this.scene
    try {
      this.hooks.onProgress('Changing picture quality…')
      await this.make(() => this.build(sim, layout))
      this.hooks.onProgress('')
    } catch (error) {
      console.error(error)
      this.hooks.onTrouble('Changing the picture quality failed. Please reload the page.')
    }
  }

  /** Nothing is shown meanwhile. If the graphics card goes and comes back before the work is done, all of it is done again. */
  private async make(work: () => Promise<void>): Promise<void> {
    this.building = true
    try {
      do {
        this.isEmptied = false
        await work()
      } while (this.isEmptied)
    } finally {
      this.building = false
    }
  }

  /** Replaces the view, again if another quality was chosen in the meantime. `ahead`: textures that are on their way already, and may fit. */
  private async build(sim: Simulation, layout: Layout, ahead: TextureOrder | null = null): Promise<void> {
    let [built, coming]: [Quality | null, TextureOrder | null] = [null, ahead]
    while (built !== this.hooks.quality()) {
      built = this.hooks.quality()
      // Nothing may draw or resize the old view once it is freed. The renderer itself is kept.
      this.current?.dispose()
      this.current = null
      const preset = presetOf(built, this.handheld)
      const textures = coming && fits(coming, preset) ? coming : orderTextures(preset)
      coming = null
      const next = await GameView.create(this.canvas, sim, layout, preset, textures, this.renderer ?? undefined)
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

  /** Everything on the graphics card is gone: build the picture again. Whoever is building already begins again. */
  private regainSight(): void {
    this.blind = false
    this.isEmptied = true
    void this.rebuild()
  }
}
