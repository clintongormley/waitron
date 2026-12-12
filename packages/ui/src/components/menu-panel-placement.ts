/** Reads whether a menu sheet drawn in `layer` is a wide panel: the window is wider than the
 * `--wt-menu-sheet-panel-breakpoint` token. */
export function menuPanelWide(layer: Element): boolean {
  return (
    innerWidth >
    parseFloat(getComputedStyle(layer).getPropertyValue("--wt-menu-sheet-panel-breakpoint"))
  );
}

/** `element`'s box in the window while it is drawn: neither its width nor its height is 0, and it
 * is not `visibility: hidden`. */
export function drawnBox(element: Element): DOMRect | undefined {
  const box = element.getBoundingClientRect();
  return box.width === 0 || box.height === 0 || getComputedStyle(element).visibility === "hidden"
    ? undefined
    : box;
}

/** The layer of `control`'s own menu while it is drawn, a menu sliding away included. */
export function menuLayerOf(control: Element | null): HTMLElement | null {
  return control?.shadowRoot?.querySelector<HTMLElement>("[popover]:popover-open") ?? null;
}

/** Above or below the trigger, or the row it keeps clear; beside that row; over the trigger
 * against the window's top or bottom margin, or from the trigger's own top; or holding an edge
 * kept from before. */
export type MenuPanelSide =
  "above" | "below" | "beside" | "top" | "bottom" | "over" | "kept-top" | "kept-bottom";

/** Where a wide panel was placed: its side, and its edges in the window. */
export interface MenuPanelPlace {
  side: MenuPanelSide;
  top: number;
  bottom: number;
}

/** Sets `panel`'s `--sheet-from`, the `translate` it comes in from: the bar it is joined to, else a
 * `--wt-space-4` step from the side its trigger, or the row it stands beside, is on. */
export function setPanelStart(
  panel: HTMLElement,
  place: MenuPanelPlace,
  trigger: Element,
  dockToBar: boolean,
): void {
  const below = place.top >= trigger.getBoundingClientRect().top - 0.5;
  const from = dockToBar
    ? "0 100%"
    : place.side === "beside"
      ? "var(--wt-space-4) 0"
      : below
        ? "0 calc(-1 * var(--wt-space-4))"
        : "0 var(--wt-space-4)";
  panel.style.setProperty("--sheet-from", from);
}

/** What a placement continues: the same panel's last place, or another panel's on the same
 * control, as a step that replaces it. */
export interface MenuPanelFrom {
  place: MenuPanelPlace;
  same: boolean;
}

/** Places a wide menu panel inside its full-window `layer` beside `trigger`: lined up
 * with the trigger's `align` edge, kept inside the layer's padding and a `--wt-space-2` gap, and as
 * tall as `measure()` reads once its width is set.
 * A docked panel takes its vertical bounds from the layer because its trigger sits on the bar
 * outside that layer.
 *
 * Fresh, an anchored panel tries its preferred side first, then the other; fitting
 * neither side but the window, over the trigger against the margin on the side with more room, so it
 * shows whole; taller than the window, on the side with more room, its height capped to that side's.
 *
 * Continuing `from` its own last place, it stays above or below the trigger while it fits there,
 * and otherwise keeps its top edge (its bottom edge if it was holding that) while it fits the window
 * from there, and grown taller than the window it fills the window. Continuing from another panel
 * on the same control, it keeps that panel's top edge, or its bottom edge when that panel was above
 * the trigger, else the other edge, while it fits the window from there. Otherwise it is placed
 * fresh.
 *
 * With a `floor`, a window y, a gap above it stands for the window's bottom margin where that is
 * higher, the side above the trigger included. A panel's height is capped at the room from the edge
 * it is held by to the far margin.
 *
 * With `over`, a panel placed fresh that does not fit above the trigger, where the room from the
 * trigger's top (or the window's top margin, if lower) down to the far margin is larger than the
 * room above, goes over it instead of below or against a margin, its top there and its height
 * capped to the room below; continuing from there, it keeps that top while it fits, else is placed
 * fresh again.
 *
 * With a `clear` box, such as the row the trigger acts on, the panel keeps a gap from it: beside
 * it, ending a gap before its left edge with its top level with the box's top, moved up only as
 * far as it must be to fit; with no room beside, above it where it fits, else below it. Continuing
 * from above or below the box, it stays on that side while it fits, else moves beside it, else to
 * its other side; continuing beside, it keeps its top, moved up only as far as it must be to fit.
 * With room on none of those sides, it is placed as without the box.
 *
 * A trigger that is not drawn leaves the panel to its stylesheet, and returns nothing. */
export function placeMenuPanel(
  layer: HTMLElement,
  panel: HTMLElement,
  trigger: Element,
  align: "start" | "end",
  measure: () => number,
  from?: MenuPanelFrom,
  preferredSide: "above" | "below" = "above",
  dockToBar = false,
  floor?: number,
  clear?: DOMRectReadOnly,
  over = false,
): MenuPanelPlace | undefined {
  const { style } = panel;
  const box = drawnBox(trigger);
  if (box === undefined) {
    panel.removeAttribute("style");
    return undefined;
  }
  const frame = layer.getBoundingClientRect();
  const padding = getComputedStyle(layer);
  const gap = parseFloat(padding.getPropertyValue("--wt-space-2"));
  const start = Math.max(gap, parseFloat(padding.paddingLeft));
  const end = frame.width - Math.max(gap, parseFloat(padding.paddingRight));
  style.maxInlineSize = `${Math.max(0, end - start)}px`;
  const width = panel.offsetWidth;
  const left = align === "end" ? box.right - frame.left - width : box.left - frame.left;
  style.position = "absolute";
  const placedLeft = Math.max(start, Math.min(left, end - width));
  style.left = `${placedLeft}px`;
  // A column that opens with a line stops the panel's shadow at both its ends.
  const pastEnd = placedLeft + width - (frame.width - parseFloat(padding.paddingRight));
  style.clipPath =
    parseFloat(padding.getPropertyValue("--wt-step-sheet-veil-line")) > 0
      ? `inset(-100vh ${Math.min(0, pastEnd)}px -100vh ${parseFloat(padding.paddingLeft) - placedLeft}px)`
      : "";

  const first = parseFloat(padding.paddingTop) + gap;
  if (dockToBar) {
    const inset = parseFloat(padding.paddingBottom);
    const bottom = frame.bottom - inset;
    const cap = Math.max(0, frame.height - inset - first);
    style.top = "auto";
    style.bottom = `${inset}px`;
    style.maxHeight = `${cap}px`;
    return { side: "kept-bottom", top: bottom - Math.min(measure(), cap), bottom };
  }

  const height = measure();
  const last = Math.min(
    frame.height - parseFloat(padding.paddingBottom) - gap,
    floor === undefined ? Infinity : floor - frame.top - gap,
  );
  const top = Math.min(box.top - frame.top - gap, last);
  const bottom = box.bottom - frame.top + gap;
  const above = Math.max(0, top - first);
  const below = Math.max(0, last - bottom);
  const fits = height <= last - first;
  if (clear !== undefined) {
    const placed = placeClear(panel, frame, clear, gap, first, last, height, width, from?.place);
    if (placed !== undefined) return placed;
  }
  const overTop = Math.max(first, box.top - frame.top);
  const fresh: MenuPanelSide =
    over && height > above && last - overTop > above
      ? "over"
      : height <= below && (preferredSide === "below" || height > above)
        ? "below"
        : height <= above
          ? "above"
          : above >= below
            ? fits
              ? "top"
              : "above"
            : fits
              ? "bottom"
              : "below";

  // Each edge as a distance from the layer's top.
  let edge: { top: number } | { bottom: number } | undefined;
  let side: MenuPanelSide = fresh;
  const keep = (kept: "top" | "bottom", at: number): boolean => {
    const y = at - frame.top;
    if (kept === "top" ? y < first || y + height > last : y > last || y - height < first)
      return false;
    edge = kept === "top" ? { top: y } : { bottom: y };
    side = kept === "top" ? "kept-top" : "kept-bottom";
    return true;
  };
  if (from !== undefined) {
    const { place, same } = from;
    if (same && (place.side === "above" || place.side === "below")) {
      if (!fits || height <= (place.side === "above" ? above : below)) side = place.side;
    } else {
      const order: ("top" | "bottom")[] =
        place.side === "above" || place.side === "kept-bottom"
          ? ["bottom", "top"]
          : ["top", "bottom"];
      const kept = (same ? order.slice(0, 1) : order).some((each) => keep(each, place[each]));
      if (!kept && !fits && same && fresh !== "over") side = "top";
    }
  }

  // Held by its top wherever it can be, so rows that shrink leave its top edge where it is.
  edge ??=
    side === "above"
      ? { bottom: top }
      : side === "below"
        ? { top: bottom }
        : side === "top"
          ? { top: first }
          : side === "over"
            ? { top: overTop }
            : { top: last - Math.min(height, last - first) };
  // Capped at the room from its held edge, so rows that grow scroll until it is placed again.
  const cap = Math.max(0, "top" in edge ? last - edge.top : edge.bottom - first);
  const drawn = Math.min(height, cap);
  style.top = "top" in edge ? `${edge.top}px` : "auto";
  style.bottom = "bottom" in edge ? `${frame.height - edge.bottom}px` : "auto";
  style.maxHeight = `${cap}px`;
  const topAt = "top" in edge ? edge.top : edge.bottom - drawn;
  return { side, top: frame.top + topAt, bottom: frame.top + topAt + drawn };
}

/** Places the panel, `height` tall and `width` wide, clear of `clear` as {@link placeMenuPanel}
 * describes, between `first` and `last` from the layer's top; nothing when it has no room beside
 * the box and no side above or below it fits. */
function placeClear(
  panel: HTMLElement,
  frame: DOMRect,
  clear: DOMRectReadOnly,
  gap: number,
  first: number,
  last: number,
  height: number,
  width: number,
  from: MenuPanelPlace | undefined,
): MenuPanelPlace | undefined {
  const over = Math.min(clear.top - frame.top - gap, last);
  const under = clear.bottom - frame.top + gap;
  const besideEnd = clear.left - frame.left - gap;
  const room = {
    below: height <= last - under,
    above: height <= over - first,
    beside: besideEnd - width >= gap,
  };
  const order: ("above" | "below" | "beside")[] =
    from?.side === "beside"
      ? ["beside", "below", "above"]
      : from?.side === "above"
        ? ["above", "beside", "below"]
        : from?.side === "below"
          ? ["below", "beside", "above"]
          : ["beside", "above", "below"];
  const side = order.find((each) => room[each]);
  if (side === undefined) return undefined;
  const top =
    side === "below"
      ? under
      : side === "above"
        ? over - height
        : Math.max(
            first,
            Math.min((from?.side === "beside" ? from.top : clear.top) - frame.top, last - height),
          );
  const { style } = panel;
  if (side === "beside") {
    style.left = `${besideEnd - width}px`;
    style.clipPath = "none";
  }
  const cap = side === "above" ? over - first : Math.max(0, last - top);
  const drawn = Math.min(height, cap);
  style.top = side === "above" ? "auto" : `${top}px`;
  style.bottom = side === "above" ? `${frame.height - over}px` : "auto";
  style.maxHeight = `${cap}px`;
  const topAt = side === "above" ? over - drawn : top;
  return { side, top: frame.top + topAt, bottom: frame.top + topAt + drawn };
}

interface PlacedBeside {
  owner: Element;
  place: MenuPanelPlace;
  open: () => boolean;
}

const lastPlaced = new WeakMap<Element, PlacedBeside>();

/** Records where `owner` last placed its wide panel against `control`, and whether it is open. */
export function rememberMenuPanel(
  control: Element,
  owner: Element,
  place: MenuPanelPlace,
  open: () => boolean,
): void {
  lastPlaced.set(control, { owner, place, open });
}

/** Drops where `owner` last placed its wide panel against `control`, unless another panel has been
 * placed there since. */
export function forgetMenuPanel(control: Element, owner: Element): void {
  if (lastPlaced.get(control)?.owner === owner) lastPlaced.delete(control);
}

/** Where another panel than `owner`'s was last placed against `control`; with `open`, only while
 * that panel is still open. */
export function menuPanelBeside(
  control: Element,
  owner: Element,
  open: boolean,
): MenuPanelPlace | undefined {
  const placed = lastPlaced.get(control);
  if (placed === undefined || placed.owner === owner || (open && !placed.open())) return undefined;
  return placed.place;
}
