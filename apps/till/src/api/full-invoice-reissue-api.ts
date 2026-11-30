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
  /** Null when no delivery was recorded. */
  delivery: InvoiceDeliveryAttempt | null;
}

export class FullInvoiceReissueApi extends DraftsApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  /** Files nothing; refused as the write would be. */
  previewFullInvoice(saleId: string): Promise<FullInvoicePreview> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/full-invoice/preview`,
      "POST",
      {},
    );
  }
  makeFullInvoice(
    saleId: string,
    choice: { recipient: FullInvoiceRecipient; delivery: InvoiceDeliveryChoice },
    options: ReadOptions = {},
  ): Promise<FullInvoiceMade> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/full-invoice`,
      "POST",
      { recipient: choice.recipient, delivery: choice.delivery },
      options.signal,
    );
  }
}
