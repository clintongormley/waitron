import { readDownload, type StorageBackup } from "./restore-storage.js";
import { currentLocale } from "../i18n/t.js";
import type { StarterStaffLanguage } from "@waitron/shared";
import type { RecoveryOperationBinding } from "@waitron/module/src/setup-contract.js";
import type {
  CloudAddressOperation,
  CloudAddressReply,
  RegisteredAddressParts,
} from "@waitron/country-packs";
import { sendBackupFile, type UploadedBackup } from "./backup-upload.js";
import { firstSetupHeaders } from "./first-setup-types.js";
import type {
  FirstSetupOwner,
  FirstSetupState,
  FirstSetupOwnership,
  FirstSetupStatus,
  FirstSetupUpdate,
  FirstSetupPublicRequest,
  FirstSetupProvisionBody,
  FirstSetupInspection,
  FirstSetupResolutionSnapshot,
} from "./first-setup-types.js";

// Local copies of the server's JSON shapes: a runtime import of `@waitron/provisioning` would pull
// its barrel, and `@waitron/db` through it, into the browser bundle.

export type FetchLike = typeof fetch;

export interface SetupStatus {
  liveRestoreOnly?: boolean;
  savedBucket?: Omit<RecoveryBucket, "secretAccessKey">;
  installationOrigin?: "usb";
  provisioned: boolean;
  environment: "production" | "preproduction";
  developmentMode?: boolean;
  cloudSignInAvailable?: boolean;
  demoCloudSignInAvailable?: boolean;
  /** Where this box can sign in to Cloud, sent only when Setup is open at another address. */
  cloudSignInAddress?: string;
  /** This box's short name, `box-` and four characters, sent with `cloudSignInAvailable`. */
  boxName?: string;
  errorReportExample?: string;
  needs: string[];
  operationBlocked?: boolean;
  interruptedAdopt?: { contactUrl?: string };
  operation?: {
    id: string;
    kind: "provision" | "adopt" | "restore" | "import";
    phase:
      | "started"
      | "venue_committed"
      | "content_seeded"
      | "identity_established"
      | "membership_seeded"
      | "secret_sealed"
      | "publishing"
      | "complete";
    updatedAt: string;
  };
}

/** Sent in plain text: the server hashes `pin` and `password` (`apps/server/src/setup-provision-input.ts`). */
export interface AdminDraft {
  firstNames: string;
  lastNames: string;
  displayName: string;
  email: string;
  pin: string;
  password: string;
}

export interface VenueDraft {
  country: string;
  taxId: string;
  legalName: string;
  taxpayerDomicile: string | null;
  seriesCode: string;
  fullSeriesCode: string;
  correctiveSeriesCode: string;
  fullCorrectiveSeriesCode: string;
  admin: AdminDraft;
  name: string;
  fiscalTerritory: string;
  invoiceLocales: string[];
  staffLanguage?: StarterStaffLanguage;
  addressLine1: string;
  addressLine2: string | null;
  postalCode: string;
  city: string;
  province: string;
  timeZone: string;
  dayCutover: string;
}

export interface CertificateIdentity {
  person?: { legalName: string; taxId: string };
  taxId: string | null;
  legalName: string | null;
}

export interface AeatCertDraft {
  pfxBase64: string;
  passphrase: string;
}

export interface EmailSettingsDraft {
  server: string;
  port: number;
  encryption: "starttls" | "tls";
  user: string;
  password: string;
  from: string;
}

export const SMTP_TEST_CODES = [
  "email.test_host_not_found",
  "email.test_connection_refused",
  "email.test_starttls_refused",
  "email.test_tls_refused",
  "email.test_certificate_untrusted",
  "email.test_login_refused",
  "email.test_login_required",
  "email.test_timeout",
  "email.test_refused",
] as const;
export type SmtpTestCode = (typeof SMTP_TEST_CODES)[number];

export type EmailTestResult = { accepted: true } | { accepted: false; code: SmtpTestCode };

/** The registered address as the venue form holds it. Kept in the draft so Back keeps line 2, and
 * never sent: the server takes the joined `venue.taxpayerDomicile`. */
export interface RegisteredAddressDraft extends RegisteredAddressParts {
  sameAsVenue: boolean;
}

export type CloudResult = "yes" | "no" | "not_yet";
export type CloudStaffEmailStatus = "available" | "unavailable" | "expired";

export interface ProvisionBody {
  demoCloudSignIn?: true;
  /** Without it, saving a Prepare venue does not connect the account that signed in. */
  prepareCloudSignIn?: true;
  demoVenueNameSource?: "automatic" | "custom";
  registeredAddress?: RegisteredAddressDraft;
  mode: "demo" | "prepare" | "live";
  firstSetup?: { attemptId: string; revision: number };
  configurationImport?: boolean;
  /** Only with `configurationImport`: the venue takes a different tax ID from the export's. */
  newTaxpayer?: boolean;
  venue: VenueDraft;
  /** Omitted, not `null`, when no certificate is expected: the server refuses any value it is sent. */
  aeatCert?: AeatCertDraft;
  email?: EmailSettingsDraft;
  errorReportsEnabled?: boolean;
}

export interface ProvisionResult {
  provisioned: true;
  restarting: true;
  recoveryPackPdf?: string;
  /** The venue's new master key as printed, and its name; answered once, never stored here. */
  masterKey?: string;
  masterKeyName?: string;
  /** Whether Cloud sends; answered only when setup was given no mail server. */
  cloudEmail?: boolean;
  /** This box's own address, which its label's QR opens. */
  contactUrl?: string;
}

export interface AdoptOutcome {
  adopted: true;
  /** This box's own address, which its label's QR opens. */
  contactUrl?: string;
  restarting: true;
}

/** A join's code as the new box first shows it, with the handle that keeps it on this tab. */
export interface JoinStarted {
  code: string;
  /** Measured on the new box's own clock when it answered; the browser's clock plays no part. */
  timeLeftMs: number;
  handle: string;
}

/**
 * `elsewhere`: another page holds this box's join; `replaced`: this page's handle no longer counts.
 * `reason` and `error` are kept as strings: a newer server may send one this page does not know.
 */
export type JoinState =
  | { state: "none" }
  | { state: "elsewhere"; primaryUrl?: string }
  | { state: "replaced"; primaryUrl?: string }
  | {
      state: "waiting";
      code: string;
      primaryUrl: string;
      timeLeftMs: number;
      /** This box's Join reached the main box. */
      confirmed: boolean;
    }
  | { state: "approved" }
  | { state: "ended"; reason: string; primaryUrl?: string }
  | { state: "failed"; error: string };

export interface ResetOutcome {
  resetStaged: true;
  restarting: true;
}

export interface RestoreOutcome {
  restoreStaged: true;
  restarting: true;
}

/** A backup file on a USB drive the box reads; the box names it, the page never reads it. */
export interface DriveFileChoice {
  drive: string;
  path: string;
}

export type BackupFileChoice = DriveFileChoice | { uploaded: string } | { downloaded: string };

export const uploadedId = (file: BackupFileChoice | undefined): string | undefined =>
  file !== undefined && "uploaded" in file ? file.uploaded : undefined;

export function sameBackupFile(
  a: BackupFileChoice | undefined,
  b: BackupFileChoice | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  if ("uploaded" in a || "uploaded" in b) return uploadedId(a) === uploadedId(b);
  if ("downloaded" in a || "downloaded" in b)
    return "downloaded" in a && "downloaded" in b && a.downloaded === b.downloaded;
  return a.drive === b.drive && a.path === b.path;
}

/** A refusal about the chosen backup file: unreadable on its drive, or refused as a file. */
export function fileRefusal(error: unknown): "unreadable" | "file" | undefined {
  const { code, params } = (error ?? {}) as { code?: unknown; params?: { field?: unknown } };
  if (code === "restore.drive_file_unreadable") return "unreadable";
  if (params?.field === "file") return "file";
  return undefined;
}

export interface DriveBackupFile extends DriveFileChoice {
  size: number;
  takenAt: string;
}

export interface DriveBackupList {
  drives: { drive: string; fileSystem: "vfat" | "exfat" | "ntfs" | "other"; readable: boolean }[];
  /** Newest first. */
  files: DriveBackupFile[];
}

export interface RecoveryRestoreCredentials {
  recoveryOperation: {
    binding: {
      module: string;
      action: string;
      eventId: string;
      sourceId: string;
      targetNodeId: string;
    };
    input: unknown;
  };
  nodeRecoverySecret: string;
  recoveryContext?: {
    selectedSourceId: string;
    oldBoxGone: boolean;
    soleRecovery: boolean;
    successorGone?: boolean;
  };
}

export interface RecoveryPreparationRequest {
  binding: RecoveryRestoreCredentials["recoveryOperation"]["binding"];
  context: NonNullable<RecoveryRestoreCredentials["recoveryContext"]>;
  nodeRecoverySecret: string;
  proposal: unknown;
}
export type RecoveryPreparationSource =
  | ({ kind: "bucket" } & BucketCopy)
  | { kind: "cloud"; pointId: string; masterKey: string }
  | { kind: "staged"; stagedId: string };

export interface RecoveryBucket {
  endpoint?: string;
  bucket: string;
  region: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface BucketCopy {
  bucket: RecoveryBucket;
  masterKey: string;
}

export interface BucketRestoreBody extends BucketCopy, RecoveryRestoreCredentials {
  selectedSourceId: string;
  oldBoxGone: boolean;
  venueConfirmed: string | null;
}

export interface CloudRecoveryView {
  checking?: string;
  monthsToCheck?: {
    id: string;
    venueId: string;
    capturedAt: string;
    status: "unchecked" | "checking" | "failed" | "damaged";
  }[];
  version?: 2;
  requestId: string;
  code: string;
  openCloudUrl: string;
  expiresAt: string;
  state: "awaiting_owner" | "approved" | "expired";
  point?: {
    id: string;
    venueId: string;
    capturedAt: string;
    modules: Record<string, number>;
    kind?: "continuous" | "weekly" | "monthly";
  };
  points?: NonNullable<CloudRecoveryView["point"]>[];
  selectionNotice?: "stale" | "fixed" | "approve_again";
}

export interface RecoveryBackupPreview {
  readonly successorNodeId?: string | null;
  readonly fiscalSelection?: {
    readonly module: string;
    readonly country: string;
    readonly fiscalTerritory: string;
    readonly timeZone: string;
  };
  readonly activationSourceId?: string;
  sourceId: string;
  createdAt: string;
  /** A backup location's newest write, ISO; absent for a backup file. */
  readonly locationWrittenAt?: string;
  /**
   * A backup file's own backup location, only when the box reports it as newer than the
   * file; its settings only over the owner's secure page.
   */
  readonly liveLocation?: { readonly writtenAt: string; readonly bucket?: RecoveryBucket };
  environment: "production" | "preproduction";
  nodeId: string;
  nodeRecoveryKeyName: string | null;
  taxpayer: { legalName: string; taxId: string };
  venueName: string;
}

export const PREVIEW_NULLABLE_VENUE_FIELDS = [
  "addressLine1",
  "postalCode",
  "city",
  "province",
] as const satisfies readonly (keyof VenueDraft)[];
type PreviewNullableVenueField = (typeof PREVIEW_NULLABLE_VENUE_FIELDS)[number];

export interface ConfigurationPreview {
  venue: Omit<VenueDraft, "admin" | PreviewNullableVenueField> &
    Record<PreviewNullableVenueField, string | null>;
  modules: string[];
  stationsWithoutOutput: { name: string; printers: string[]; demo: boolean }[];
  reconnectModules: string[];
}

export type FiscalReadinessResult =
  | {
      status: "accepted" | "rejected" | "uncertain";
      testedAt?: string;
      reply?: { status: number; receivedAt: string; body: string };
      rejections?: { code: string | null; message: string | null }[];
    }
  | { status: "not-applicable" };

export interface ApiError {
  code: string;
  /** `setup.request_invalid` and `venue.detail_invalid` name the refused field in `params.field`. */
  params?: Record<string, unknown>;
  /**
   * Set only when the server answered: `fetch` rejects when nothing is reachable. The wizard uses
   * it to tell a box that answered from one it could not reach.
   */
  status?: number;
  /** The failed response body could not be decoded as JSON. */
  unreadableReply?: true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const joinHeaders = (handle: string | undefined): Record<string, string> =>
  handle === undefined ? {} : { "x-waitron-join-handle": handle };

/**
 * The body is untrusted: a failed response need not carry our envelope, may not be JSON, or may be
 * a literal `null`, which parses. Nothing about it may throw here, or the `status` is lost.
 */
async function apiError(res: Response): Promise<ApiError> {
  const parsed: unknown = await res.json().catch(() => undefined);
  const envelope = isRecord(parsed) && isRecord(parsed.error) ? parsed.error : undefined;
  const code = envelope?.code;
  const params = envelope?.params;
  return {
    code: typeof code === "string" ? code : "server.internal",
    params: isRecord(params) ? params : undefined,
    status: res.status,
    ...(parsed === undefined ? { unreadableReply: true } : {}),
  };
}

const UPLOAD_PATH = "/setup-api/recovery/upload";

/** The box copies or reads the backup file while the request stays open, so a dropped connection
 * is answered as its own code. Each other field is a string or an object, as the box's drive
 * parser takes them. */
async function sendDriveRequest(
  fetchImpl: typeof fetch,
  url: string,
  body:
    | ({ file: BackupFileChoice } & Record<string, unknown>)
    | { bucket: RecoveryBucket; prefix: string; key: string },
  signal?: AbortSignal,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal && { signal }),
    });
  } catch {
    throw { code: "restore.connection_interrupted" } satisfies ApiError;
  }
  if (response.status === 408)
    throw { code: "restore.connection_interrupted", status: 408 } satisfies ApiError;
  return response;
}

const JOIN_COPY_STAGES = ["waiting", "restoring", "older", "ready"] as const;
export type JoinCopyStage = (typeof JOIN_COPY_STAGES)[number];

export interface HandoverStatus {
  operationId: string;
  role: "source" | "destination";
  scenario: "controlled" | "emergency";
  state: string;
  sourceNodeId: string;
  destinationNodeId: string;
  waitingReason: string | null;
  timeZone: string;
  handoverPage?: string;
  copyPlaced?: boolean;
}
/** Left out on an emergency step when the switch's proof cookie stands in. */
export type HandoverSignIn =
  { email: string; password: string; totp?: string } | { passkey: unknown };

export interface EmergencyHandoverPreview {
  sourceNodeId: string;
  destinationNodeId: string;
  sourceServersUrl: string;
  timeZone: string;
  copy: (
    { source: "mirror-copy" } | { source: "selected-backup" | "followed-copy"; sourceId: string }
  ) & {
    identifier: string;
    lastChangeAtMs: number | null;
  };
  /** When this spare finished joining; null when it is not a joined spare. */
  joinedAtMs: number | null;
  operation: { operationId: string; reason: string | null; declaredAtMs: number | null } | null;
}
export interface FollowedCopyTake {
  state: "restarting" | "catching-up" | "taken";
}
export interface EmergencyHandoverDeclaration {
  operationId: string;
  expectedCopy: EmergencyHandoverPreview["copy"];
  signIn: HandoverSignIn | undefined;
  statements: { sourceSwitchedOff: true; noParallelRecovery: true; missingTailAccepted: true };
  reason: string;
  locale: "en" | "es" | "ca-ES" | "ca-ES-valencia" | "gl-ES";
}

/** What the box's watch for another box answering the venue's name last found. */
export type VenueNameState = "other-box-answers" | "no-other-box" | "not-asked" | "ask-failed";

export class SetupApi {
  readonly #baseUrl: string;
  /**
   * Read into a local before calling, so it is called as a free function: called as a method of
   * `this`, the browser's native `fetch` throws "Illegal invocation".
   */
  readonly #fetchImpl: FetchLike;

  constructor(baseUrl = "", fetchImpl: FetchLike = fetch) {
    this.#baseUrl = baseUrl;
    this.#fetchImpl = fetchImpl;
  }

  async handoverStatus(operationId: string, signal?: AbortSignal): Promise<HandoverStatus> {
    const fetchImpl = this.#fetchImpl;
    const response = await fetchImpl(
      this.#baseUrl + `/api/node/handover/${encodeURIComponent(operationId)}`,
      {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        signal,
      },
    );
    if (!response.ok) throw await apiError(response);
    return ((await response.json()) as { body: HandoverStatus }).body;
  }

  /**
   * The main server's own address, from the chart this spare holds; `null` when it names none. With
   * how long the spare has found it silent, by the spare's clock; `null` when it does not know.
   */
  async mainServer(
    signal?: AbortSignal,
  ): Promise<{ mainUrl: string | null; silentForMs: number | null }> {
    const fetchImpl = this.#fetchImpl;
    const response = await fetchImpl(this.#baseUrl + "/api/node/main", {
      method: "GET",
      credentials: "include",
      signal,
    });
    if (!response.ok) throw await apiError(response);
    const body = (await response.json()) as { mainUrl: string | null; silentForMs?: unknown };
    return {
      mainUrl: body.mainUrl,
      silentForMs:
        Number.isSafeInteger(body.silentForMs) && (body.silentForMs as number) >= 0
          ? (body.silentForMs as number)
          : null,
    };
  }

  /** This box's standing in the chart it holds, from its role probe; `null` when the answer names none. */
  async nodeStanding(signal: AbortSignal): Promise<string | null> {
    const fetchImpl = this.#fetchImpl;
    const response = await fetchImpl(this.#baseUrl + "/api/node", {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw await apiError(response);
    const body = (await response.json()) as { standing?: unknown };
    return typeof body.standing === "string" ? body.standing : null;
  }

  /**
   * Where the first copy has got to, from the status a box still joining answers
   * (`mountLatchBoxStatus`); `null` for any other successful answer; rejects on a refusal.
   */
  async joinCopyStage(signal: AbortSignal): Promise<JoinCopyStage | "removed" | null> {
    const fetchImpl = this.#fetchImpl;
    const response = await fetchImpl(this.#baseUrl + "/api/box/status", {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw await apiError(response);
    const body: unknown = await response.json();
    if (!isRecord(body)) return null;
    if (body.adoption === "ended" && body.reason === "removed") return "removed";
    if (body.adoption !== "pending") return null;
    return (JOIN_COPY_STAGES as readonly unknown[]).includes(body.copy)
      ? (body.copy as JoinCopyStage)
      : null;
  }

  /** Resolves once the main server answers at all: a `no-cors` answer is opaque, and still an answer. */
  async probeMain(mainUrl: string, signal: AbortSignal): Promise<void> {
    const fetchImpl = this.#fetchImpl;
    await fetchImpl(new URL("/api/node", mainUrl).href, {
      mode: "no-cors",
      cache: "no-store",
      signal,
    });
  }

  previewEmergencyHandover(signIn: HandoverSignIn | undefined): Promise<EmergencyHandoverPreview> {
    return this.#request("/api/node/handover/emergency/preview", "POST", { signIn });
  }

  /** WebAuthn sign-in options for an emergency step; the spare keeps an unanswered challenge two minutes. */
  switchPasskeyChallenge(): Promise<{ options: unknown; origin: string }> {
    return this.#request("/api/node/handover/emergency/passkey-challenge", "POST");
  }

  takeFollowedCopy(signIn: HandoverSignIn | undefined): Promise<FollowedCopyTake> {
    return this.#request("/api/node/handover/emergency/followed", "POST", { signIn });
  }

  listEmergencyDrives(signIn: HandoverSignIn | undefined): Promise<DriveBackupList> {
    return this.#request("/api/node/handover/emergency/drives", "POST", { signIn });
  }

  async selectEmergencyBackup(
    file: DriveFileChoice,
    signIn: HandoverSignIn | undefined,
    masterKey?: string,
  ): Promise<void> {
    const response = await sendDriveRequest(
      this.#fetchImpl,
      this.#baseUrl + "/api/node/handover/emergency/backup",
      { signIn, ...(masterKey === undefined ? {} : { masterKey }), file },
    );
    if (!response.ok) throw await apiError(response);
  }

  declareEmergencyHandover(
    request: EmergencyHandoverDeclaration,
  ): Promise<{ declaration: { body: { declaredAtMs: number } } }> {
    return this.#request("/api/node/handover/emergency/declare", "POST", request);
  }

  prepareHandover(
    operationId: string,
    signIn: HandoverSignIn | undefined,
    binding: RecoveryOperationBinding,
    proposal: unknown,
  ): Promise<unknown> {
    return this.#request(
      `/api/node/handover/${encodeURIComponent(operationId)}/preparation`,
      "POST",
      {
        signIn,
        moduleOperation: { binding, input: null },
        proposal,
      },
    );
  }

  activateHandover(
    operationId: string,
    signIn: HandoverSignIn | undefined,
    moduleOperation: { binding: RecoveryOperationBinding; input: unknown },
  ): Promise<{ activated: true; restarting: boolean }> {
    return this.#request(`/api/node/handover/${encodeURIComponent(operationId)}/activate`, "POST", {
      signIn,
      moduleOperation,
    });
  }

  getDiscovery(): Promise<{
    caDownloadAvailable: boolean;
    hostnameUrl?: string;
    ipUrls?: string[];
    venueName?: VenueNameState;
  }> {
    return this.#request("/setup-api/discovery", "GET");
  }

  /** A route of the waiting app a restore's start serves while it waits to confirm its time. */
  restoreClock<T>(
    route: "challenge" | "compare" | "confirm" | "set",
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.#request<T>(`/restore-clock/${route}`, "POST", body, {}, signal);
  }

  getStatus(signal?: AbortSignal): Promise<SetupStatus> {
    return this.#request<SetupStatus>("/setup-api/status", "GET", undefined, {}, signal);
  }

  async getBoxHealth(signal?: AbortSignal): Promise<"ready" | "needs-attention" | "waiting"> {
    const fetchImpl = this.#fetchImpl;
    try {
      const response = await fetchImpl(this.#baseUrl + "/health", {
        method: "GET",
        cache: "no-store",
        signal,
      });
      if (response.status !== 200 && response.status !== 503) return "waiting";
      const body = (await response.json()) as Record<string, unknown> | null;
      if (response.status === 200 && body?.ok === true && body.tradingAvailable === false)
        return "needs-attention";
      // The trading app can answer 503 while its background duties are starting.
      return typeof body?.ok === "boolean" && typeof body.startedAt === "string"
        ? "ready"
        : "waiting";
    } catch {
      return "waiting";
    }
  }

  startCloudSignIn(
    tab: string,
    admin: Partial<AdminDraft>,
    demo: boolean,
    otherAccount = false,
  ): Promise<{ authorizationUrl?: string }> {
    return this.#request(
      "/setup-api/cloud/sign-in/start",
      "POST",
      {
        tab,
        ...(demo ? { setupIntent: "demo" } : { prepare: true }),
        ...(otherAccount && { otherAccount }),
        admin,
      },
      { "accept-language": currentLocale() },
    );
  }

  /** The account this tab signed in with; an older Cloud names none. */
  cloudAccount(tab: string): Promise<{ accountEmail?: string }> {
    return this.#request("/setup-api/cloud/sign-in/account", "POST", { tab });
  }

  /** Answered by the box once it restarts with its venue, not by setup. */
  cloudResult(signal?: AbortSignal): Promise<{ connected: CloudResult }> {
    return this.#request("/setup-api/cloud/result", "GET", undefined, {}, signal);
  }

  cloudStaffEmailStatus(tab: string): Promise<{ status: CloudStaffEmailStatus }> {
    return this.#request("/setup-api/cloud/sign-in/staff-email", "POST", { tab });
  }

  cloudAddressLookup(tab: string, operation: CloudAddressOperation): Promise<CloudAddressReply> {
    return this.#request("/setup-api/cloud/sign-in/address-lookup", "POST", { tab, ...operation });
  }

  /** Answered only by the page a box shows when its start failed (`recovery-surface.ts`). */
  getRecoveryStatus(signal?: AbortSignal): Promise<unknown> {
    return this.#request<unknown>("/recovery-api/status", "GET", undefined, {}, signal);
  }

  // The server uses Accept-Language for the administrator, independently of the recovery pack.
  provision(
    body: ProvisionBody,
    locale?: string,
    recoveryPackLocale?: string,
    cloudSignInTab?: string,
  ): Promise<ProvisionResult> {
    return this.#request<ProvisionResult>("/setup-api/provision", "POST", body, {
      ...provisionHeaders(locale, recoveryPackLocale, cloudSignInTab),
    });
  }

  startJoin(primaryUrl: string, handle: string | undefined): Promise<JoinStarted> {
    return this.#request("/setup-api/join/start", "POST", { primaryUrl }, joinHeaders(handle));
  }

  joinState(handle: string | undefined): Promise<JoinState> {
    return this.#request("/setup-api/join", "GET", undefined, joinHeaders(handle));
  }

  cancelJoin(handle: string | undefined): Promise<void> {
    return this.#request("/setup-api/join/cancel", "POST", {}, joinHeaders(handle));
  }

  /** This box's Join: the person saw the same code on both boxes. */
  confirmJoin(handle: string | undefined): Promise<void> {
    return this.#request("/setup-api/join/confirm", "POST", {}, joinHeaders(handle));
  }

  /** Finish joining: the server reads nothing from the body, so every resend is the same request. */
  finishJoin(handle: string | undefined): Promise<AdoptOutcome> {
    return this.#request("/setup-api/adopt", "POST", {}, joinHeaders(handle));
  }

  resetIncompleteAdopt(): Promise<ResetOutcome> {
    return this.#request<ResetOutcome>("/setup-api/reset-incomplete-adopt", "POST");
  }

  startCloudRecovery(): Promise<CloudRecoveryView> {
    return this.#request("/setup-api/cloud-recovery/start", "POST", {});
  }

  cloudRecoveryStatus(): Promise<CloudRecoveryView> {
    return this.#request("/setup-api/cloud-recovery/status", "GET");
  }

  cloudRecoveryPoints(): Promise<CloudRecoveryView> {
    return this.#request("/setup-api/cloud-recovery/points", "GET");
  }

  selectCloudRecoveryPoint(pointId: string, venueId: string): Promise<CloudRecoveryView> {
    return this.#request("/setup-api/cloud-recovery/select", "POST", { pointId, venueId });
  }

  startCloudRecoveryAgain(): Promise<CloudRecoveryView> {
    return this.#request("/setup-api/cloud-recovery/start-again", "POST", {});
  }

  /** `oldBoxGone` answers `restore.stream_source_live`/`restore.stream_source_unchecked`. */
  restoreFromCloud(
    pointId: string,
    masterKey: string,
    oldBoxGone: boolean,
    recovery: RecoveryRestoreCredentials,
  ): Promise<RestoreOutcome> {
    const { nodeRecoverySecret, ...details } = recovery;
    return this.#request("/setup-api/cloud-recovery/restore", "POST", {
      pointId,
      masterKey,
      ...(oldBoxGone ? { oldBoxGone } : {}),
      ...details,
      ...(nodeRecoverySecret === masterKey ? {} : { nodeRecoverySecret }),
    });
  }

  /** `oldBoxGone` answers `restore.stream_source_live`/`restore.stream_source_unchecked`. */
  async restore(
    file: BackupFileChoice,
    masterKey: string,
    selectedSourceId: string,
    oldBoxGone: boolean,
    recovery: RecoveryRestoreCredentials,
  ): Promise<RestoreOutcome> {
    const res = await sendDriveRequest(this.#fetchImpl, this.#baseUrl + "/setup-api/restore", {
      file,
      masterKey,
      selectedSourceId,
      oldBoxGone: oldBoxGone ? "1" : "0",
      recoveryOperation: recovery.recoveryOperation,
      // The box takes the master key as the authorisation too when no separate one is sent.
      ...(recovery.nodeRecoverySecret === masterKey
        ? {}
        : { nodeRecoverySecret: recovery.nodeRecoverySecret }),
      ...(recovery.recoveryContext === undefined
        ? {}
        : { recoveryContext: recovery.recoveryContext }),
    });
    if (!res.ok) throw await apiError(res);
    return JSON.parse(await res.text()) as RestoreOutcome;
  }

  previewBucketRestore(source: BucketCopy, oldBoxGone = false): Promise<RecoveryBackupPreview> {
    return this.#request("/setup-api/restore-bucket/preview", "POST", { ...source, oldBoxGone });
  }
  prepareRecovery(
    source: RecoveryPreparationSource,
    preparation: RecoveryPreparationRequest,
  ): Promise<unknown> {
    return this.#request("/setup-api/recovery/preparation", "POST", { source, preparation });
  }

  checkRecoverySource(
    source: Exclude<RecoveryPreparationSource, { kind: "bucket" }>,
  ): Promise<{ status: "clear" }> {
    return this.#request("/setup-api/recovery/source-check", "POST", { source });
  }

  async findStorageBackups(bucket: RecoveryBucket, signal: AbortSignal) {
    const { backups, incomplete } = await this.#request<{
      backups: StorageBackup[];
      incomplete: boolean;
    }>("/setup-api/recovery/storage", "POST", { bucket }, {}, signal);
    const newest = backups[0];
    const selected =
      !incomplete &&
      backups.every((copy) => copy.takenAt !== null && copy.nodeId === newest?.nodeId)
        ? newest
        : undefined;
    return { backups, incomplete, selected };
  }

  async downloadStorageBackup(
    bucket: RecoveryBucket,
    { prefix, key }: { prefix: string; key: string },
    signal: AbortSignal,
    progress: (bytes: number, total: number) => void,
  ) {
    const response = await sendDriveRequest(
      this.#fetchImpl,
      this.#baseUrl + "/setup-api/recovery/storage/download",
      { bucket, prefix, key },
      signal,
    );
    if (!response.ok) throw await apiError(response);
    return readDownload(response, progress);
  }

  listRestoreDrives(): Promise<DriveBackupList> {
    return this.#request("/setup-api/recovery/drives", "POST", {});
  }

  /** The file an earlier upload left on the box, or null. */
  uploadedBackup(): Promise<UploadedBackup | null> {
    return this.#request(UPLOAD_PATH, "GET");
  }

  /** `onSent` is told the bytes sent so far. Aborting `signal` stops the upload, and the promise
   * then never settles. */
  async uploadBackup(
    file: File,
    onSent: (bytes: number) => void,
    signal: AbortSignal,
  ): Promise<UploadedBackup> {
    const url = this.#baseUrl + UPLOAD_PATH;
    const fetchImpl = this.#fetchImpl;
    // Asked first, because Firefox hides a refusal that arrives while it is still sending.
    const asked = await fetchImpl(`${url}?size=${String(file.size)}`, {
      method: "POST",
      credentials: "include",
      signal,
    }).catch(() => {
      throw { code: "restore.connection_interrupted" } satisfies ApiError;
    });
    if (!asked.ok) throw await apiError(asked);
    const response = await sendBackupFile(
      `${url}?name=${encodeURIComponent(file.name)}`,
      file,
      onSent,
      signal,
    );
    if (response.status === 408)
      throw { code: "restore.connection_interrupted", status: 408 } satisfies ApiError;
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as UploadedBackup;
  }

  /** Checks the backup once on the box, so the clock requests that follow carry only its id. */
  async stageRecovery(
    file: BackupFileChoice,
    masterKey: string,
    eventId: string,
  ): Promise<{ stagedId: string }> {
    const response = await sendDriveRequest(
      this.#fetchImpl,
      this.#baseUrl + "/setup-api/recovery/stage",
      {
        file,
        request: { eventId, source: { kind: "archive", masterKey } },
      },
    );
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as { stagedId: string };
  }

  discardStagedRecovery(stagedId: string): Promise<{ discarded: true }> {
    return this.#request("/setup-api/recovery/stage/discard", "POST", { stagedId });
  }

  previewCloudRestore(pointId: string, masterKey: string): Promise<RecoveryBackupPreview> {
    return this.#request("/setup-api/cloud-recovery/preview", "POST", { pointId, masterKey });
  }

  async previewRestore(file: BackupFileChoice, masterKey: string): Promise<RecoveryBackupPreview> {
    const response = await sendDriveRequest(
      this.#fetchImpl,
      this.#baseUrl + "/setup-api/restore/preview",
      { file, masterKey },
    );
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as RecoveryBackupPreview;
  }

  /** `POST /setup-api/restore-bucket` — check the owner's bucket and stage a rebuild from it.
   * `restore.stream_source_live` carries `params.lastChangeAt`, and
   * `restore.stream_venue_unconfirmed` the restored copy's names. The route's `venueConfirmed` is
   * optional, so no confirmation is left out rather than sent as `null`. */
  restoreFromBucket(body: BucketRestoreBody): Promise<RestoreOutcome> {
    const { venueConfirmed, ...rest } = body;
    return this.#request<RestoreOutcome>(
      "/setup-api/restore-bucket",
      "POST",
      venueConfirmed === null ? rest : { ...rest, venueConfirmed },
    );
  }

  async stageConfiguration(artifact: Blob, passphrase: string): Promise<ConfigurationPreview> {
    const fetchImpl = this.#fetchImpl;
    const res = await fetchImpl(this.#baseUrl + "/setup-api/configuration", {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/octet-stream",
        "x-waitron-export-passphrase": passphrase,
      },
      body: artifact,
    });
    if (!res.ok) throw await apiError(res);
    return JSON.parse(await res.text()) as ConfigurationPreview;
  }

  runEmailTest(
    email: EmailSettingsDraft,
    adminEmail: string,
    mode: "live" | "prepare" = "live",
  ): Promise<EmailTestResult> {
    return this.#request<EmailTestResult>(
      "/setup-api/email-test",
      "POST",
      {
        mode,
        email,
        venue: { admin: { email: adminEmail } },
      },
      provisionHeaders(currentLocale()),
    );
  }

  inspectCertificate(
    fiscalTerritory: string,
    aeatCert: AeatCertDraft,
    owner?: FirstSetupOwner,
  ): Promise<CertificateIdentity> {
    return this.#request(
      "/setup-api/certificate/inspect",
      "POST",
      { fiscalTerritory, aeatCert },
      owner && firstSetupHeaders(owner),
    );
  }

  runFiscalTest(body: ProvisionBody): Promise<FiscalReadinessResult> {
    return this.#request<FiscalReadinessResult>("/setup-api/fiscal-test", "POST", body);
  }

  firstSetupOfferings(
    fiscalTerritory: string,
  ): Promise<{ modules: { module: string; version: string }[] }> {
    return this.#request("/setup-api/first-setup/offerings", "POST", { fiscalTerritory });
  }

  firstSetupStatus(owner?: FirstSetupOwner, signal?: AbortSignal): Promise<FirstSetupStatus> {
    return this.#request(
      "/setup-api/first-setup/status",
      "GET",
      undefined,
      owner === undefined ? {} : firstSetupHeaders(owner),
      signal,
    );
  }

  claimFirstSetup(
    venue: ProvisionBody["venue"],
    locale?: string,
    intent?: Pick<ProvisionBody, "configurationImport" | "newTaxpayer">,
    cloudAdminTab?: string,
    owner?: FirstSetupOwner,
  ): Promise<FirstSetupOwnership> {
    return this.#request(
      "/setup-api/first-setup/claim",
      "POST",
      { venue, ...intent },
      {
        ...(locale === undefined ? {} : { "accept-language": locale }),
        ...(owner && firstSetupHeaders(owner)),
        ...(cloudAdminTab === undefined ? {} : { "X-Waitron-Setup-Cloud-Tab": cloudAdminTab }),
      },
    );
  }

  inspectFirstSetupResolution(): Promise<FirstSetupInspection> {
    return this.#request("/setup-api/first-setup/resolution", "GET");
  }

  restoreSettings(
    snapshot: FirstSetupResolutionSnapshot,
    masterKey: string,
  ): Promise<{ restarting: true }> {
    const { inspectionId, revision, ownerGeneration } = snapshot;
    return this.#request("/setup-api/first-setup/resolution/settings", "POST", {
      inspectionId,
      revision,
      ownerGeneration,
      masterKey,
      confirmed: true,
    });
  }

  recoverFirstSetup(
    snapshot: FirstSetupResolutionSnapshot,
    mayHaveSales: boolean,
    confirmed: boolean,
  ): Promise<{ restarting: true }> {
    return this.#request("/setup-api/first-setup/resolution/recover", "POST", {
      ...snapshot,
      mayHaveSales,
      confirmed,
    });
  }

  stopFirstSetup(snapshot: FirstSetupResolutionSnapshot): Promise<{ restarting: true }> {
    return this.#request("/setup-api/first-setup/resolution/stop", "POST", snapshot);
  }

  firstSetupPreparation(
    owner: FirstSetupOwner,
    module: string,
    proposal: unknown,
  ): Promise<{ state: FirstSetupState; preparation: unknown }> {
    return this.#request(
      "/setup-api/first-setup/preparation",
      "POST",
      { module, proposal },
      firstSetupHeaders(owner),
    );
  }

  firstSetupCandidates(
    owner: FirstSetupOwner,
    module: string,
    proposal: unknown,
    reconfirmation?: string,
  ): Promise<FirstSetupUpdate & { preparation?: unknown }> {
    return this.#request(
      "/setup-api/first-setup/candidates",
      "POST",
      { module, proposal, reconfirmation },
      firstSetupHeaders(owner),
    );
  }

  firstSetupRequest(owner: FirstSetupOwner): Promise<FirstSetupPublicRequest> {
    return this.#request(
      "/setup-api/first-setup/request",
      "GET",
      undefined,
      firstSetupHeaders(owner),
    );
  }

  firstSetupImport(
    owner: FirstSetupOwner,
    module: string,
    input: unknown,
  ): Promise<FirstSetupUpdate> {
    return this.#request(
      "/setup-api/first-setup/input",
      "POST",
      { module, input },
      firstSetupHeaders(owner),
    );
  }

  firstSetupEnrol(
    owner: FirstSetupOwner,
    module: string,
    publicKey: unknown,
    comparison: unknown,
  ): Promise<FirstSetupUpdate> {
    return this.#request(
      "/setup-api/first-setup/enrol",
      "POST",
      { module, publicKey, comparison },
      firstSetupHeaders(owner),
    );
  }

  abandonFirstSetup(owner: FirstSetupOwner): Promise<FirstSetupUpdate> {
    return this.#request("/setup-api/first-setup/abandon", "POST", {}, firstSetupHeaders(owner));
  }

  runFirstSetupEmailTest(
    owner: FirstSetupOwner,
    email: EmailSettingsDraft,
  ): Promise<EmailTestResult> {
    return this.#request(
      "/setup-api/email-test",
      "POST",
      { email },
      { ...firstSetupHeaders(owner), ...provisionHeaders(currentLocale()) },
    );
  }

  runFirstSetupFiscalTest(
    owner: FirstSetupOwner,
    body: FirstSetupProvisionBody,
  ): Promise<FiscalReadinessResult> {
    return this.#request("/setup-api/fiscal-test", "POST", body, firstSetupHeaders(owner));
  }

  provisionFirstSetup(
    owner: FirstSetupOwner,
    body: FirstSetupProvisionBody,
    locale?: string,
    cloudSignInTab?: string,
  ): Promise<ProvisionResult> {
    return this.#request("/setup-api/provision", "POST", body, {
      ...firstSetupHeaders(owner),
      ...provisionHeaders(locale, locale, cloudSignInTab),
    });
  }

  async #request<T>(
    path: string,
    method: string,
    body?: unknown,
    headers: Record<string, string> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    const fetchImpl = this.#fetchImpl;
    const init: RequestInit =
      body === undefined
        ? {
            method,
            credentials: "include",
            ...(Object.keys(headers).length === 0 ? {} : { headers }),
          }
        : {
            method,
            credentials: "include",
            headers: { "content-type": "application/json", ...headers },
            body: JSON.stringify(body),
          };
    if (signal !== undefined) init.signal = signal;
    const res = await fetchImpl(this.#baseUrl + path, init);
    if (!res.ok) throw await apiError(res);
    const text = await res.text();
    return (text === "" ? undefined : JSON.parse(text)) as T;
  }
}

function provisionHeaders(locale?: string, recoveryPackLocale?: string, cloudSignInTab?: string) {
  return {
    ...(locale === undefined ? {} : { "accept-language": locale }),
    ...(recoveryPackLocale === undefined
      ? {}
      : { "x-waitron-recovery-pack-locale": recoveryPackLocale }),
    ...(cloudSignInTab === undefined ? {} : { "X-Waitron-Setup-Cloud-Tab": cloudSignInTab }),
  };
}
