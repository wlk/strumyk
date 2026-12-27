/**
 * Where the relay for walking together is. Set VITE_ROOMS when building, for example wss://strumyk-rooms.example.workers.dev;
 * without it the published game has no rooms. The development server expects `npm run dev` in `server/`.
 */
export const ROOMS_ADDRESS: string = import.meta.env.VITE_ROOMS ?? (import.meta.env.DEV ? 'ws://localhost:8787' : '')
