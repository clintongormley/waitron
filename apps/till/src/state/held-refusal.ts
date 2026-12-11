import type { StringKey } from "../i18n/strings.js";
import type { WorkingOrderStore } from "./working-order.js";

/** What a refusal says while {@link WorkingOrderStore.holdEditsUntilLoad} holds the basket. */
export const heldRefusal = (store: WorkingOrderStore): StringKey =>
  store.editsHeldFor === "card_unanswered" ? "held.card_unanswered" : "held.reread_failed";

export const editRefusal = (store: WorkingOrderStore): StringKey =>
  store.editsHeld ? heldRefusal(store) : "basket.edits_paused";

/** Shows {@link editRefusal} in an empty band. Takes it down once the basket's edits are no longer
 * locked, unless the band has been written since. The lock is read in a microtask after the basket's
 * notification, so a lock released and taken again in the same synchronous run keeps it. */
export class EditRefusalBand {
  #raised = false;

  constructor(
    private readonly store: WorkingOrderStore,
    private readonly band: { shown: () => unknown; show: (key: StringKey | undefined) => void },
  ) {}

  raise(): void {
    if (this.band.shown() !== undefined) return;
    const key = editRefusal(this.store);
    this.band.show(key);
    this.#raised = this.band.shown() === key;
  }

  /** The owner calls this on every write of the band, this class's own included. */
  written(): void {
    this.#raised = false;
  }

  /** The owner calls this on every change of the basket. */
  settle(): void {
    if (!this.#raised) return;
    queueMicrotask(() => {
      if (this.#raised && !this.store.editsLocked) this.band.show(undefined);
    });
  }
}
