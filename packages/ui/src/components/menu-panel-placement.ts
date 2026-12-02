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
 * trigger when the `opening` height from `heights()`, read once the panel's width is set, fits
 * there, below it when it fits there. Fitting neither side but the window, it is moved over the
 * trigger against the margin on the side with more room, so it shows whole. Taller than the window,
 * it takes the side with more room, its height capped to that side's. A panel whose height `now`
 * has outgrown its side, but fits the window, is placed again by the same rule. A trigger that is
 * not drawn leaves the panel to its stylesheet. */
export function placeMenuPanel(
  layer: HTMLElement,
  panel: HTMLElement,
  trigger: Element,
  align: "start" | "end",
  heights: () => { opening: number; now: number },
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
  const first = parseFloat(padding.paddingTop) + gap;
  const last = frame.height - parseFloat(padding.paddingBottom) - gap;
  const above = Math.max(0, top - first);
  const below = Math.max(0, last - bottom);
  const { opening, now } = heights();
  const fits = (height: number) => height <= last - first;
  const sideFor = (height: number) =>
    height <= above
      ? "above"
      : height <= below
        ? "below"
        : above >= below
          ? fits(height)
            ? "top"
            : "above"
          : fits(height)
            ? "bottom"
            : "below";
  const opened = sideFor(opening);
  const outgrown = (opened === "above" && now > above) || (opened === "below" && now > below);
  const side = outgrown && fits(now) ? sideFor(now) : opened;
  style.top = side === "below" ? `${bottom}px` : side === "top" ? `${first}px` : "auto";
  style.bottom =
    side === "above"
      ? `${frame.height - top}px`
      : side === "bottom"
        ? `${frame.height - last}px`
        : "auto";
  style.maxHeight = `${side === "above" ? above : side === "below" ? below : last - first}px`;
}
