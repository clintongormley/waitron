import type { DashboardRequest } from "@waitron/dashboard-kit";

// The SumUp panel's HTTP face over the generic payments routes (`apps/server/src/payments-api.ts`).
// These are LOCAL copies of the routes' JSON shapes, never imported from the server (a browser bundle
// must not drag `@waitron/db` and Node builtins in). The API key never reaches the browser — every
// pairing call goes through the server, which reads the sealed credential itself.

/** The connect response — only the merchant name to confirm, NEVER a secret (the route strips them). */
export interface ConnectResult {
  merchantName: string;
}

/** One pickable merchant from a `payment.provider_merchant_ambiguous` rejection — code and name are
 * not secrets, so the form offers a picker and re-submits with the chosen `merchantCode`. */
export interface AmbiguousMerchant {
  code: string;
  merchantName: string;
}

/** The `POST /management-api/payments/readers` response for SumUp: the new row id and whether the
 * device already confirmed (`paired`) or the screen must poll (`processing`). */
export interface AddReaderResult {
  id: string;
  status: "paired" | "processing";
}

/** A reader's live status as `GET /management-api/payments/readers/:id/status` returns it. The panel
 * waits on `pairingStatus` reaching `"paired"` — pairing completion, DISTINCT from device connectivity
 * (`online`): a reader can pair and then be briefly offline within the code's window. */
export interface ReaderStatus {
  online: boolean;
  batteryPercent?: number;
  connection?: string;
  activity?: string;
  firmwareVersion?: string;
  lastSeenAt?: string;
  model?: string;
  serial?: string;
  unreachable?: boolean;
  pairingStatus?: "processing" | "paired";
}

/** The SumUp connect-form payload: the API key and (on the
 * multi-merchant re-submit) the chosen merchant code. */
export interface SumUpConnectPayload {
  apiKey: string;
  merchantCode?: string;
}

/** Above SumUp's worst case, two calls in turn of 20 seconds each (`timeoutMs` in src/sumup-client.ts). */
const SUMUP_LIMIT_MS = 50_000;

/** The SumUp routes as a small class over an injected {@link DashboardRequest}. The connect form and
 * the add-reader dialog each build one from the `request` the panel passes them. */
export class SumUpPaymentsClient {
  readonly #request: DashboardRequest;

  constructor(request: DashboardRequest) {
    this.#request = request;
  }

  /** `POST /management-api/payments/providers/sumup/connect` — verify the key, seal it, return the
   * merchant name. Rejects with `payment.provider_merchant_ambiguous` (carrying `{ merchants }`) when
   * the key spans several merchants and `merchantCode` is absent. */
  connect(payload: SumUpConnectPayload): Promise<ConnectResult> {
    return this.#request<ConnectResult>(
      "/management-api/payments/providers/sumup/connect",
      "POST",
      payload,
      { timeLimitMs: SUMUP_LIMIT_MS },
    );
  }

  /** `POST /management-api/payments/readers` — pair a reader by its on-device code. */
  addReader(input: { name: string; code: string }): Promise<AddReaderResult> {
    return this.#request<AddReaderResult>(
      "/management-api/payments/readers",
      "POST",
      {
        providerId: "sumup",
        ...input,
      },
      { timeLimitMs: SUMUP_LIMIT_MS },
    );
  }

  /** `GET /management-api/payments/readers/:id/status` — the reader's live status (online + pairing). */
  readerStatus(id: string): Promise<ReaderStatus> {
    return this.#request<ReaderStatus>(
      `/management-api/payments/readers/${id}/status`,
      "GET",
      undefined,
      { timeLimitMs: SUMUP_LIMIT_MS },
    );
  }

  /** `DELETE /management-api/payments/readers/:id` — remove the reader row. */
  deleteReader(id: string): Promise<unknown> {
    return this.#request<unknown>(`/management-api/payments/readers/${id}`, "DELETE", undefined, {
      timeLimitMs: SUMUP_LIMIT_MS,
    });
  }
}

/** Read the pickable merchant list off a `payment.provider_merchant_ambiguous` rejection (the request
 * primitive carries the envelope's `params` through). Returns `[]` when the shape is unexpected. */
export function ambiguousMerchants(error: unknown): AmbiguousMerchant[] {
  const params = (error as { params?: { merchants?: AmbiguousMerchant[] } }).params;
  return params?.merchants ?? [];
}
