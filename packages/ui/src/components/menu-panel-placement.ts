/** Reads whether a menu sheet drawn in `layer` is a wide panel: the window is wider than the
 * `--wt-menu-sheet-panel-breakpoint` token. */
export function menuPanelWide(layer: Element): boolean {
  return (
    innerWidth >
    parseFloat(getComputedStyle(layer).getPropertyValue("--wt-menu-sheet-panel-breakpoint"))
  );
}

/** Places a wide menu panel inside its full-window `layer` beside `trigger`: lined up with the
 * trigger's `align` edge, kept inside the layer's padding and a `--wt-space-2` gap, and above the
 * trigger when `openingHeight()`, read once the panel's width is set, fits there or that side has
 * at least as much room; below it otherwise, its height capped to that side's room. A trigger that
 * is not drawn leaves the panel to its stylesheet. */
export function placeMenuPanel(
  layer: HTMLElement,
  panel: HTMLElement,
  trigger: Element,
  align: "start" | "end",
  openingHeight: () => number,
): void {
  const { style } = panel;
  const box = trigger.getBoundingClientRect();
  if (box.width === 0 || box.height === 0 || getComputedStyle(trigger).visibility === "hidden") {
    panel.removeAttribute("style");
    return;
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
  style.left = `${Math.max(start, Math.min(left, end - width))}px`;

  const top = box.top - frame.top - gap;
  const bottom = box.bottom - frame.top + gap;
  const above = Math.max(0, top - parseFloat(padding.paddingTop) - gap);
  const below = Math.max(0, frame.height - parseFloat(padding.paddingBottom) - gap - bottom);
  const opensAbove = openingHeight() <= above || above >= below;
  style.top = opensAbove ? "auto" : `${bottom}px`;
  style.bottom = opensAbove ? `${frame.height - top}px` : "auto";
  style.maxHeight = `${opensAbove ? above : below}px`;
}
