import type { DashboardRequest } from "@waitron/dashboard-kit";
import type { FilingOverviewAnswer } from "../filing-overview-types.js";

const PATH = "/management-api/fiscal-filing";

export interface DescriptionCorrection {
  kind: "record-correction";
  registroId: string;
  /** One per dialog opening, so sending again is answered from the decision already saved. */
  actionKey: string;
  reason: string;
  facts: { description: string };
}

/** Replaces an invoice AEAT refused for a future date, or issues such a correction again; the
 * server takes every amount from its own records. */
export interface ReplacementInvoice {
  kind: "replacement-invoice" | "repeat-correction";
  registroId: string;
  actionKey: string;
  reason: string;
  /** The day the sale really happened, `YYYY-MM-DD`; a repeat takes none. */
  operationDate?: string;
}

/** `sent` answers a replacement only: `"email"` while the box is emailing it, or has emailed it,
 * to the customer; `"print"` while it is printing or once it printed. */
export interface PutRightAnswer {
  sent?: "email" | "print" | null;
}

export class FiscalFilingClient {
  readonly #request: DashboardRequest;

  constructor(request: DashboardRequest) {
    this.#request = request;
  }

  /** `all` reads every open case. The page's own reads, Refresh's too, are passive, so an open tab
   * does not keep a session alive. */
  read({ all }: { all: boolean }, passive = !all): Promise<FilingOverviewAnswer> {
    const path = all ? `${PATH}?cases=all` : PATH;
    return passive
      ? this.#request<FilingOverviewAnswer>(path, "GET", undefined, { passive })
      : this.#request<FilingOverviewAnswer>(path, "GET");
  }

  putRight(body: DescriptionCorrection | ReplacementInvoice): Promise<PutRightAnswer> {
    return this.#request<PutRightAnswer>("/management-api/fiscal-records/remedy", "POST", body);
  }
}
