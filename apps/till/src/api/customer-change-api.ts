import {
  FullInvoiceReissueApi,
  type WaitingChange,
  type WaitingView,
} from "./full-invoice-reissue-api.js";
import type { CorrectiveChoice, PressedCorrectiveDelivery } from "./give-back-types.js";
import type { InvoiceDeliveryAttempt } from "./invoice-delivery-api.js";
import type { InvoiceRecipient } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import type { ReadOptions, TillRequest } from "./till-request.js";

/** `CustomerChangeView`, `apps/server/src/customer-change.ts`. */
export interface CustomerChangeView {
  /** The customer the invoice's latest version names; null for a sale naming none. */
  customer: InvoiceRecipient | null;
  latestNumber: string;
  offered: boolean;
  /** With `offered`, what stands in its way now; without, the invoice's history. */
  refusal?: { code: string; reason?: string };
  /** Whether a press keeping the customer's identifier moves the invoice too. */
  alwaysMoves: boolean;
  /** Whether a press naming another customer keeps the invoice too, sent as `moveDelivery` says. */
  neverMoves?: true;
  reopened?: true;
  waiting?: WaitingView;
  delivery: CorrectiveChoice;
  /** What the form offers for the new invoice of a move, or for an update under `neverMoves`. */
  moveDelivery: CorrectiveChoice;
}

/** `POST /api/transactions/:saleId/customer-change`; a resend reuses `submissionId`. */
export interface CustomerChangeRequest {
  submissionId: string;
  recipient: InvoiceRecipient;
  /** The read's `latestNumber`: the box refuses the change once the invoice has another. */
  latestNumber: string;
  correctiveDelivery?: PressedCorrectiveDelivery;
  /** The read said the bill was reopened: the box refuses the change once it no longer is. */
  reopened?: true;
  override?: { personId: string; pin: string };
}

export interface CustomerChangeDocument {
  saleId: string;
  number: string;
  customer: string | null;
  sent: InvoiceDeliveryAttempt | null;
}

/** `CustomerChangeOutcome`, `apps/server/src/customer-change.ts`. */
export type CustomerChangeOutcome =
  | { kind: "details"; corrective: CustomerChangeDocument }
  | {
      kind: "reissued";
      corrective: CustomerChangeDocument;
      invoice: CustomerChangeDocument;
    };

export class CustomerChangeApi extends FullInvoiceReissueApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  readCustomerChange(saleId: string, options: ReadOptions = {}): Promise<CustomerChangeView> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/customer-change`,
      "GET",
      undefined,
      options.signal,
    );
  }
  changeCustomer(
    saleId: string,
    request: CustomerChangeRequest,
    options: ReadOptions = {},
  ): Promise<CustomerChangeOutcome | WaitingChange> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/customer-change`,
      "POST",
      request,
      options.signal,
    );
  }
}
