import { InHand, type PadKind, type PadState } from '../player/pad'
import { readStandard } from '../player/standardPad'
import { hidOf, SteamLink, type SteamState } from './steamLink'

export interface ControllerCallbacks {
  readonly onSteam: (state: SteamState | 'refused') => void
  /** Somebody presses buttons on a controller that this browser does not know. */
  readonly onUnknown: () => void
}

const NONE: readonly PadState[] = []
const NOBODY: readonly (Gamepad | null)[] = []

/** The only place that asks the browser for controllers. What their buttons do is decided in `player/padControls.ts`. */
export class Controllers {
  private readonly steam: SteamLink | null
  /** Controllers that the player has been told about. */
  private readonly strangers = new Set<string>()
  private forbidden = false
  private readonly inHand = new InHand()

  constructor(private readonly callbacks: ControllerCallbacks) {
    const hid = hidOf(navigator)
    this.steam = hid && new SteamLink(hid, callbacks.onSteam)
    if (!this.steam) return
    const update = (): void => this.steam?.hold(this.inUse)
    for (const type of ['focus', 'blur', 'pageshow'] as const) addEventListener(type, update)
    document.addEventListener('visibilitychange', update)
    addEventListener('pagehide', () => this.steam?.hold(false))
    update()
    this.steam.start().catch((error: unknown) => console.warn('Steam Controllers cannot be looked for.', error))
  }

  /** The browser can talk to a Steam Controller. */
  get knowsSteam(): boolean { return this.steam !== null }
  /** The controller that is there, or the one that was used last. Null without any. Browsers only tell of most of them after a button was pressed. */
  get kind(): PadKind | null { return this.inHand.kind }

  /** Lets the player choose their Steam Controller. Browsers want a click or a key for that, and not all take the button of another controller for one. */
  connectSteam(): void {
    this.steam?.ask().catch((error: unknown) => {
      console.warn('The Steam Controller could not be chosen.', error)
      this.callbacks.onSteam('refused')
    })
  }

  /** All controllers as they are now, `seconds` after the last time. */
  read(seconds: number): readonly PadState[] {
    // Another window may be playing something else with the same controller.
    if (!this.inUse) return NONE
    const steam = this.steam?.read(seconds) ?? NONE
    const others = this.readPlugged()
    this.inHand.see(steam, others, seconds)
    return others.length === 0 ? steam : [...steam, ...others]
  }

  private get inUse(): boolean { return !document.hidden && document.hasFocus() }

  /** Those that the browser lists, as far as it knows their buttons. */
  private readPlugged(): readonly PadState[] {
    const plugged = this.plugged()
    // Most players have no controller: nothing is created for them in every picture.
    if (!plugged.some((pad) => pad?.connected)) return NONE
    return plugged.flatMap((pad) => {
      if (!pad?.connected) return []
      if (pad.mapping === 'standard') return [readStandard(pad)]
      if (pad.buttons.some(({ pressed }) => pressed)) this.meet(pad.id)
      return []
    })
  }

  private plugged(): readonly (Gamepad | null)[] {
    if (this.forbidden) return NOBODY
    try {
      return navigator.getGamepads()
    } catch (error) {
      // Missing on pages without encryption, such as the development server seen from a phone, or not allowed inside of another page.
      console.warn('This page may not use controllers.', error)
      this.forbidden = true
      return NOBODY
    }
  }

  private meet(id: string): void {
    if (this.strangers.has(id)) return
    this.strangers.add(id)
    this.callbacks.onUnknown()
  }
}
