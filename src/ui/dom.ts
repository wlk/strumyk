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

export const show = (element: HTMLElement, visible: boolean): void => { element.hidden = !visible }
