/** The elements set to scroll that `element` is inside, across shadow roots, nearest first, up to
 * the first it scrolls inside; where it scrolls inside none, they end with null for the page. */
export function scrollersOf(element: Element): (HTMLElement | null)[] {
  const up = (at: Element): Element | null =>
    at.assignedSlot ?? at.parentElement ?? (at.parentNode as ShadowRoot | null)?.host ?? null;
  const found: (HTMLElement | null)[] = [];
  for (let at = up(element); at !== null; at = up(at)) {
    if (at === document.documentElement || at === document.body) break;
    if (!/(auto|scroll)/.test(getComputedStyle(at).overflowY)) continue;
    found.push(at as HTMLElement);
    if (at.scrollHeight > at.clientHeight) return found;
  }
  return [...found, null];
}

/** How far `scroller`'s content and end padding reach, read while its own height is held at none,
 * so space below content that fits it does not count. */
export function contentEnd(scroller: HTMLElement): number {
  return measuredWith(
    scroller,
    { "min-height": "0px", "max-height": "0px" },
    () => scroller.scrollHeight,
  );
}

/** What `read` returns while `element` has `declarations`, its own inline ones put back after. */
export function measuredWith<T>(
  element: HTMLElement,
  declarations: Record<string, string>,
  read: () => T,
): T {
  const { style } = element;
  const own = Object.keys(declarations).map(
    (name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)] as const,
  );
  for (const [name, value] of Object.entries(declarations))
    style.setProperty(name, value, "important");
  const result = read();
  for (const [name, value, priority] of own) style.setProperty(name, value, priority);
  return result;
}

export function revealRefusal(rows: HTMLElement, added: Iterable<Node>): void {
  for (const line of added) {
    if (!(line instanceof Element && line.matches(".form-message[data-error]"))) continue;
    const box = line.getBoundingClientRect();
    const view = rows.getBoundingClientRect();
    const bottom = view.bottom - parseFloat(getComputedStyle(rows).paddingBottom);
    if (box.bottom > bottom) rows.scrollTop += Math.ceil(box.bottom - bottom);
    else if (box.top < view.top) rows.scrollTop -= Math.ceil(view.top - box.top);
  }
}
