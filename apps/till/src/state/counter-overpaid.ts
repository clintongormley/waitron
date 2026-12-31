import type { HeldOrderSummary } from "../api/orders-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { paidInPart } from "./bill-state.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

/** A held-list refresh can reflect new payments, so each row gets its own balance read. */
export class CounterBillBalanceRead {
  #request: { row: { id: string } } | undefined;
  #history: { row: { id: string }; balance: BillBalance } | undefined;
  #balance: BillBalance | null | undefined = null;
  /** Rows listed before their order was changed. */
  readonly #outdated = new WeakSet<object>();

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
      this.#history = undefined;
      return null;
    }
    if (fresh?.workingOrderId === row.id) {
      this.#request = { row };
      this.#balance = fresh;
    }
    if (row !== this.#request?.row) {
      const request = { row };
      this.#request = request;
      if (row !== this.#history?.row) this.#history = undefined;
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

  /** What `row` says is owed: null with no row, undefined while it is out of date and no balance
   * has been read since. */
  restOf(row: HeldOrderSummary | undefined): string | null | undefined {
    if (row === undefined) return null;
    return this.balanceFor(row) || !this.#outdated.has(row) ? row.outstanding : undefined;
  }

  /** For the payments list only. A changed order needs a new total. */
  get paymentHistory(): BillBalance | undefined {
    return this.#balance === undefined ? this.#history?.balance : undefined;
  }

  acceptRefundBalance(balance: BillBalance) {
    if (this.#request?.row.id !== balance.workingOrderId) return;
    this.#request = { row: this.#request.row };
    this.#answer(this.#request, balance);
  }

  retry(): void {
    if (this.#balance === null) this.refresh("retry");
  }

  refresh(reason: "changed" | "dishes" | "retry" = "changed"): void {
    if (reason !== "dishes") this.#history = undefined;
    if (this.#request === undefined) return;
    if (reason === "dishes" && this.#balance)
      this.#history = { row: this.#request.row, balance: this.#balance };
    if (reason !== "retry") this.#outdated.add(this.#request.row);
    this.#request = undefined;
    this.answered();
  }

  #answer(request: { row: { id: string } }, balance: BillBalance | null): void {
    if (request !== this.#request) return;
    this.#history = undefined;
    this.#balance = balance;
    this.answered();
  }
}
