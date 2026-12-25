import type { ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import { limited } from "../api/till-request.js";
import { refusedOnBill, t } from "../i18n/t.js";

type UnprintedDocument = "paid.receipt_failed" | "invoice.not_delivered";
/** What the till calls a bill, and its table when it has one; empty where the till has no name. */
export type BillPlace = { table?: string; bill?: string };

/** Undefined for a full invoice whose original went, or is on its way, some other way. */
async function whatDidNotGo(api: TillApi, billId: string): Promise<UnprintedDocument | undefined> {
  const { signal, done } = limited(3_000);
  const invoice = await api
    .getInvoiceDeliveries(billId, { signal })
    .catch(() => null)
    .finally(done);
  if (invoice === null) return "paid.receipt_failed";
  const went = invoice.history.some(
    ({ designation, status }) =>
      designation === "original" && status !== "failed" && status !== "unknown",
  );
  return invoice.originalCompleted || went ? undefined : "invoice.not_delivered";
}

/** The closed bills whose print the box did not take, and the red box that says so. */
export class UnprintedReceipts {
  #bills: ReadonlyMap<string, BillPlace & { document: UnprintedDocument }> = new Map();
  readonly #newestAsk = new Map<string, BillPlace>();

  constructor(
    private readonly host: Pick<ReactiveControllerHost, "requestUpdate">,
    private readonly placeOf: (billId: string) => BillPlace,
  ) {}

  /** Call as a print is sent; `add` then speaks only if no later ask or accepted print came. */
  asked(billId: string): BillPlace {
    const ask = { ...this.placeOf(billId) };
    this.#newestAsk.set(billId, ask);
    return ask;
  }

  async add(api: TillApi, billId: string, ask: BillPlace, current: () => boolean): Promise<void> {
    const wanted = () => current() && this.#newestAsk.get(billId) === ask;
    const document = wanted() ? await whatDidNotGo(api, billId) : undefined;
    if (document && wanted()) this.#show([...this.#bills, [billId, { ...ask, document }]]);
  }

  remove(billId: string): void {
    this.#newestAsk.delete(billId);
    if (this.#bills.has(billId)) this.#show([...this.#bills].filter(([id]) => id !== billId));
  }

  readonly clear = (): void => this.#show([]);

  #show(bills: [string, BillPlace & { document: UnprintedDocument }][]): void {
    this.#bills = new Map(bills);
    this.host.requestUpdate();
  }

  refusal() {
    const all = [...this.#bills.values()];
    const places = new Set(all.map(({ table, bill }) => table ?? bill));
    const said = [...places].map((place) => {
      const bills = all.filter(({ table, bill }) => (table ?? bill) === place);
      const receipts = bills.filter((each) => each.document === "paid.receipt_failed").length;
      const words = [
        receipts > 0 && t(receipts > 1 ? "paid.receipts_failed" : "paid.receipt_failed") + ".",
        receipts < bills.length && t("invoice.not_delivered") + ".",
      ];
      const name = bills.length > 1 ? place : bills[0]!.bill;
      return refusedOnBill(name, words.filter(Boolean).join(" "));
    });
    if (all.length > 0) return { value: this.#bills, said: said.join(" "), close: this.clear };
  }
}
