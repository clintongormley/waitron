import { scrollAncestors } from "./reorder-table.js";

export function popupIndex(
  key: string,
  current: number,
  count: number,
  orientation: "vertical" | "horizontal" = "vertical",
): number | undefined {
  const last = count - 1;
  const at = Math.min(current, last);
  const vertical = orientation === "vertical";
  const forward = vertical ? "ArrowDown" : "ArrowRight";
  const backward = vertical ? "ArrowUp" : "ArrowLeft";
  switch (key) {
    case forward:
      return count === 0 ? -1 : (at + 1) % count;
    case backward:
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
  blockMargin?: number;
  topBoundary?: number;
  point?: { x: number; y: number };
  trySide?: boolean;
  inline?: {
    anchor: { left: number; right: number };
    width: number;
    viewportWidth: number;
    alignRight?: boolean;
    centered?: boolean;
    leftMargin?: number;
    rtl?: boolean;
  };
}

export function popupPlacement(
  anchor: { top: number; bottom: number },
  height: number,
  viewportHeight: number,
  mode: "below" | "above" | "right" | "side",
  {
    gap = 0,
    blockMargin = VIEWPORT_MARGIN,
    topBoundary,
    point,
    trySide,
    inline,
  }: PopupPlacementOptions = {},
): { top: number; maxHeight: number; left?: number; bottom?: number } {
  const viewportBottom = viewportHeight - blockMargin;
  const viewportTop = Math.min(viewportBottom, Math.max(blockMargin, topBoundary ?? blockMargin));
  const belowTop = Math.max(
    viewportTop,
    Math.min(viewportBottom, (point ? anchor.top + point.y : anchor.bottom) + gap),
  );
  const aboveBottom = Math.max(
    viewportTop,
    Math.min(viewportBottom, anchor.top + (point?.y ?? 0) - gap),
  );
  const below = viewportBottom - belowTop;
  const above = aboveBottom - viewportTop;
  if (
    inline &&
    (mode === "right" || mode === "side" || (trySide && height > Math.max(above, below)))
  ) {
    const minLeft = inline.leftMargin ?? VIEWPORT_MARGIN;
    const maxLeft = inline.viewportWidth - inline.width - VIEWPORT_MARGIN;
    const right = inline.anchor.right + gap;
    const left = inline.anchor.left - inline.width - gap;
    const end = right <= maxLeft ? right : undefined;
    const start = left >= minLeft ? left : undefined;
    const wanted = inline.rtl ? (start ?? end) : (end ?? start);
    if (mode === "right" || wanted !== undefined) {
      return {
        top: Math.max(viewportTop, Math.min(anchor.top, viewportBottom - height)),
        left: Math.max(minLeft, Math.min(wanted ?? right, maxLeft)),
        maxHeight: Math.max(0, viewportBottom - viewportTop),
      };
    }
  }
  const opensAbove = (mode === "above" || mode === "side") && height > below && above > below;
  const placement = opensAbove
    ? { top: Math.max(viewportTop, aboveBottom - height), maxHeight: above }
    : { top: belowTop, maxHeight: below };
  if (!inline) return placement;
  const pointLeft = point === undefined ? undefined : inline.anchor.left + point.x;
  const wanted =
    pointLeft ??
    (inline.centered
      ? (inline.anchor.left + inline.anchor.right - inline.width) / 2
      : inline.alignRight
        ? inline.anchor.right - inline.width
        : inline.anchor.left);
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

export function positionAnchoredPopup(
  popup: HTMLElement,
  trigger: HTMLElement,
  mode: "above" | "side",
  options: Pick<PopupPlacementOptions, "point" | "topBoundary" | "trySide"> & {
    alignRight?: boolean;
  } = {},
): void {
  if (!popup.matches(":popover-open")) return;
  const anchor = trigger.getBoundingClientRect();
  const { width, height } = popup.getBoundingClientRect();
  const naturalHeight = Math.max(
    height,
    popup.scrollHeight + popup.offsetHeight - popup.clientHeight,
  );
  const gap = parseFloat(getComputedStyle(popup).getPropertyValue("--wt-space-1")) || 0;
  const placement = popupPlacement(anchor, naturalHeight, innerHeight, mode, {
    ...options,
    gap,
    inline: {
      anchor,
      width,
      viewportWidth: document.documentElement.clientWidth,
      alignRight: options.alignRight,
      rtl: getComputedStyle(trigger).direction === "rtl",
    },
  });
  popup.style.maxHeight = `${placement.maxHeight}px`;
  setPopupPosition(popup, placement);
}

export function popupAnchorVisible(
  anchor: HTMLElement,
  ancestors = scrollAncestors(anchor),
): boolean {
  if (!anchor.isConnected) return false;
  const root = document.documentElement;
  const rect = anchor.getBoundingClientRect();
  let top = 0,
    bottom = root.clientHeight,
    left = 0,
    right = root.clientWidth;
  for (const ancestor of ancestors) {
    if (!(ancestor instanceof Element) || ancestor === root || ancestor === document.body) continue;
    const { display, overflowX, overflowY } = getComputedStyle(ancestor);
    if (display === "contents" || display === "inline") continue;
    if (overflowX !== "visible" || overflowY !== "visible") {
      const box = ancestor.getBoundingClientRect();
      if (overflowY !== "visible") {
        const y = box.top + ancestor.clientTop;
        top = Math.max(top, y);
        bottom = Math.min(bottom, y + ancestor.clientHeight);
      }
      if (overflowX !== "visible") {
        const x = box.left + ancestor.clientLeft;
        left = Math.max(left, x);
        right = Math.min(right, x + ancestor.clientWidth);
      }
    }
    // A native pop-up or modal still clips its own contents, but leaves its outer ancestors.
    if (ancestor.matches(":popover-open") || ancestor.matches(":is(dialog:modal)")) break;
  }
  const verticallyVisible = bottom > top && rect.bottom > top && rect.top < bottom;
  return verticallyVisible && right > left && rect.right > left && rect.left < right;
}

/** Track the flattened tree so a scroll in a shadow root can move the same pop-up as page scroll. */
export function watchPopupAnchor(
  anchor: HTMLElement,
  reposition: () => void,
  dismiss: () => void,
  { resize = false, batch = false } = {},
): () => void {
  const ancestors = scrollAncestors(anchor).slice(1);
  const targets = [...ancestors, window];
  let frame: number | undefined;
  const update = (): void => {
    frame = undefined;
    if (popupAnchorVisible(anchor, ancestors)) reposition();
    else dismiss();
  };
  const onScroll = batch
    ? () => {
        frame ??= requestAnimationFrame(update);
      }
    : update;
  for (const target of targets) target.addEventListener("scroll", onScroll, { passive: true });
  if (resize) window.addEventListener("resize", onScroll, { passive: true });
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    for (const target of targets) target.removeEventListener("scroll", onScroll);
    if (resize) window.removeEventListener("resize", onScroll);
  };
}

export function showAnchoredPopup(
  popup: HTMLElement,
  trigger: HTMLElement,
  mode: "above" | "side",
  options?: () => Parameters<typeof positionAnchoredPopup>[3],
): () => void {
  const position = () => positionAnchoredPopup(popup, trigger, mode, options?.());
  if (!popup.matches(":popover-open")) popup.showPopover({ source: trigger });
  position();
  return popup.matches(":popover-open")
    ? watchPopupAnchor(trigger, position, () => popup.hidePopover(), { resize: true, batch: true })
    : () => {};
}

export function dismissPickerPopup(popup: HTMLElement, trigger: HTMLElement): void {
  if (!popup.matches(":popover-open")) return;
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

/** The height of the group headings drawn above `list`'s option number `rows + 1`, so a cap of
 * `rows` rows' height counts choices, not headings. */
export function headingRoom(list: HTMLElement, rows: number): number {
  const next = list.querySelectorAll('[role="option"]')[rows];
  let room = 0;
  for (const heading of list.querySelectorAll(".group-heading")) {
    if (next && !(heading.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    room += heading.getBoundingClientRect().height;
  }
  return room;
}

/** A height of at most `room` for `list` whose bottom edge cuts a row between a quarter and three
 * quarters of the way down, so the list reads as going on. */
export function cutThroughRow(list: HTMLElement, room: number, rows = ROWS): number {
  const top = list.getBoundingClientRect().top - list.scrollTop;
  let previous: { start: number; height: number } | null = null;
  for (const row of list.querySelectorAll(rows)) {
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

/** The box of the innermost element laid out before `start` inside `box` that a line at viewport `y`
 * passes through, even with only a sliver below it. Only preceding siblings are candidates, level by
 * level up to `box`, so `start`'s own containers never count as cut. */
export function cutAbove(start: Element, box: HTMLElement, y: number): DOMRect | null {
  let node = start;
  while (node !== box) {
    for (
      let sibling = node.previousElementSibling;
      sibling;
      sibling = sibling.previousElementSibling
    ) {
      if (sibling.assignedSlot !== node.assignedSlot) continue;
      const rect = sibling.getBoundingClientRect();
      if (rect.top < y && rect.bottom > y) return rect;
    }
    // `box` came from the same walk (`scrollingBox`), so the walk reaches it before running out.
    const parent = (node.assignedSlot ?? node.parentNode)!;
    node = parent instanceof ShadowRoot ? parent.host : (parent as Element);
  }
  return null;
}
