import type { RecipientIdentifierType } from "@waitron/country";
import { DraftsApi } from "./drafts-api.js";
import type { InvoiceDeliveryAttempt, InvoiceDeliveryChoice } from "./invoice-delivery-api.js";
import type { ReadOptions, TillRequest } from "./till-request.js";

/** What a receipt stands at now, as its full invoice would repeat it
 * (`apps/server/src/full-invoice-reissue-api.ts`). */
export interface FullInvoicePreview {
  number: string;
  total: string;
  lines: unknown[];
  operationDay: string;
  /** Its bill is reopened, so the full invoice waits for the close. */
  reopened?: true;
  waiting?: WaitingView<InvoiceDeliveryChoice>;
}

/** The customer already waiting for a reopened bill to close, and how staff chose to send their
 * invoice, unless by email (`WaitingView`, `apps/server/src/waiting-customer-change.ts`). */
export interface WaitingView<Way = unknown> {
  customer: FullInvoiceRecipient;
  delivery?: Way;
}

/** What a change on a reopened bill answers, having filed nothing: a repeated request gets its first
 * answer again, so it does not say who waits now. */
export interface WaitingChange {
  kind: "waiting" | "changed_back";
}

export interface FullInvoiceRecipient {
  taxId: string;
  legalName: string;
  address: string;
  countryCode: string;
  identifierType?: RecipientIdentifierType;
  identifierCountryCode?: string;
}

/** `FullInvoiceReissueAnswer`, `apps/server/src/full-invoice-reissue-api.ts`. */
export interface FullInvoiceMade {
  invoiceSaleId: string;
  invoiceNumber: string;
  creditSaleId: string;
  creditNumber: string;
  /** Null when nothing was queued. */
  delivery: InvoiceDeliveryAttempt | null;
}

export class FullInvoiceReissueApi extends DraftsApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  /** Files nothing; refused as the write would be. */
  previewFullInvoice(saleId: string, options: ReadOptions = {}): Promise<FullInvoicePreview> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/full-invoice/preview`,
      "POST",
      {},
      options.signal,
    );
  }
  makeFullInvoice(
    saleId: string,
    /** No recipient takes back the full invoice waiting for its reopened bill to close. */
    choice:
      | { recipient: FullInvoiceRecipient; delivery: InvoiceDeliveryChoice; reopened?: boolean }
      | { recipient: null; reopened: true },
    options: ReadOptions = {},
  ): Promise<FullInvoiceMade | WaitingChange> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/full-invoice`,
      "POST",
      choice,
      options.signal,
    );
  }
}
