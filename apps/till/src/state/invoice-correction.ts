import type { TillApi } from "../api/client.js";
import type { GiveBackView } from "../api/give-back-types.js";
import type {
  InvoiceCorrectionCashGiven,
  InvoiceCorrectionCashRequest,
} from "../api/invoice-correction-types.js";
import { refusalOf } from "./bill-payment.js";
import {
  fail,
  scopePrefix,
  stillSaved,
  tenderRefundAmount,
  withJournalStorage,
  writeVerified,
  type TenderRefundScope,
  type TenderRefundSession,
} from "./tender-refund.js";

type Override = InvoiceCorrectionCashRequest["override"];
export type CashAsk = Pick<
  InvoiceCorrectionCashRequest,
  "amount" | "tenderId" | "cashInstead" | "drawer"
>;
type CorrectionApi = Pick<TillApi, "giveInvoiceCorrectionCash">;
type Saved<T> = T & { submissionId: string };
const CASH_ENTRY = "invoice-correction-cash";

const codeOf = (error: unknown) =>
  error && typeof error === "object" && "code" in error ? error.code : undefined;
const statusOf = (error: unknown) =>
  error && typeof error === "object" && "status" in error ? error.status : undefined;

const money = (value: string) => tenderRefundAmount(value) ?? value;
const cashFingerprint = (ask: CashAsk) =>
  JSON.stringify([money(ask.amount), ask.tenderId, ask.cashInstead, ask.drawer]);

/**
 * Saves each request's submission id in the refund journal before sending, so an unknown answer is
 * replayed with it. The server checks the session, the device, authorization and trading before it
 * recognises a repeat, so only a refusal of a first send, or a correction refusal or
 * `tender.refunded_elsewhere` (which come after that recognition, or name a correction that does not
 * exist), proves the request did nothing and releases its id. One send at a time, as in
 * `TenderRefundSession`.
 */
export class InvoiceCorrectionSession {
  #busy = false;
  constructor(
    private readonly scope: TenderRefundScope,
    private readonly api: CorrectionApi,
    private readonly storage?: Storage,
  ) {}

  #key(correctionId: string): string {
    return `${scopePrefix(this.scope)}${JSON.stringify([CASH_ENTRY, correctionId])}`;
  }

  #read<T>(key: string): Saved<T> | null {
    return withJournalStorage(this.storage, (storage) => {
      const raw = storage.getItem(key);
      if (raw === null) return null;
      const saved = JSON.parse(raw) as { version: unknown; request: Saved<T> };
      if (saved.version !== 1 || typeof saved.request.submissionId !== "string")
        return fail("storage");
      return saved.request;
    });
  }

  #forget(key: string, submissionId: string): void {
    if (stillSaved(() => this.#read(key)?.submissionId, submissionId))
      withJournalStorage(this.storage, (storage) => storage.removeItem(key));
  }

  async #send<T extends object, R>(
    key: string,
    ask: T,
    fingerprint: (ask: T) => string,
    send: (request: Saved<T>) => Promise<R>,
    saleId?: string,
  ): Promise<R> {
    if (this.#busy) return fail("busy");
    this.#busy = true;
    try {
      return await this.#sendOnce(key, ask, fingerprint, send, saleId);
    } finally {
      this.#busy = false;
    }
  }

  async #sendOnce<T extends object, R>(
    key: string,
    ask: T,
    fingerprint: (ask: T) => string,
    send: (request: Saved<T>) => Promise<R>,
    saleId?: string,
  ): Promise<R> {
    let request = this.#read<T>(key);
    const fresh = request === null;
    if (request !== null) {
      if (fingerprint(request) !== fingerprint(ask)) return fail("locked");
    } else {
      request = { ...ask, submissionId: crypto.randomUUID() };
      const value = JSON.stringify({ version: 1, request, saleId });
      withJournalStorage(this.storage, (storage) => writeVerified(storage, key, value));
    }
    try {
      const result = await send(request);
      this.#forget(key, request.submissionId);
      return result;
    } catch (error) {
      const code = codeOf(error);
      const status = statusOf(error);
      if (
        // `invoice_correction.*` as in the card leg, and the others, which the cash route raises only
        // after its submission lookup.
        (typeof code === "string" &&
          (code.startsWith("invoice_correction.") ||
            code.startsWith("sale.correction_") ||
            code === "drawer.assignment_changed" ||
            code === "tender.refunded_elsewhere")) ||
        (fresh && typeof status === "number" && status < 500)
      )
        this.#forget(key, request.submissionId);
      throw error;
    }
  }

  savedCash(correctionId: string): Saved<CashAsk> | null {
    return this.#read(this.#key(correctionId));
  }

  /** The correction a saved cash press was made on from the receipt `saleId`. An entry that cannot
   * be read is passed over. */
  savedCashOn(saleId: string): string | undefined {
    const prefix = scopePrefix(this.scope);
    const entries = withJournalStorage(this.storage, (storage) =>
      Array.from({ length: storage.length }, (_, index) => storage.key(index))
        .filter((key): key is string => key?.startsWith(`${prefix}["${CASH_ENTRY}",`) === true)
        .map((key) => [key, storage.getItem(key)!] as const),
    );
    for (const [key, raw] of entries) {
      try {
        this.#read(key);
        if ((JSON.parse(raw) as { saleId?: unknown }).saleId === saleId)
          return (JSON.parse(key.slice(prefix.length)) as [string, string])[1];
      } catch {
        continue;
      }
    }
    return undefined;
  }

  /** `saleId`: the receipt staff opened, saved beside the request and never sent. */
  giveCash(
    correctionId: string,
    ask: CashAsk,
    override?: Override,
    saleId?: string,
  ): Promise<InvoiceCorrectionCashGiven> {
    return this.#send(
      this.#key(correctionId),
      ask,
      cashFingerprint,
      (request) =>
        this.api.giveInvoiceCorrectionCash(correctionId, {
          ...request,
          ...(override && { override }),
        }),
      saleId,
    );
  }
}

/** The receipt as the Refund window opens on it. When nothing is under way but this person's press
 * on a refund that has since ended is still saved under `saleId`, that refund is returned as
 * `underWay`. */
export async function readRefundWithLost(window: {
  api: Pick<TillApi, "readGiveBack" | "getInvoiceCorrection">;
  saleId: string;
  corrections: InvoiceCorrectionSession;
  refunds: TenderRefundSession;
  cancelCollectionId?: string;
  fill: object | null;
}): Promise<GiveBackView> {
  const { api, saleId, corrections, refunds } = window;
  const view = await api.readGiveBack(saleId, {});
  if (view.underWay !== null || window.cancelCollectionId || window.fill !== null) return view;
  try {
    const lost =
      corrections.savedCashOn(saleId) ?? refunds.read(saleId)?.request.invoiceCorrectionId;
    if (lost === undefined) return view;
    const underWay = await api.getInvoiceCorrection(lost, {});
    return underWay.state === "open" ? view : { ...view, underWay };
  } catch (error) {
    if (refusalOf(error).code === "network") throw error;
    return view;
  }
}
