/** Filled in by vite.config.ts: ISO time of the production build, empty in development and in tests. */
declare const __BUILD_TIME__: string

/** Date and time of the build as the player's clock shows it. */
export const versionText = (builtAt: string, timeZone?: string): string => {
  const time = new Date(builtAt)
  if (Number.isNaN(time.getTime())) return 'Development version'
  const text = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', timeZone,
  }).format(time)
  return `Version of ${text}`
}

export const VERSION = versionText(__BUILD_TIME__)

/** Players in one room need the same forest: builds are told apart by this. */
export const BUILD = __BUILD_TIME__ || 'development'
