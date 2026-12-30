import type * as THREE from 'three'
import type { ViewPart } from './parts/studio'

/** Draws the mirror image in the water: without what the stream does not mirror, and with the shadows as they are. Afterwards all is as before, also after an error. */
export class MirrorPass {
  private readonly hidden: readonly THREE.Object3D[]

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly parts: readonly ViewPart[]) {
    this.hidden = parts.flatMap(({ hiddenInMirror }) => hiddenInMirror ?? [])
  }

  draw(act: () => void): void {
    const { renderer: { shadowMap }, parts, hidden } = this
    const [visible, shadows] = [hidden.map((object) => object.visible), shadowMap.needsUpdate]
    for (const object of hidden) object.visible = false
    shadowMap.needsUpdate = false
    for (const part of parts) part.mirrored?.(true)
    try {
      act()
    } finally {
      for (const part of parts) part.mirrored?.(false)
      shadowMap.needsUpdate = shadows
      hidden.forEach((object, n) => { object.visible = visible[n]! })
    }
  }
}
