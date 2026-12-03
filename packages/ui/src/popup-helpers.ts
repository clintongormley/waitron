import { scrollAncestors } from "./reorder-table.js";

export function popupIndex(key: string, current: number, count: number): number | undefined {
  const last = count - 1;
  const at = Math.min(current, last);
  switch (key) {
    case "ArrowDown":
      return count === 0 ? -1 : (at + 1) % count;
    case "ArrowUp":
      return at <= 0 ? last : at - 1;
    case "Home":
      return count > 0 ? 0 : -1;
    case "End":
      return last;
    default:
      return undefined;
  }
}

const VIEWPORT_MARGIN = 8;

interface PopupPlacementOptions {
  gap?: number;
  inline?: {
    anchor: { left: number; right: number };
    width: number;
    viewportWidth: number;
    alignRight?: boolean;
    centered?: boolean;
    leftMargin?: number;
  };
}

export function popupPlacement(
  anchor: { top: number; bottom: number },
  height: number,
  viewportHeight: number,
  mode: "below" | "above",
  { gap = 0, inline }: PopupPlacementOptions = {},
): { top: number; maxHeight: number; left?: number; bottom?: number } {
  const viewportBottom = viewportHeight - VIEWPORT_MARGIN;
  const belowTop = Math.max(VIEWPORT_MARGIN, Math.min(viewportBottom, anchor.bottom + gap));
  const aboveBottom = Math.max(VIEWPORT_MARGIN, Math.min(viewportBottom, anchor.top - gap));
  const below = Math.max(0, viewportBottom - belowTop);
  const above = aboveBottom - VIEWPORT_MARGIN;
  const opensAbove = mode === "above" && height > below && above > below;
  const placement = opensAbove
    ? { top: Math.max(VIEWPORT_MARGIN, aboveBottom - height), maxHeight: above }
    : { top: belowTop, maxHeight: below };
  if (!inline) return placement;
  const wanted = inline.centered
    ? (inline.anchor.left + inline.anchor.right - inline.width) / 2
    : inline.alignRight
      ? inline.anchor.right - inline.width
      : inline.anchor.left;
  const left = Math.max(
    inline.leftMargin ?? VIEWPORT_MARGIN,
    Math.min(wanted, inline.viewportWidth - inline.width - VIEWPORT_MARGIN),
  );
  return opensAbove
    ? { ...placement, left, bottom: viewportHeight - aboveBottom }
    : { ...placement, left };
}

export function setPopupPosition(
  popup: HTMLElement,
  { top, left }: { top: number; left?: number },
): void {
  popup.style.top = `${top}px`;
  if (left !== undefined) popup.style.left = `${left}px`;
}

/** Filtering an open combobox keeps the list on the side where its choices appeared. */
export function positionComboboxPopup(
  popup: HTMLElement,
  anchor: DOMRect,
  bounds: { top: number; bottom: number },
  above: boolean,
  previousTop?: number,
): void {
  const { height, width } = popup.getBoundingClientRect();
  const { left } = popupPlacement(anchor, height, innerHeight, "below", {
    inline: { anchor, width, viewportWidth: innerWidth, leftMargin: 0 },
  });
  const top = above
    ? Math.max(bounds.top + VIEWPORT_MARGIN, Math.min(previousTop ?? Infinity, anchor.top - height))
    : previousTop === undefined
      ? anchor.bottom
      : Math.min(previousTop, bounds.bottom - height - VIEWPORT_MARGIN);
  setPopupPosition(popup, { top, left });
}

export function positionTooltip(anchor: HTMLElement, popup: HTMLElement, gap: number): void {
  const field = anchor.getBoundingClientRect();
  const { height, width } = popup.getBoundingClientRect();
  const placement = popupPlacement(field, height, innerHeight, "above", {
    gap,
    inline: {
      anchor: field,
      width,
      viewportWidth: document.documentElement.clientWidth,
      centered: true,
    },
  });
  const bottomLimit = Math.max(VIEWPORT_MARGIN, innerHeight - height - VIEWPORT_MARGIN);
  setPopupPosition(popup, {
    ...placement,
    top: height > placement.maxHeight ? bottomLimit : placement.top,
  });
}

/** Track the flattened tree so a scroll in a shadow root can move the same pop-up as page scroll. */
export function watchPopupAnchor(
  anchor: HTMLElement,
  reposition: () => void,
  dismiss: () => void,
): () => void {
  const targets = scrollAncestors(anchor);
  const onScroll = (event: Event): void => {
    const root = document.documentElement;
    const scroller = event.currentTarget;
    const { top, bottom, left, right } = anchor.getBoundingClientRect();
    let bounds = { top: 0, bottom: root.clientHeight, left: 0, right: root.clientWidth };
    if (scroller instanceof Element && scroller !== root && scroller !== document.body) {
      const box = scroller.getBoundingClientRect();
      const y = box.top + scroller.clientTop;
      const x = box.left + scroller.clientLeft;
      bounds = {
        top: Math.max(bounds.top, y),
        bottom: Math.min(bounds.bottom, y + scroller.clientHeight),
        left: Math.max(bounds.left, x),
        right: Math.min(bounds.right, x + scroller.clientWidth),
      };
    }
    if (
      bottom <= bounds.top ||
      top >= bounds.bottom ||
      right <= bounds.left ||
      left >= bounds.right
    )
      dismiss();
    else reposition();
  };
  for (const target of targets) target.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    for (const target of targets) target.removeEventListener("scroll", onScroll);
  };
}

export function dismissPickerPopup(popup: HTMLElement, trigger: HTMLElement): void {
  const root = popup.getRootNode() as ShadowRoot;
  const restoreFocus = popup.contains(root.activeElement);
  popup.hidePopover();
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

const ROWS = ".group-heading, [role=option]";

/** When neither side of `field` has room inside `bounds` for the list's first three rows, scrolls
 * `box`, within its own content, to whichever end leaves the larger side: the field at the box's
 * top, or at its foot. */
export function scrollForThreeRows(
  box: HTMLElement | null,
  list: HTMLElement,
  field: DOMRect,
  bounds: { top: number; bottom: number },
  natural: DOMRect,
): void {
  const rows = list.querySelectorAll(ROWS);
  const third = rows[Math.min(2, rows.length - 1)];
  if (!box || !third) return;
  const want = Math.min(
    natural.height,
    third.getBoundingClientRect().bottom - natural.top + list.scrollTop,
  );
  const above = field.top - bounds.top - 8;
  const below = bounds.bottom - field.bottom - 8;
  if (Math.max(above, below) >= want) return;
  const down = Math.min(
    box.scrollHeight - box.clientHeight - box.scrollTop,
    field.top - bounds.top,
  );
  const up = Math.min(box.scrollTop, bounds.bottom - field.bottom);
  box.scrollTop += below + down >= above + up ? down : -up;
}

/** A height of at most `room` for `list` whose bottom edge cuts a row between a quarter and three
 * quarters of the way down, so the list reads as going on. */
export function cutThroughRow(list: HTMLElement, room: number): number {
  const top = list.getBoundingClientRect().top - list.scrollTop;
  let previous: { start: number; height: number } | null = null;
  for (const row of list.querySelectorAll(ROWS)) {
    const { top: rowTop, height } = row.getBoundingClientRect();
    const start = rowTop - top;
    if (start + height > room) {
      if (start + height / 4 <= room) return Math.min(room, start + (height * 3) / 4);
      return previous ? previous.start + (previous.height * 3) / 4 : room;
    }
    previous = { start, height };
  }
  return room;
}

export function scrollingBox(element: HTMLElement): HTMLElement | null {
  let node: Node | null = element.assignedSlot ?? element.parentNode;
  while (node) {
    if (node instanceof ShadowRoot) {
      node = node.host;
      continue;
    }
    if (node instanceof HTMLElement && /^(auto|scroll)$/.test(getComputedStyle(node).overflowY))
      return node;
    node = (node as Element).assignedSlot ?? node.parentNode;
  }
  return null;
}
