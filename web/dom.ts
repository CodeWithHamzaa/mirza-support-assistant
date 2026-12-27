type Child = Node | string | null | undefined | false
type Props = Record<string, string | boolean | ((e: any) => void) | undefined>

/** Builds an element. Text is always added as text, so a message can never become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') el.addEventListener(name.slice(2), value)
    else if (value === true) el.setAttribute(name, '')
    else if (value) el.setAttribute(name, value)
  }
  el.append(...children.filter((c): c is Node | string => Boolean(c)))
  return el
}
export const dollars = (micro: number) => `$${(micro / 1_000_000).toFixed(4)}`
export const rupees = (n: number) => `Rs. ${n.toLocaleString('en-US')}`
