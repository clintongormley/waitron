import type { HeldOrderSummary } from "../api/orders-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { paidInPart } from "./bill-state.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

/** A held-list refresh can reflect new payments, so each row gets its own balance read. */
export class CounterBillBalanceRead {
  #request: { row: { id: string } } | undefined;
  #balance: BillBalance | null | undefined = null;

  #paidOrder?: {
    orders: readonly HeldOrderSummary[];
    id: string | undefined;
    row: HeldOrderSummary | undefined;
  };

  constructor(
    private readonly read: (billId: string, signal: AbortSignal) => Promise<BillBalance>,
    private readonly answered: () => void,
  ) {}

  paidOrder(
    orders: readonly HeldOrderSummary[],
    id: string | undefined,
  ): HeldOrderSummary | undefined {
    const known = this.#paidOrder;
    if (known?.orders === orders && known.id === id) return known.row;
    const row =
      id === undefined ? undefined : orders.find((order) => order.id === id && paidInPart(order));
    this.#paidOrder = { orders, id, row };
    return row;
  }

  /** Null with no retrieved order or after a failure, undefined while waiting for the read. */
  balanceFor(
    row: { id: string } | undefined,
    fresh?: BillBalance | null,
  ): BillBalance | null | undefined {
    if (row === undefined) {
      this.#request = undefined;
      return null;
    }
    if (fresh?.workingOrderId === row.id) {
      this.#request = { row };
      this.#balance = fresh;
    }
    if (row !== this.#request?.row) {
      const request = { row };
      this.#request = request;
      this.#balance = undefined;
      const limit = limited(TABLE_REQUEST_LIMIT_MS);
      this.read(row.id, limit.signal)
        .then(
          (balance) => this.#answer(request, balance.workingOrderId === row.id ? balance : null),
          () => this.#answer(request, null),
        )
        .finally(limit.done);
    }
    return this.#balance;
  }

  retry(): void {
    if (this.#balance === null) this.refresh();
  }

  refresh(): void {
    if (this.#request === undefined) return;
    this.#request = undefined;
    this.answered();
  }

  #answer(request: { row: { id: string } }, balance: BillBalance | null): void {
    if (request !== this.#request) return;
    this.#balance = balance;
    this.answered();
  }
}
