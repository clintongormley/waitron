import type { DashboardRequest } from "@waitron/dashboard-kit";
import {
  parseCertificateDiagnosisResult,
  type CertificateDiagnosisRequest,
  type CertificateDiagnosisResult,
} from "../certificate-diagnosis-contract.js";

export type CertificateKind = "sello" | "representante";

export interface CertificateCardView {
  /** True where the box may use a certificate; `practice` marks one whose sales are never sent. */
  filing: boolean;
  practice?: true;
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

export interface CertificateValidateView {
  reason:
    | "valid"
    | "expired"
    | "not_yet_valid"
    | "other_taxpayer"
    | "not_accepted"
    | "aeat_refused"
    | "unreadable"
    | "unreachable"
    | "closed"
    | "aeat_fault"
    | "aeat_http"
    | "check_failed";
  /** `YYYY-MM-DD`, with `expired` and `not_yet_valid` only. */
  date?: string;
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

  async diagnose(
    body: CertificateDiagnosisRequest,
    signal: AbortSignal,
  ): Promise<CertificateDiagnosisResult> {
    return parseCertificateDiagnosisResult(
      await this.#request(`${PATH}/diagnose`, "POST", body, {
        signal,
        timeLimitMs: 35_000,
        sessionErrors: "caller",
        activity: "none",
      }),
    );
  }

  validate(expectedRevision: string | null, signal: AbortSignal): Promise<CertificateValidateView> {
    return this.#request(
      `${PATH}/validate`,
      "POST",
      { expectedRevision },
      { signal, timeLimitMs: 45_000 },
    );
  }

  install(body: InstallBody): Promise<InstallAnswerView> {
    return this.#request<InstallAnswerView>(PATH, "POST", body);
  }
}
