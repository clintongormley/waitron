import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-request.js";
import { nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { GuestOrder } from "./api/floor-api.js";
import type { TableBillNavigationHost } from "./state/till-table-bill-navigation.js";
import type { CounterError } from "./state/counter-error.js";
import { tableWarningError } from "./state/refusal-errors.js";
import { guestApproval } from "./widgets/guest-approval.js";
import { OrderBar } from "./guest-order-alert.js";

export class GuestOrders {
  readonly #orderBar: OrderBar<Extract<GuestOrder, { alert: boolean }>>;
  #requestedTable?: string;
  waitingTables: string[] = [];
  #orders: GuestOrder[] = [];
  #review?: GuestOrder;
  #busy?: { id: string; kind: "accept" | "decline" | "allow" };
  #failure?: { id: string; error: CounterError };

  constructor(
    private host: HTMLElement & ReactiveControllerHost,
    private options: {
      table: Pick<TableBillNavigationHost, "api" | "orderScreen" | "loadTabLines">;
      answered(): void;
      setError(error: CounterError | undefined): void;
      message(error: CounterError): string | TemplateResult;
    },
  ) {
    this.#orderBar = new OrderBar(host, (row) => row.submissionId);
    host.addController(this);
  }

  hostUpdate() {
    this.#orderBar.update(
      this.#orders.flatMap((order) => ("alert" in order && order.alert ? [order] : [])),
    );
  }

  request = (table: string) => {
    this.#requestedTable = table;
  };

  #open(order?: GuestOrder) {
    this.#review = order;
    this.host.requestUpdate();
  }

  readonly callbacks = {
    setWaitingTables: (read?: string[]) => this.#locked(read),
    setGuestOrders: (orders?: GuestOrder[]) => this.#receive(orders),
  };

  #locked(read?: string[]) {
    // Stopping the PIN poll for sign-in carries Review through to the authorised read.
    if (read && this.#requestedTable !== undefined && !read.includes(this.#requestedTable))
      this.#requestedTable = undefined;
    const labels = read ?? [];
    if (labels.length || this.waitingTables.length) {
      this.waitingTables = labels;
      this.host.requestUpdate();
    }
  }

  #receive(orders?: GuestOrder[]) {
    if (!orders) {
      this.#review = undefined;
      this.#failure = undefined;
      if (this.#orders.length) this.#orders = [];
      this.host.requestUpdate();
      return;
    }
    if (this.#requestedTable !== undefined) {
      const matches = orders.filter(
        (order) => "alert" in order && order.alert && order.table === this.#requestedTable,
      );
      this.#review = matches.length === 1 ? matches[0] : undefined;
      this.#requestedTable = undefined;
    }
    const id = this.#review?.submissionId;
    if (id !== undefined) {
      const current = orders.find((row) => "alert" in row && row.submissionId === id);
      if (current || (this.#busy?.id !== id && this.#failure?.id !== id)) this.#review = current;
    }
    if (orders.length || this.#orders.length) {
      this.#orders = orders;
      this.host.requestUpdate();
    }
  }

  review(orders: GuestOrder[], id: string) {
    this.#receive(orders);
    this.#open(orders.find((row) => "alert" in row && row.submissionId === id));
  }

  jobs() {
    return {
      orders: this.#orders,
      busy: this.#busy?.id,
      choose: (order: GuestOrder) => {
        if ("alert" in order) this.#open(order);
        else void this.#answerOrder(order, "allow");
      },
    };
  }

  alerts() {
    return this.#orderBar.rows.map((order) => ({
      room: order.room,
      table: order.table,
      review: () => this.#open(order),
    }));
  }

  async #answerOrder(order: GuestOrder, kind: "accept" | "decline" | "allow") {
    const id = order.submissionId;
    if (this.#busy?.id === id) return;
    this.#busy = { id, kind };
    this.options.setError(undefined);
    this.host.requestUpdate();
    this.#failure = undefined;
    try {
      const api = this.options.table.api();
      const job = { kind, submissionId: id };
      if (kind === "allow") await api.answerGuestJob(order.tableId, job);
      else
        await api.answerGuestJob(order.tableId, job, {
          signal: AbortSignal.timeout(TABLE_REQUEST_LIMIT_MS),
        });
      this.options.answered();
      if (this.options.table.orderScreen()) void this.options.table.loadTabLines();
      this.#orders = this.#orders.flatMap((row): GuestOrder[] =>
        row.submissionId !== id
          ? [row]
          : kind === "decline"
            ? [
                {
                  submissionId: id,
                  tableId: order.tableId,
                  zoneId: order.zoneId,
                  reason: "declined",
                },
              ]
            : [],
      );
      if (this.#review?.submissionId === id) this.#review = undefined;
    } catch (error) {
      const refusal = tableWarningError(error);
      if (!("alert" in order)) this.options.setError(refusal);
      else if (this.#review?.submissionId === id) this.#failure = { id, error: refusal };
      else this.options.setError({ guestTable: order.table, refusal });
    } finally {
      if (this.#busy?.id === id) this.#busy = undefined;
      this.host.requestUpdate();
    }
  }

  render() {
    const order = this.#review;
    if (!order || !("alert" in order)) return nothing;
    const id = order.submissionId;
    const failure = this.#failure;
    return keyed(
      id,
      guestApproval(
        order,
        this.#busy?.id === id ? this.#busy.kind : undefined,
        !this.#orders.some((row) => "alert" in row && row.submissionId === id),
        failure?.id === id ? this.options.message(failure.error) : "",
        (kind) => this.#answerOrder(order, kind),
        () => {
          this.#open();
          this.#failure = undefined;
        },
      ),
    );
  }
}
