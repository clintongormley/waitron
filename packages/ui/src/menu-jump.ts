export function scrollSource(element: HTMLElement): Element | Document {
  let ancestor: Element | null = element;
  while (ancestor) {
    const root = ancestor.getRootNode();
    ancestor =
      ancestor.assignedSlot ??
      ancestor.parentElement ??
      (root instanceof ShadowRoot ? root.host : null);
    if (ancestor && /^(auto|scroll)$/.test(getComputedStyle(ancestor).overflowY)) return ancestor;
  }
  return element.ownerDocument;
}

export function jumpToMenuHeading(
  heading: HTMLElement,
  scroller: Element | null | undefined,
  inset: number,
) {
  if (scroller) {
    const top =
      scroller === heading.ownerDocument.scrollingElement
        ? 0
        : scroller.getBoundingClientRect().top;
    scroller.scrollTop += heading.getBoundingClientRect().top - top - inset;
  }
  heading.focus({ preventScroll: true });
}
