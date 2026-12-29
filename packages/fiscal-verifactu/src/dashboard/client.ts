import type { DashboardRequest } from "@waitron/dashboard-kit";
import type { CertificateValidation } from "../certificate-validate-types.js";

export type CertificateKind = "sello" | "representante";

export interface CertificateCardView {
  /** True where the box may use a certificate; `practice` marks one whose sales are never sent. */
  filing: boolean;
  practice?: true;
  /** The tax agency's answer when a Go live failed with this certificate. */
  goLiveRefusal?: { taxId: string; at: string; rejectionCodes: (string | null)[] };
  revision: string | null;
  timeZone: string;
  installed: null | {
    kind: CertificateKind;
    organisation: string | null;
    taxId: string | null;
    taxIdMatches: boolean | null;
    issuer: string | null;
    validFrom: string;
    validUntil: string;
    /** Calendar days from today to the expiry date, both in `timeZone`. */
    daysLeft: number;
    stage: "warning" | "urgent" | "expired" | null;
    /** By the box's clock; absent once the certificate is valid. */
    notYetValid?: true;
    installedAt: string;
    source: "setup" | "dashboard";
    installedByName: string | null;
    lastAcceptedAt: string | null;
    /** When AEAT accepted this certificate; absent when it was given at first setup. */
    checkedAt?: string;
    /** When AEAT first refused this certificate; absent while it has not. */
    notAcceptedAt?: string;
  };
}

export interface InstallBody {
  pfxBase64: string;
  passphrase: string;
  expectedRevision: string | null;
}

export interface InstallAnswerView {
  outcome: "installed" | "refused";
  reason: string;
  field?: "file" | "passphrase";
  details?: Record<string, string | number>;
}

const PATH = "/management-api/fiscal-certificate";

export class AeatCertificateClient {
  readonly #request: DashboardRequest;

  constructor(request: DashboardRequest) {
    this.#request = request;
  }

  read(): Promise<CertificateCardView> {
    return this.#request<CertificateCardView>(PATH, "GET", undefined, { passive: true });
  }

  validate(expectedRevision: string | null, signal: AbortSignal): Promise<CertificateValidation> {
    return this.#request(
      `${PATH}/validate`,
      "POST",
      { expectedRevision },
      { signal, timeLimitMs: 45_000, activity: "none" },
    );
  }

  install(body: InstallBody): Promise<InstallAnswerView> {
    return this.#request<InstallAnswerView>(PATH, "POST", body);
  }
}
