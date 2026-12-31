import {
  BOX_WORK_LIMIT_MS,
  type DashboardRequest,
  type RequestOptions,
} from "@waitron/dashboard-kit";
import type { ReportDialogCloud } from "@waitron/ui/src/components/wt-report-dialog.js";
import { OrdersApi } from "./orders-api.js";

const savedReports = "/management-api/problem-reports/saved";

export interface SavedReport {
  reportId: string;
  description: string;
  time: number;
  deviceName: string;
  fromBox?: true;
}

interface CloudInstallation {
  revision: number;
  lastContactAt: string | null;
  leaseExpiresAt: string | null;
  services: {
    service: "remote_access" | "continuous_backup" | "retained_snapshots" | "content_translation";
    state: "unconfigured" | "provisioning" | "ready" | "failed";
    health: "unknown" | "healthy" | "degraded" | "failed";
    failure: string | null;
    observedAt: string | null;
  }[];
}

export interface CloudConnectionStatus {
  skippedMenus?: string[];
  endingMenus?: { menu: string; address: string }[];
  errorReportsEnabled?: boolean;
  errorReportExample?: string;
  sameTabSignIn?: boolean;
  isRemote?: boolean;
  remoteAccessEnabled?: boolean;
  outsideDashboardEnabled?: boolean;
  outsideDashboardAddressAssigned?: boolean;
  outsideDashboardHostname?: string;
  remoteAccessPlanRequired?: true;
  /** The last press ends the preparation box's connection. */
  replacesPreparation?: true;
  automaticGoLive?:
    | "waiting"
    | "refused"
    | "billing_business_change"
    | "permission_denied"
    | "backup_settings_missing";
  replacementEligible?: boolean;
  replacementPending?: boolean;
  replacementError?: string | null;
  replacementApproval?: null | { requestId: string; code: string; openCloudUrl: string };
  replacement?: null | {
    requestId: string;
    pointId: string | null;
    venueId: string;
    oldInstallationId: string;
    nodeId: string;
    environment: "test";
    publicKey: string;
    peerPublicKey: string;
    state: "awaiting_owner" | "complete";
    expiresAt: string;
    legalBusinessName: string;
    registration: CloudConnectionStatus["registration"] | null;
  };
  installation?: CloudInstallation &
    (
      | { state: "pending" | "active" | "unavailable" }
      | {
          state: "revoked";
          emergencyChartUnconfirmed?: true;
          /** Another box has replaced this real one. */
          replaced?: true;
          demoExpired?: true;
          /** The restaurant went live on another box. */
          wentLive?: true;
        }
    );
  demo?: true;
  configured: boolean;
  isPrimary: boolean;
  state: "not_connected" | "awaiting_cloud" | "awaiting_local" | "complete";
  refusal?: "venue_in_other_business";
  code: string;
  openCloudUrl?: string;
  requestId?: string;
  expiresAt?: string;
  venueId?: string;
  environment?: "test" | "production";
  organisationId?: string;
  legalBusinessId?: string;
  /** The venue's own name; `legalBusinessName` is its taxpayer's. */
  venueName?: string;
  legalBusinessName?: string;
  registration?: {
    venueId: string;
    installationId: string;
    organisationId: string;
    legalBusinessId: string;
  };
  /** Configured Cloud origin + `/signup`, while the venue is not connected. */
  signupUrl?: string;
  /** Configured Cloud origin + `/account`, while connected and Cloud access has not been stopped. */
  accountUrl?: string;
}

export interface CloudOwnerRecoveryRequest {
  requestId: string;
  accountId: string;
  email: string;
  organisationId: string;
  legalBusinessId: string;
  venueId: string;
  installationId: string;
  publicKey: string;
  environment: "test" | "production";
  countryCode: "ES";
  expiresAt: string;
}

export interface CloudEmergency {
  asOf: string;
  stale: boolean;
  emergency:
    | {
        status: "ready";
        open: boolean;
        closedReason:
          null | "setting_off" | "level_inactive" | "no_payment_method" | "not_provisioned";
        address: string | null;
      }
    | { status: "unavailable"; reason: "state_not_ready" };
  prices: CloudBilling["prices"];
}

export interface CloudEmergencyPerson {
  personId: string;
  displayName: string;
  hasAuthenticator: boolean;
}
type CloudLevel = "registered" | "connected" | "hosted";
/** `GET /management-api/cloud/billing`: Cloud's "Venue billing display, version 1", checked by
 * the server (`apps/server/src/cloud-billing.ts`). Display only. */
export interface CloudBilling {
  asOf: string;
  calendarTimeZone: string;
  billing:
    | {
        status: "ready";
        level: CloudLevel;
        state: "trial" | "active" | "payment_failing" | "lapsed";
        period: null | {
          kind: "trial" | "paid";
          level: Exclude<CloudLevel, "registered">;
          from: string;
          /** The first day the period excludes. */
          until: string;
          coversAsOf: boolean;
        };
      }
    | { status: "unavailable"; reason: "state_not_ready" };
  prices:
    | {
        status: "published";
        revision: number;
        effectiveFrom: string;
        currency: "EUR";
        taxExclusive: true;
        vatRateBasisPoints: number;
        registeredMonthlyCents: 0;
        connectedMonthlyCents: number;
        hostedMonthlyCents: number;
        hostedDayDivisor: 30;
      }
    | { status: "unavailable"; reason: "not_published" };
  accountUrl: string;
}

export type CustomerMenuCloudStatus =
  | { status: "ready"; origin: string }
  | { status: "disconnected" | "remote_off" | "plan_required" | "waiting" | "unavailable" };

export class CloudApi extends OrdersApi {
  readonly #request: DashboardRequest;
  constructor(request: DashboardRequest) {
    super(request);
    this.#request = request;
  }
  protected boxWork<T>(
    path: string,
    method: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    return this.#request<T>(path, method, body, { ...options, timeLimitMs: BOX_WORK_LIMIT_MS });
  }
  saveProblemReport(
    file: { reportId: string; text: string; description: string },
    signal: AbortSignal,
  ): Promise<void> {
    return this.#request("/management-api/problem-reports", "POST", file, { signal });
  }
  previewProblemReport(signal: AbortSignal): ReturnType<ReportDialogCloud["previewProblemReport"]> {
    return this.#request("/management-api/problem-reports/preview", "GET", undefined, {
      passive: true,
      signal,
    });
  }
  sendProblemReport(
    id: string,
    signal: AbortSignal,
    description?: string,
  ): ReturnType<ReportDialogCloud["sendProblemReport"]> {
    return this.#request(
      `/management-api/problem-reports/${encodeURIComponent(id)}/send`,
      "POST",
      description === undefined ? undefined : { description },
      { signal },
    );
  }
  getSavedReports(signal?: AbortSignal): Promise<SavedReport[]> {
    return this.#request(savedReports, "GET", undefined, { passive: true, signal });
  }
  getSavedReport(id: string, signal?: AbortSignal): Promise<{ text: string }> {
    return this.#request(`${savedReports}/${encodeURIComponent(id)}`, "GET", undefined, {
      passive: true,
      signal,
    });
  }
  deleteSavedReport(id: string): Promise<void> {
    return this.#request(`${savedReports}/${encodeURIComponent(id)}/delete`, "POST");
  }
  getProblemDescriptions(
    signal?: AbortSignal,
  ): Promise<{ reportId: string; description: string; time: number }[]> {
    return this.#request("/management-api/problem-reports/descriptions", "GET", undefined, {
      passive: true,
      signal,
    });
  }
  decideProblemDescription(id: string, decision: "send" | "discard"): Promise<void> {
    return this.#request(
      `/management-api/problem-reports/descriptions/${encodeURIComponent(id)}/${decision}`,
      "POST",
    );
  }
  // ── Backup admin ──────────────────────────────────────────────────────────────────────────────────

  refreshCloudConnection(): Promise<CloudConnectionStatus> {
    return this.boxWork("/management-api/cloud/refresh", "POST", {});
  }
  setCloudErrorReports(enabled: boolean): Promise<{ enabled: boolean }> {
    return this.#request("/management-api/cloud/error-reports", "POST", { enabled });
  }
  getOutsideDashboardMail(): Promise<{ emailAvailable: boolean }> {
    return this.#request("/management-api/cloud/outside-dashboard/mail", "GET", undefined, {
      passive: true,
    });
  }
  setOutsideDashboard(
    enabled: boolean,
    outside = false,
  ): Promise<{ outsideDashboardEnabled: boolean; isRemote: boolean }> {
    return this.boxWork(
      "/management-api/cloud/outside-dashboard",
      "POST",
      { enabled },
      outside && !enabled ? { refusals: "envelope" } : undefined,
    );
  }
  setCloudRemoteAccess(enabled: boolean, outside = false): Promise<CloudConnectionStatus> {
    return this.boxWork(
      "/management-api/cloud/remote-access",
      "POST",
      { enabled },
      outside && !enabled ? { refusals: "envelope" } : undefined,
    );
  }
  revokeCloudConnection(outside = false): Promise<CloudConnectionStatus> {
    return this.boxWork(
      "/management-api/cloud/revoke",
      "POST",
      {},
      outside ? { refusals: "envelope" } : undefined,
    );
  }
  readCloudOwnerRecovery(): Promise<{ requests: CloudOwnerRecoveryRequest[] }> {
    return this.boxWork("/management-api/cloud/owner-recovery/read", "POST", {});
  }
  decideCloudOwnerRecovery(
    action: "approve" | "refuse",
    request: CloudOwnerRecoveryRequest,
  ): Promise<{ requestId: string; state: "approved" | "refused" }> {
    return this.boxWork(`/management-api/cloud/owner-recovery/${action}`, "POST", { request });
  }
  getCustomerMenuCloudStatus(purpose?: "collection"): Promise<CustomerMenuCloudStatus> {
    const query = purpose === "collection" ? "?purpose=collection" : "";
    return this.#request("/management-api/cloud/customer-menu" + query, "GET", undefined, {
      passive: true,
    });
  }
  getCloudStatus(): Promise<CloudConnectionStatus> {
    return this.#request("/management-api/cloud/status", "GET");
  }
  /** `null` when this Cloud does not offer emergency start. */
  getCloudEmergency(): Promise<CloudEmergency | null> {
    return this.#request("/management-api/cloud/emergency", "GET");
  }
  getCloudEmergencyPeople(): Promise<CloudEmergencyPerson[]> {
    return this.#request("/management-api/cloud/emergency/people", "GET");
  }
  /** `null` when this Cloud does not offer the billing display. */
  getCloudBilling(): Promise<CloudBilling | null> {
    return this.#request("/management-api/cloud/billing", "GET");
  }
  startCloudSignIn(tab: string): Promise<{ authorizationUrl?: string }> {
    return this.boxWork("/management-api/cloud/sign-in/start", "POST", { tab });
  }
  startCloudConnection(restart = false): Promise<CloudConnectionStatus> {
    return this.boxWork("/management-api/cloud/start", "POST", { restart });
  }
  reconnectCloudConnection(refusedRequestId?: string): Promise<CloudConnectionStatus> {
    const body = { reconnect: true, refusedRequestId };
    return this.boxWork("/management-api/cloud/start", "POST", body);
  }
  checkCloudConnection(): Promise<CloudConnectionStatus> {
    return this.boxWork("/management-api/cloud/check", "POST", {});
  }
  prepareCloudReplacement(): Promise<CloudConnectionStatus> {
    return this.boxWork("/management-api/cloud/replacement/prepare", "POST", {});
  }
  reissueCloudReplacement(): Promise<CloudConnectionStatus> {
    return this.boxWork("/management-api/cloud/replacement/reissue", "POST", {});
  }
  checkCloudReplacement(): Promise<CloudConnectionStatus> {
    return this.boxWork("/management-api/cloud/replacement/check", "POST", {});
  }
  completeCloudConnection(choice: {
    requestId: string;
    organisationId: string;
    legalBusinessId: string;
  }): Promise<CloudConnectionStatus> {
    return this.boxWork("/management-api/cloud/complete", "POST", choice);
  }
}
