/** The development server passes rooms on to a relay of its own, under the address of the page: see tools/devRelay.ts. */
const SAME_ADDRESS = '/'

/**
 * Where the relay for walking together is. Set VITE_ROOMS when building, for example wss://strumyk-rooms.example.workers.dev;
 * without it the published game has no rooms.
 */
export const ROOMS_ADDRESS: string = import.meta.env.VITE_ROOMS ?? (import.meta.env.DEV ? SAME_ADDRESS : '')

/** What a blocker in the browser of a player calls the relay. Empty where rooms go through the page itself. */
export const ROOMS_HOST: string = /^wss?:\/\/([^/]+)/.exec(ROOMS_ADDRESS)?.[1] ?? ''
