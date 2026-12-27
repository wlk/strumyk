import { isName } from './words'

/** A room to walk in together, and its password if it has one. */
export interface Invitation { readonly room: string; readonly key: string | null }

const KEY = 'key'

/** The room that an address asks for, or null. The password stands after the #: browsers send that part to no server. */
export const invitationIn = (search: string, hash: string): Invitation | null => {
  const room = new URLSearchParams(search).get('room')
  if (!isName(room)) return null
  const key = new URLSearchParams(hash.replace(/^#/, '')).get(KEY)
  return { room, key: isName(key) ? key : null }
}

/** The address of the game with a room in it, or without any. The rest of the address stays. */
export const addressWith = (href: string, invitation: Invitation | null): string => {
  const url = new URL(href)
  url.searchParams.delete('room')
  url.hash = ''
  if (invitation) url.searchParams.set('room', invitation.room)
  if (invitation?.key) url.hash = `${KEY}=${invitation.key}`
  return url.href
}

/** The address to send to somebody else: the room, and none of the sender's own choices. */
export const invitationUrl = (href: string, invitation: Invitation): string => {
  const url = new URL(href)
  url.search = ''
  return addressWith(url.href, invitation)
}

/** Where the relay keeps a room. */
export const roomAddress = (relay: string, room: string): string => `${relay.replace(/\/+$/, '')}/rooms/${room}`
