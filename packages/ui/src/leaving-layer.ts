interface Leaving {
  sheet: HTMLElement;
  gone: Promise<void>;
  settle: () => void;
}

/** Layers sliding away. Each stays an open popover, above the page and inert, until its sheet has
 * gone; ask `layerLeaving` to count one as closed. */
const leaving = new WeakMap<Element, Leaving>();

/** Whether `layer` has been closed and is still sliding away. */
export function layerLeaving(layer: Element): boolean {
  return leaving.has(layer);
}

/** While `layer` is sliding away, what settles once it has gone. */
export function layerGone(layer: Element): Promise<void> | undefined {
  return leaving.get(layer)?.gone;
}

function mark(layer: HTMLElement, sheet: HTMLElement, on: boolean): void {
  if (!on) sheet.style.removeProperty("height");
  layer.inert = on;
  for (const each of [layer, sheet]) each.toggleAttribute("data-leaving", on);
}

/** Closes `layer`, an open popover, once `sheet`'s own movement to its `data-leaving` style has
 * ended or been cut short: at once when nothing moves or its slide in has yet to start. */
export function leaveLayer(layer: HTMLElement, sheet: HTMLElement): void {
  if (leaving.has(layer) || !layer.matches(":popover-open")) return;
  const coming = sheet.getAnimations();
  if (coming.length > 0 && coming.every((move) => !move.currentTime)) return closeLayer(layer);
  let settle = () => {};
  const gone = new Promise<void>((resolve) => (settle = resolve));
  const run = { sheet, gone, settle };
  leaving.set(layer, run);
  mark(layer, sheet, true);
  // Not `transitionend` or `transitioncancel`: a sheet closed while still sliding in gets the
  // cancel of that slide, which would close it where it stands.
  const moves = sheet.getAnimations();
  if (moves.length === 0) return closeLayer(layer);
  // Its owner may already be taking out what the sheet held.
  sheet.style.height = `${sheet.getBoundingClientRect().height}px`;
  void Promise.allSettled(moves.map((move) => move.finished)).then(() => {
    if (leaving.get(layer) === run) closeLayer(layer);
  });
}

/** Closes `layer` now, cutting short its slide if it is leaving. */
export function closeLayer(layer: HTMLElement): void {
  const run = leaving.get(layer);
  leaving.delete(layer);
  if (layer.matches(":popover-open")) layer.hidePopover();
  if (!run) return;
  mark(layer, run.sheet, false);
  run.settle();
}

/** Closes `layer` now if it is leaving. */
export function endLeaving(layer: HTMLElement | null | undefined): void {
  if (layer && leaving.has(layer)) closeLayer(layer);
}
