import { areaTop, scrollAreaOf } from "../widgets/row-text.js";

/** The narrow menu sheet's scrolling body, while the sheet is up. */
export function sheetBody(root: ParentNode): HTMLElement | undefined {
  const sheet = root.querySelector("[data-menu-sheet]:not([hidden])");
  return sheet?.shadowRoot?.querySelector<HTMLElement>(".body") ?? undefined;
}

/** How far the menu's top sits above the top of what `scroller` shows. */
export function menuAbove(root: ParentNode, scroller: Element): number | undefined {
  const menu = root.querySelector("till-menu-browser");
  return menu === null ? undefined : areaTop(scroller) - menu.getBoundingClientRect().top;
}

/** Narrow, the sheet's body scrolls the menu; side by side, the page does, with the screen's head
 * above the menu. Puts the menu's top `above` over the top of what now scrolls it, or the scroll
 * at its start when the menu's top was below it. Returns whether the sheet scrolls it. */
export function carryBrowsingScroll(
  screen: Element,
  root: ParentNode,
  { above, from }: { above?: number; from: Element },
): boolean {
  const body = sheetBody(root);
  if (body !== undefined) from.scrollTop = 0;
  const scroller = body ?? scrollAreaOf(screen);
  const now = menuAbove(root, scroller);
  if (above !== undefined && now !== undefined)
    scroller.scrollTop = above <= 0 ? 0 : Math.max(0, scroller.scrollTop + above - now);
  return body !== undefined;
}

/** The first element inside `parent` that draws something with height, looking inside one that
 * draws nothing itself: the empty kitchen note, the courses' wrapper (`display: contents`) and the
 * sent orders' wrapper with nothing sent. */
function firstDrawn(parent: Element): Element | undefined {
  for (const child of parent.children) {
    if (child.getBoundingClientRect().height > 0) return child;
    const inner = firstDrawn(child);
    if (inner !== undefined) return inner;
  }
  return undefined;
}

/** Where the dock would cover the order's first row, Order opens with the order's top at the top
 * of the scroll area rather than the screen's. */
export function clearOrderTopOfDock(screen: Element, root: ParentNode): void {
  const dock = root.querySelector("[data-order-dock]");
  const pane = root.querySelector("[data-draft-pane]");
  const firstBox = pane === null ? undefined : firstDrawn(pane);
  if (dock === null || pane === null || firstBox === undefined) return;
  if (firstBox.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top) return;
  const scroller = scrollAreaOf(screen);
  scroller.scrollTop += pane.getBoundingClientRect().top - areaTop(scroller);
}

/** Order opens on the dishes just added: the New order's last row is scrolled clear of the bar
 * stuck at the foot (the dock), as far as the order's top can rise to the top of the scroll area
 * and no further. */
export function revealLastNewRow(screen: Element, root: ParentNode): void {
  const dock = root.querySelector("[data-order-dock]");
  const top = root.querySelector("[data-draft-pane]");
  const baskets = root.querySelectorAll("[data-draft-pane] till-basket");
  const entries = baskets[baskets.length - 1]?.shadowRoot?.querySelectorAll("[part~=entry]");
  const last = entries?.[entries.length - 1];
  if (dock === null || top === null || last === undefined) return;
  const scroller = scrollAreaOf(screen);
  const below = last.getBoundingClientRect().bottom - dock.getBoundingClientRect().top;
  const room = top.getBoundingClientRect().top - areaTop(scroller);
  if (below > 0 && room > 0) scroller.scrollTop += Math.min(below, room);
}
