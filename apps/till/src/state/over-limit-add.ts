/** A first item the simplified-invoice limit refused on an empty Counter basket, added once that
 * basket's full invoice is chosen while it is still empty. */
export class OverLimitAdd {
  #held?: { orderId: string; add: () => void };

  /** Answers whether the refusal offers Full invoice, holding its item when it does. */
  hold(orderId: string, empty: boolean, add: (() => void) | undefined): boolean {
    this.#held = undefined;
    if (!empty || add === undefined) return false;
    this.#held = { orderId, add };
    return true;
  }

  chosen(orderId: string, empty: boolean): void {
    const held = this.#held;
    this.#held = undefined;
    if (held?.orderId === orderId && empty) held.add();
  }

  drop(): void {
    this.#held = undefined;
  }
}
