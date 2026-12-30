import { MOVED_PRESS_GUARD_MS, holdPressesWhileBusy } from "./busy-press.js";

/**
 * Remembers which items of an ordered list have just moved, so that a card which slid under
 * the finger ignores a press that begins within {@link MOVED_PRESS_GUARD_MS} of the move.
 */
export class MovedItems {
  #movedAt = new Map<string | undefined, number>();
  #held = new WeakSet<HTMLElement>();

  /**
   * Marks each id that moves up (or either way for a sorted list), and each id new to `after` that
   * sits in a place a card of `before` held, so the first list marks nothing; forgets ids `after`
   * lacks.
   */
  reorder(
    before: readonly string[],
    after: readonly string[],
    direction: "up" | "both" = "up",
  ): void {
    const now = performance.now();
    const was = new Map(before.map((id, index) => [id, index]));
    const kept = new Set<string | undefined>(after);
    for (const id of this.#movedAt.keys()) if (!kept.has(id)) this.#movedAt.delete(id);
    after.forEach((id, index) => {
      if (
        was.has(id)
          ? direction === "both"
            ? was.get(id) !== index
            : was.get(id)! > index
          : index < before.length
      )
        this.#movedAt.set(id, now);
    });
  }

  movedWithin(id: string | undefined): boolean {
    return performance.now() - (this.#movedAt.get(id) ?? -Infinity) < MOVED_PRESS_GUARD_MS;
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
