/** Layers sliding away, each with its sheet. Such a layer is closed for everyone who asks, though it
 * stays an open popover, above the page and inert, until its sheet has gone. */
const leaving = new WeakMap<Element, { sheet: HTMLElement }>();

/** Whether `layer` has been closed and is still sliding away. */
export function layerLeaving(layer: Element): boolean {
  return leaving.has(layer);
}

function mark(layer: HTMLElement, sheet: HTMLElement, on: boolean): void {
  layer.inert = on;
  for (const each of [layer, sheet]) each.toggleAttribute("data-leaving", on);
}

/** Closes `layer`, an open popover, once `sheet`'s own movement to its `data-leaving` style has
 * ended or been cut short: at once when nothing moves. */
export function leaveLayer(layer: HTMLElement, sheet: HTMLElement): void {
  if (leaving.has(layer) || !layer.matches(":popover-open")) return;
  const run = { sheet };
  leaving.set(layer, run);
  mark(layer, sheet, true);
  // Not `transitionend` or `transitioncancel`: a sheet closed while still sliding in gets the
  // cancel of that slide, which would close it where it stands.
  const moves = sheet.getAnimations();
  if (moves.length === 0) closeLayer(layer);
  else
    void Promise.allSettled(moves.map((move) => move.finished)).then(() => {
      if (leaving.get(layer) === run) closeLayer(layer);
    });
}

/** Closes `layer` now, cutting short its slide if it is leaving. */
export function closeLayer(layer: HTMLElement): void {
  const run = leaving.get(layer);
  leaving.delete(layer);
  if (layer.matches(":popover-open")) layer.hidePopover();
  if (run) mark(layer, run.sheet, false);
}

/** Closes `layer` now if it is leaving; answers whether it was. */
export function endLeaving(layer: HTMLElement | null | undefined): boolean {
  const was = layer != null && leaving.has(layer);
  if (was) closeLayer(layer);
  return was;
}
