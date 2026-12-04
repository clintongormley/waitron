import type { WorkingOrderStatus } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { DraftPlacement, placeFor } from "./draft-place.js";
import { WorkingOrderStore, type LineSelection } from "./working-order.js";

/** A table draft: a tap adds into a line that orders the same thing, as the server's save does. */
export class DraftStore extends WorkingOrderStore {
  #billStatus: WorkingOrderStatus = "open";
  #ownershipLocked = false;

  set ownershipLocked(value: boolean) {
    if (value === this.#ownershipLocked) return;
    this.#ownershipLocked = value;
    this.emit("changed");
  }

  get billStatus(): WorkingOrderStatus {
    return this.#billStatus;
  }

  set billStatus(status: WorkingOrderStatus) {
    if (status === this.#billStatus) return;
    this.#billStatus = status;
    this.emit("changed");
  }

  get compositionLocked(): boolean {
    return this.#ownershipLocked || super.editsLocked;
  }

  override get editsLocked(): boolean {
    return this.compositionLocked || this.#billStatus !== "open";
  }

  declare draftPlacement?: DraftPlacement;
  declare placer?: (courseId: string | null, exceptIndex?: number) => ReturnType<typeof placeFor>;
  /** Holds saves through the sync that owns this draft. */
  declare holdSaves?: (onEnded: () => void) => SaveHold | undefined;

  override addProduct(product: TillProduct, quantity: string, selection?: LineSelection): void {
    this.addMerging(product, quantity, selection);
  }

  /** The server's `unavailable`, one per line in order. Display and sending only: not an edit. */
  setUnavailableOnServer(flags: readonly boolean[]): void {
    let changed = false;
    this.lines.forEach((line, index) => {
      const flagged = flags[index] === true;
      if ((line.unavailableOnServer === true) === flagged) return;
      changed = true;
      if (flagged) line.unavailableOnServer = true;
      else delete line.unavailableOnServer;
    });
    if (changed) this.emit("changed");
  }
}

export interface SaveHold {
  release(): void;
  /** Edits are unsaved and no save has taken the lines since the hold began. */
  readonly pending: boolean;
}
