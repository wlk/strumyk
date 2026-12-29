type Child = Node | string

/** Small helper to build elements without markup strings. */
export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K, attributes: Readonly<Record<string, string>> = {}, ...children: readonly Child[]
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  element.append(...children)
  return element
}

/** The same for drawings. */
export const svg = <K extends keyof SVGElementTagNameMap>(
  tag: K, attributes: Readonly<Record<string, string | number>> = {}, ...children: readonly Child[]
): SVGElementTagNameMap[K] => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  element.append(...children)
  return element
}

/**
 * Reacts to a tap or click on the element. Browsers make clicks only from the first finger on the screen, but buttons
 * must also work for the right thumb while the left one walks.
 */
export const onTap = (element: HTMLElement, act: (target: EventTarget | null) => void): void => {
  element.addEventListener('touchend', (event) => {
    event.preventDefault() // no click on top of it, which could hit the panel that has just opened
    act(event.target)
  })
  element.addEventListener('click', ({ target }) => act(target))
}

export const show = (element: HTMLElement, visible: boolean): void => { element.hidden = !visible }
export const isShown = (element: HTMLElement): boolean => !element.hidden
/** Opens a panel. Enter, the arrows and a controller begin with `first`. */
export const openPanel = (panel: HTMLElement, first?: HTMLElement): void => {
  show(panel, true)
  // It may have been left further down.
  panel.scrollTop = 0
  first?.focus({ preventScroll: true })
}
/** Closes it, and nothing in it keeps the focus: keys belong to the walk again. */
export const closePanel = (panel: HTMLElement): void => {
  const { activeElement } = document
  if (activeElement instanceof HTMLElement && panel.contains(activeElement)) activeElement.blur()
  show(panel, false)
}
