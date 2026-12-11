import { renderedParent } from "./tabbable.js";

/** The open modal windows, each with its place in the order they were opened (later is higher), and
 * who wants to hear when that changes. A modal makes everything outside it inert, so only what is
 * inside the latest one can be pressed. */
const openModals = new Map<Element, number>();
const listeners = new Set<() => void>();
/** Every open `wt-dialog`, `wt-step-sheet` and `wt-row-actions`, modal or not, in the order they
 * opened. Kept apart from `openModals`, which holds modal windows only. */
const windows = new Set<Element>();
const windowListeners = new Set<() => void>();
/** When each open window and each surface passed to {@link surfaceShown} last went on top. */
const shownAt = new WeakMap<Element, number>();
let showings = 0;

export function modalOpened(modal: Element, order: number): void {
  const raised = openModals.get(modal) !== order;
  if (raised) shownAt.set(modal, ++showings);
  openModals.set(modal, order);
  for (const listener of [...listeners]) listener();
  if (raised) windows.delete(modal);
  windowToggled(modal, true);
}

export function modalClosed(modal: Element): void {
  if (!openModals.delete(modal)) return;
  for (const listener of [...listeners]) listener();
  windowToggled(modal, false);
}

/** Reports that `window`, a `wt-dialog`, `wt-step-sheet` or `wt-row-actions`, is open or closed;
 * listeners hear only a change. */
export function windowToggled(window: Element, open: boolean): void {
  if (open === windows.has(window)) return;
  if (open) windows.add(window);
  else windows.delete(window);
  for (const listener of [...windowListeners]) listener();
}

/** Calls `listener` whenever a `wt-dialog`, `wt-step-sheet` or `wt-row-actions` opens or closes,
 * modal or not; returns what stops that. */
export function onWindowToggle(listener: () => void): () => void {
  windowListeners.add(listener);
  return () => windowListeners.delete(listener);
}

/** The open `wt-dialog`s, `wt-step-sheet`s and `wt-row-actions`, the earliest opened first. A
 * modal step sheet is listed as the `wt-dialog` it draws. */
export function openWindows(): Element[] {
  return [...windows];
}

/** Whether `node` is drawn inside `host`, across shadow roots and slots, not counting `host`
 * itself. */
export function drawnInside(node: Node, host: Node): boolean {
  for (let at = renderedParent(node); at; at = renderedParent(at)) if (at === host) return true;
  return false;
}

export function modalOpen(): boolean {
  return openModals.size > 0;
}

/** Calls `listener` whenever a modal window opens or closes; returns what stops that. */
export function onModalChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function topModal(): Element | undefined {
  let top: Element | undefined;
  let topOrder = -Infinity;
  for (const [modal, order] of openModals) if (order > topOrder) [top, topOrder] = [modal, order];
  return top;
}

/** Whether an open modal window that `node` is not drawn inside makes it inert. */
export function underModal(node: Node): boolean {
  const top = topModal();
  if (top === undefined) return false;
  for (let at: Node | null = node; at; at = renderedParent(at)) if (at === top) return false;
  return true;
}

/** The open modal windows drawn inside `host`, not counting `host` itself, the latest first. */
export function openModalsInside(host: Node): Element[] {
  return [...openModals]
    .filter(([modal]) => drawnInside(modal, host))
    .sort((a, b) => b[1] - a[1])
    .map(([modal]) => modal);
}

/** Open popovers and modal dialogs in `root` and in every open shadow root inside it. */
export function* openSurfaces(root: Document | ShadowRoot): Generator<HTMLElement> {
  yield* root.querySelectorAll<HTMLElement>(":popover-open, dialog:modal");
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) yield* openSurfaces(each.shadowRoot);
}

/** Whether `dialog` is the one an open tracked window draws in its own shadow root. */
function drawnByOpenModal(dialog: HTMLDialogElement): boolean {
  const root = dialog.getRootNode();
  for (const modal of openModals.keys()) if (modal.shadowRoot === root) return true;
  return false;
}

/** Records that `surface`, a manual popover, has just been shown, so a window opened later is
 * known to cover it. */
export function surfaceShown(surface: Element): void {
  shownAt.set(surface, ++showings);
}

/** Whether an open popover or modal dialog that `node` is not drawn inside is in front of it,
 * manual popovers included whatever their order unless passed to {@link surfaceShown}, since which
 * of them a later window covers is not otherwise known. The dialogs of tracked windows are left
 * out, since `underModal` knows which of those is latest and an earlier one is not in front, and so
 * is a surface shown before the latest window when that window holds `node`. */
export function surfaceOutside(node: Node): boolean {
  const top = topModal();
  const covering = top !== undefined && !underModal(node) ? shownAt.get(top)! : 0;
  outer: for (const surface of openSurfaces(document)) {
    if (surface instanceof HTMLDialogElement && drawnByOpenModal(surface)) continue;
    if ((shownAt.get(surface) ?? Infinity) < covering) continue;
    for (let at: Node | null = node; at; at = renderedParent(at))
      if (at === surface) continue outer;
    return true;
  }
  return false;
}
