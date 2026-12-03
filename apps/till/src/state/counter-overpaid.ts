import type { HeldOrderSummary } from "../api/orders-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

/** A held-list refresh can reflect new payments, so each row gets its own balance read. */
export class CounterBillBalanceRead {
  #row: HeldOrderSummary | undefined;
  #balance: BillBalance | null | undefined = null;

  constructor(
    private readonly read: (billId: string, signal: AbortSignal) => Promise<BillBalance>,
    private readonly answered: () => void,
  ) {}

  /** Null with no retrieved order or after a failure, undefined while waiting for the read. */
  balanceFor(row: HeldOrderSummary | undefined): BillBalance | null | undefined {
    if (row === undefined) {
      this.#row = undefined;
      return null;
    }
    if (row !== this.#row) {
      this.#row = row;
      this.#balance = undefined;
      const limit = limited(TABLE_REQUEST_LIMIT_MS);
      this.read(row.id, limit.signal)
        .then(
          (balance) => this.#answer(row, balance.workingOrderId === row.id ? balance : null),
          () => this.#answer(row, null),
        )
        .finally(limit.done);
    }
    return this.#balance;
  }

  retry(): void {
    if (this.#row === undefined || this.#balance !== null) return;
    this.#row = undefined;
    this.answered();
  }

  #answer(row: HeldOrderSummary, balance: BillBalance | null): void {
    if (row !== this.#row) return;
    this.#balance = balance;
    this.answered();
  }
}
