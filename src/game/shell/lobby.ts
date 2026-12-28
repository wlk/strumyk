import { ROOMS_ADDRESS } from '../../config/rooms'
import type { Climate } from '../../config/settings'
import { BUILD } from '../../config/version'
import { addressWith, invitationIn, type Invitation } from '../../net/invitation'
import { openWire } from '../../net/room'
import { Rooms, type RoomEvent, type RoomState } from '../rooms'
import type { ClimateTurn } from '../shared/sharedWorld'
import type { Simulation } from '../simulation'
import type { WalkShelf } from '../walkShelf'

export interface LobbyHooks {
  readonly climate: () => Climate
  readonly onClimate: (climate: Climate, turn: ClimateTurn) => void
  /** `url` brings others into the room. */
  readonly onChange: (state: RoomState, url: string | null) => void
  readonly onEvent: (event: RoomEvent) => void
}

/** Whoever enters another room starts anew there: the page is loaded again with the room in its address. */
export const visit = (invitation: Invitation): void => {
  const address = addressWith(location.href, invitation)
  // After a failure the address still names the room: the same one again would load nothing.
  if (address === location.href) location.reload()
  else location.assign(address)
}

/** Rooms, with the address of the page and the saved walk that go with them. Only where a relay is known. */
export class Lobby {
  readonly rooms: Rooms

  constructor(sim: Simulation, private readonly shelf: WalkShelf, private readonly hooks: LobbyHooks) {
    this.rooms = new Rooms(sim, ROOMS_ADDRESS, BUILD, {
      open: openWire, climate: hooks.climate, onClimate: hooks.onClimate, onChange: (state) => this.show(state), onEvent: hooks.onEvent,
      // From here on the walk is no longer that of the room: coming back there must not write over what was done alone.
      onApart: () => shelf.walkIn(null),
    })
    hooks.onChange(this.rooms.state, null)
    // An address that differs only behind the # does not load the page again by itself: the password of a room stands there.
    addEventListener('hashchange', () => {
      if (this.rooms.state.status === 'alone' && invitationIn(location.search, location.hash)?.key) location.reload()
    })
  }

  private show(state: RoomState): void {
    this.hooks.onChange(state, this.rooms.invitation(location.href))
    const together = state.status === 'together'
    // After a failure everything stays as it is, for another try: loading the page again leads back to the room.
    const alone = state.status === 'alone' && !state.problem
    if (!together && !alone) return
    // The address of the page names the room, so that loading it again leads back there.
    const address = addressWith(location.href, together ? this.rooms.asInvitation : null)
    if (address !== location.href) history.replaceState(history.state, '', address)
    // The saved walk is that of the room while the player is in it.
    this.shelf.walkIn(together ? state.name : null)
  }
}
