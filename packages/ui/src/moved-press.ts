import { MOVED_PRESS_GUARD_MS, holdPressesWhileBusy } from "./busy-press.js";

/**
 * Remembers which items of an ordered list have just moved up, so that a card which slid under
 * the finger ignores a press that begins within {@link MOVED_PRESS_GUARD_MS} of the move.
 */
export class MovedItems {
  #movedAt = new Map<string, number>();
  #held = new WeakSet<HTMLElement>();

  /** Marks each id that sits earlier in `after` than in `before`, and forgets ids `after` lacks. */
  reorder(before: readonly string[], after: readonly string[]): void {
    const now = performance.now();
    const was = new Map(before.map((id, index) => [id, index]));
    const kept = new Set(after);
    for (const id of this.#movedAt.keys()) if (!kept.has(id)) this.#movedAt.delete(id);
    after.forEach((id, index) => {
      const old = was.get(id);
      if (old !== undefined && old > index) this.#movedAt.set(id, now);
    });
  }

  movedWithin(id: string | undefined): boolean {
    const at = id === undefined ? undefined : this.#movedAt.get(id);
    return at !== undefined && performance.now() - at < MOVED_PRESS_GUARD_MS;
  }

  /**
   * Holds presses on `card` through {@link holdPressesWhileBusy} while the item `id()` names has
   * just moved or `busy()` holds. `id` is read at each press, as a re-rendered card can come to
   * show another item; holding a card already held adds nothing.
   */
  holdPresses(card: HTMLElement, id: () => string | undefined, busy: () => boolean): void {
    if (this.#held.has(card)) return;
    this.#held.add(card);
    holdPressesWhileBusy(card, () => this.movedWithin(id()) || busy());
  }
}
