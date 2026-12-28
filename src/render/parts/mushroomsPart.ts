import { growMushrooms } from '../../world/mushrooms'
import { MushroomsView } from '../mushrooms/mushroomsView'
import type { Frame, Studio, ViewPart } from './studio'

export class MushroomsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly rows
  readonly view: MushroomsView

  constructor({ layout }: Studio) {
    this.view = new MushroomsView(growMushrooms(layout))
    this.objects = this.hiddenInMirror = [this.view.group]
    this.rows = [this.view.row]
  }

  update({ env }: Frame): void { this.view.update(env) }
  dispose(): void { this.view.dispose() }
}
