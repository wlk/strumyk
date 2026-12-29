/**
 * Somebody presses the picture beside an open panel, with the mouse or a finger. Only a press that also began there while the
 * panel was open: a thumb that still walks when the other one opens the settings leaves the screen a moment later, and must not
 * close them again.
 */
export const onPressBeside = (picture: HTMLElement, isOpen: () => boolean, act: () => void): void => {
  let pressing: number | null = null
  picture.addEventListener('pointerdown', ({ pointerId, button }) => { pressing = button === 0 && isOpen() ? pointerId : null })
  picture.addEventListener('pointercancel', () => { pressing = null })
  picture.addEventListener('pointerup', ({ pointerId }) => {
    const isMeant = pointerId === pressing && isOpen()
    pressing = null
    if (isMeant) act()
  })
}
