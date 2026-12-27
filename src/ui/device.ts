/** What the player uses at the moment. Texts and the help on the screen follow it. */
export type Device = 'keys' | 'touch' | 'pad'

/** The main way to point is a finger: a phone or a tablet. */
export const isHandheld = (): boolean => matchMedia('(pointer: coarse)').matches

/** iPhones have no full screen for pages; there the game can be put on the home screen instead. */
export const canFillScreen = (): boolean => document.fullscreenEnabled === true

/** Hides the bars of the browser, or brings them back. */
export const toggleFullScreen = async (): Promise<void> => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
  } catch (error) {
    // The browser refused. The game goes on in the window.
    console.warn('Full screen is not possible.', error)
  }
}
