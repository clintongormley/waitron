/** Every element matching `selector` in `root` and in every shadow root inside it. */
export function drawn(root: ParentNode, selector: string): HTMLElement[] {
  const found = [...root.querySelectorAll<HTMLElement>(selector)];
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...drawn(each.shadowRoot, selector));
  return found;
}
