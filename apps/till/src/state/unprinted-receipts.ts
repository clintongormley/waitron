import type { ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import { errorText } from "../widgets/counter-error-message.js";
import type { CounterError } from "./counter-error.js";

type Undelivered = "paid.receipt_failed" | "invoice.not_delivered";

/** Undefined for a full invoice whose original went, or is on its way, some other way. */
async function undeliveredDocument(api: TillApi, billId: string): Promise<Undelivered | undefined> {
  const invoice = await api.getInvoiceDeliveries(billId).catch(() => null);
  if (invoice === null) return "paid.receipt_failed";
  const went = invoice.history.some(
    ({ designation, status }) =>
      designation === "original" && status !== "failed" && status !== "unknown",
  );
  return invoice.originalCompleted || went ? undefined : "invoice.not_delivered";
}

/** The closed bills whose print the box did not take, and the red box that says so. */
export class UnprintedReceipts {
  readonly #bills = new Map<string, Undelivered>();
  #error?: CounterError | undefined;

  constructor(private readonly host: Pick<ReactiveControllerHost, "requestUpdate">) {}

  async add(api: TillApi, billId: string, current: () => boolean): Promise<void> {
    const document = await undeliveredDocument(api, billId);
    if (document === undefined || !current()) return;
    this.#bills.set(billId, document);
    const all = [...this.#bills.values()];
    const receipts = all.filter((each) => each === "paid.receipt_failed").length;
    this.#error = {
      undelivered: [
        ...(receipts > 1 ? (["paid.receipts_failed"] as const) : []),
        ...(receipts === 1 ? (["paid.receipt_failed"] as const) : []),
        ...(receipts < all.length ? (["invoice.not_delivered"] as const) : []),
      ],
      after: undefined,
    };
    this.host.requestUpdate();
  }

  readonly clear = (): void => {
    this.#bills.clear();
    this.#error = undefined;
    this.host.requestUpdate();
  };

  refusal() {
    const value = this.#error;
    return value && { value, said: errorText(value, [], []), close: this.clear };
  }
}
