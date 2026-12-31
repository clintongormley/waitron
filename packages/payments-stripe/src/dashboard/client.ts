import type { DashboardRequest } from "@waitron/dashboard-kit";

// The browser keeps local copies of the route shapes mounted by `mountPaymentsApi`
// so the bundle can load without server code.

export interface ConnectResult {
  merchantName: string;
}

/** The `POST /management-api/payments/readers` response for Stripe: the new row id; Stripe verifies
 * the reader once at add, so it comes back `paired`. */
export interface AddReaderResult {
  id: string;
  status: "paired" | "processing";
}

export interface StripeConnectPayload {
  secretKey: string;
  webhookSecret: string;
  successUrl: string;
  cancelUrl: string;
}

/** Above Stripe's three tries of 80 seconds each, with the pauses between them. */
const STRIPE_LIMIT_MS = 260_000;

export class StripePaymentsClient {
  readonly #request: DashboardRequest;

  constructor(request: DashboardRequest) {
    this.#request = request;
  }

  connect(payload: StripeConnectPayload): Promise<ConnectResult> {
    return this.#request<ConnectResult>(
      "/management-api/payments/providers/stripe/connect",
      "POST",
      payload,
      { timeLimitMs: STRIPE_LIMIT_MS },
    );
  }

  addReader(input: { name: string; reference: string }): Promise<AddReaderResult> {
    return this.#request<AddReaderResult>(
      "/management-api/payments/readers",
      "POST",
      {
        providerId: "stripe",
        ...input,
      },
      { timeLimitMs: STRIPE_LIMIT_MS },
    );
  }
}
