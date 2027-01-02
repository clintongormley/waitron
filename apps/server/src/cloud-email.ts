import type { BackupEmailFacts } from "./backup-stopped-email.js";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { DailyReportFacts } from "./daily-report-mail.js";
import type { InvoiceEmailPrivacy } from "./invoice-email.js";
import type { FiscalCertificateReminder } from "@waitron/fiscal";
import type { BuiltInRoleKey } from "@waitron/identity";
import { bookingMailKinds, type BookingMailKind } from "@waitron/db";
import type {
  ShiftSwapFacts,
  BookingEmail,
  SECURITY_CHANGE_EMAIL_WORDS,
} from "@waitron/ui-core/email";
import type { OnRefusal } from "./cloud-translation.js";
import type { CloudInstallationCredentials, SavedCloudState } from "./cloud-client-types.js";
import { machinePayload, readCloudInstallationView } from "./cloud-installation.js";
import { readCloudResponseBytes, signCloudPayload } from "./cloud-signed-request.js";

import type { RelayFailedReason } from "@waitron/contract";
import { AppError, type CollectionCancellation, isUuid } from "@waitron/shared";
import "./errors.js";

export interface CloudEmailGrant {
  id: string;
  revision: number;
  expiresAt: string;
  enabled: boolean;
  paid?: boolean;
  collectionMail?: boolean;
  bookingMail?: boolean;
  signInCode?: boolean;
  invoiceBranding?: boolean;
  dailyReportStuckOrders?: boolean;
}
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function readGrant(value: unknown): CloudEmailGrant | null {
  const g = record(value) ? value.grant : undefined;
  if (record(value) && value.version === 1 && g === null) return null;
  if (
    !record(value) ||
    value.version !== 1 ||
    !record(g) ||
    typeof g.id !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(g.id) ||
    !Number.isSafeInteger(g.revision) ||
    Number(g.revision) < 1 ||
    typeof g.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(g.expiresAt)) ||
    Date.parse(g.expiresAt) <= Date.now() ||
    typeof g.enabled !== "boolean" ||
    (g.paid !== undefined && typeof g.paid !== "boolean")
  )
    throw new AppError("cloud.unavailable", {});
  return g as unknown as CloudEmailGrant;
}

export function readCloudEmailGrant(value: unknown): CloudEmailGrant | null {
  const grant = readGrant(value);
  if (!grant) throw new AppError("cloud.unavailable", {});
  return grant.enabled ? grant : null;
}

export function rememberEmailGrant(state: SavedCloudState, grant: CloudEmailGrant | null) {
  const paid = grant?.paid === true;
  if (paid || state.paidEmailRelayEnabled !== undefined) state.paidEmailRelayEnabled = paid;
  if (grant?.signInCode === true) state.signInCodeRelayEnabled = true;
  else delete state.signInCodeRelayEnabled;
}

export function rememberEmailConfiguration(state: SavedCloudState, reply: unknown): void {
  let grant = null;
  try {
    if (record(reply) && !state.lifecycle?.revoked) grant = readCloudEmailGrant(reply.emailRelay);
  } catch {
    grant = null;
  }
  rememberEmailGrant(state, grant);
}

type DetachedEmailContent = { attachment: string; logo?: string };
const emailRequestTooLarge = new Error("Email request exceeds the relay limit");

async function emailExchange(
  state: CloudInstallationCredentials,
  action: "configuration" | "email-submit" | "email-status",
  operationId: string,
  body: string,
  signal?: AbortSignal,
  issuedAt?: number,
  content?: DetachedEmailContent,
) {
  const bytes = machinePayload(
    state,
    { action, operationId, lease: JSON.stringify(state.lifecycle!.lease), body },
    issuedAt,
  );
  const envelope = {
    payload: bytes.toString("base64url"),
    signature: signCloudPayload(bytes, state.privateKey),
    ...content,
  };
  const requestBody = JSON.stringify(envelope);
  if (content && Buffer.byteLength(requestBody) > 1536 * 1024) throw emailRequestTooLarge;
  const endpoint =
    action === "configuration"
      ? "/api/installations/configuration"
      : "/v1/installations/email/" + action.slice(6);
  const response = await fetch(state.origin + endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: requestBody,
    redirect: "error",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
      : AbortSignal.timeout(8000),
  });
  const value: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(
      await readCloudResponseBytes(response, action === "configuration" ? 65536 : 4096),
    ),
  );
  return { response, value };
}
async function fetchConfiguration(
  state: CloudInstallationCredentials,
  signal?: AbortSignal,
  extra?:
    | { managementOrigin: string }
    | { paidMailFailures: true }
    | { sameTaxId: { taxId: string; letters: string | undefined } },
  onRefusal?: OnRefusal,
) {
  const { response, value } = await emailExchange(
    state,
    "configuration",
    randomUUID(),
    JSON.stringify({
      servicesVersion: 2,
      ...extra,
    }),
    signal,
  );
  return readEmailConfiguration(state, response, value, onRefusal);
}

export async function fetchSameTaxId(
  state: CloudInstallationCredentials,
  taxId: string,
  letters: string | undefined,
  signal: AbortSignal,
) {
  const { sameTaxId } = await fetchConfiguration(state, signal, { sameTaxId: { taxId, letters } });
  if (!Array.isArray(sameTaxId)) return;
  const venues = [];
  for (const venue of sameTaxId) {
    if (!record(venue)) return;
    const { name, letters } = venue;
    if (
      (name !== null && typeof name !== "string") ||
      (letters !== null && typeof letters !== "string")
    )
      return;
    venues.push({ name, letters });
  }
  return venues;
}

async function readEmailConfiguration(
  state: CloudInstallationCredentials,
  response: Response,
  value: unknown,
  onRefusal?: OnRefusal,
) {
  const used = JSON.stringify(state.lifecycle!.lease);
  if (!response.ok) {
    const code = record(value) ? value.error : undefined;
    if (response.status === 403 && code === "revoked")
      await onRefusal?.("revoked", used, state.publicKey);
    if (
      (response.status === 401 && code === "invalid_proof") ||
      (response.status === 400 && code === "conflict")
    )
      await onRefusal?.("invalid_proof", used, state.publicKey);
    throw new AppError("cloud.unavailable", {});
  }
  const view = readCloudInstallationView(value, state);
  if (view.revokedAt !== null) {
    await onRefusal?.("revoked", used, state.publicKey);
    throw new AppError("cloud.unavailable", {});
  }
  return value as Record<string, unknown>;
}

export type PaidMailResume = { status: "resumed" | "changed" };

export async function resumePaidCloudMail(
  state: CloudInstallationCredentials,
  pauseId: string,
  onRefusal: OnRefusal,
): Promise<PaidMailResume> {
  const { response, value } = await emailExchange(
    state,
    "configuration",
    randomUUID(),
    JSON.stringify({ servicesVersion: 2, resumePaidMail: pauseId }),
  );
  const code = record(value) ? value.error : undefined;
  if (
    (response.status === 400 && code === "conflict") ||
    (response.status === 403 && code === "permission_denied")
  )
    return { status: "changed" };
  await readEmailConfiguration(state, response, value, onRefusal);
  return { status: "resumed" };
}

export async function fetchCloudEmailGrant(
  state: CloudInstallationCredentials,
  signal?: AbortSignal,
  managementOrigin?: string,
  onRefusal?: OnRefusal,
) {
  const reply = await fetchConfiguration(
    state,
    signal,
    managementOrigin ? { managementOrigin } : undefined,
    onRefusal,
  );
  return readCloudEmailGrant(reply.emailRelay);
}

const paidMailClasses = [
  "invoice",
  "collection_ready",
  "daily_report",
  "attendance_question",
  "shift_swap",
  "monthly_hours_reminder",
  "box_alert",
  ...bookingMailKinds,
] as const;
const paidMailFailureReasons = ["hard_bounce", "complaint", "provider_suppressed"] as const;

export interface PaidMailFailures {
  entries: {
    messageId: string;
    class: (typeof paidMailClasses)[number];
    failedAt: string;
    reason: (typeof paidMailFailureReasons)[number];
  }[];
  olderCount: number;
  typedRetry?: true;
  pause?: { pauseId: string; operatorRequired: boolean };
}

export async function fetchPaidMailFailures(
  state: CloudInstallationCredentials,
  onRefusal: OnRefusal,
): Promise<{ feed: PaidMailFailures; grant: CloudEmailGrant | null } | null> {
  const reply = await fetchConfiguration(state, undefined, { paidMailFailures: true }, onRefusal);
  const relay = record(reply.emailRelay) ? reply.emailRelay : undefined;
  const feed = relay?.paidFailures;
  if (feed === undefined) return null;
  if (
    !record(feed) ||
    !Array.isArray(feed.entries) ||
    feed.entries.length > 100 ||
    typeof feed.olderCount !== "number" ||
    !Number.isSafeInteger(feed.olderCount) ||
    feed.olderCount < 0
  )
    throw new AppError("cloud.unavailable", {});
  const entries = feed.entries.map((entry: unknown) => {
    if (!record(entry)) throw new AppError("cloud.unavailable", {});
    const { messageId, failedAt } = entry;
    const messageClass = paidMailClasses.find((kind) => kind === entry.class);
    const reason = paidMailFailureReasons.find((reason) => reason === entry.reason);
    if (
      typeof messageId !== "string" ||
      !isUuid(messageId) ||
      !messageClass ||
      !reason ||
      typeof failedAt !== "string" ||
      !Number.isFinite(Date.parse(failedAt))
    )
      throw new AppError("cloud.unavailable", {});
    return { messageId, class: messageClass, failedAt, reason };
  });
  const typedRetry = feed.typedRetry === true;
  const pause = relay?.paidPause;
  let paidPause: PaidMailFailures["pause"];
  if (pause !== undefined) {
    if (
      !record(pause) ||
      typeof pause.pauseId !== "string" ||
      !isUuid(pause.pauseId) ||
      typeof pause.operatorRequired !== "boolean"
    )
      throw new AppError("cloud.unavailable", {});
    paidPause = { pauseId: pause.pauseId, operatorRequired: pause.operatorRequired };
  }
  return {
    feed: {
      entries,
      olderCount: feed.olderCount,
      ...(typedRetry && { typedRetry: true }),
      ...(paidPause && { pause: paidPause }),
    },
    grant: typedRetry ? readGrant(reply.emailRelay) : null,
  };
}

interface CloudEmailDetails {
  displayName: string;
  locale: string;
  timeZone: string;
  expiresAt: string;
}

export type CloudAccountEmail = CloudEmailDetails & { recipient: string; greetingName?: string } & (
    | {
        class: "invitation" | "password_reset" | "email_change";
        purpose?: "pin_recovery";
        roles?: BuiltInRoleKey[];
        dashboardOrigin?: string;
        code?: string;
        codeExpiresAt?: string;
      }
    | {
        class: "password_reset";
        purpose: "sign_in";
        dashboardOrigin: string;
        codeExpiresAt?: never;
        code: string;
      }
  );
export const cloudEmailLocale = (locale: string) =>
  locale === "ca-ES" || locale === "ca-ES-valencia" || locale === "gl-ES"
    ? locale
    : locale.startsWith("es")
      ? "es-ES"
      : "en-GB";

/** Cloud refuses an empty label; pass `empty` as "" where the notice can leave the name out. */
export function cloudNoticeLabel(value: string, empty = "?", max = 80): string {
  const label = value
    .replace(/(?![\u200c\u200d])\p{Cf}/gu, "")
    .replace(/[\s\p{Cc}]+/gu, " ")
    .replace(/^[ \u200c\u200d]+/u, "");
  const cut = Array.from(label).slice(0, max).join("");
  return cut.replace(/[ \u200c\u200d]+$/u, "") || empty;
}

type EditorFacts = { editorName: string; at: string };

type PaidBoxAlertFacts =
  | { code: "start.unplanned_stop"; lastRunningAt: string; lastRunningOffsetMinutes: number }
  | { code: "start.shutdown_paused"; errorCode: string }
  | { code: "start.shutdown_upload_stalled" | "start.selling_unconfirmed" }
  | {
      code: "venue.bank_account_changed";
      changedAt: string;
      changedAtOffset: number;
      editorName: string | null;
      previousAccount: string | null;
      newAccount: string | null;
    };

export type CloudBoxAlertFacts =
  | PaidBoxAlertFacts
  | { code: "storage.space_low" }
  | { code: "backup.archives_deleted"; count: number; date: string; lastDate: string }
  | { code: "backup.run_stopped"; neededBytes: number; availableBytes: number }
  | {
      code: "backup.downloaded";
      editorName: string;
      downloadedAt: string;
      downloadedAtOffset: number;
    }
  | BackupEmailFacts
  | { code: "upgrade.rolled_back"; fromVersion: string; toVersion: string }
  | {
      code: "clock.corrected";
      before: string;
      after: string;
      beforeOffsetMinutes: number;
      afterOffsetMinutes: number;
      stepMs: number;
      source: "admin" | "staff" | "setup";
      unverified: boolean;
      person?: string;
      device?: string;
    };

const CLOUD_BOX_ALERT_CODES: readonly Exclude<CloudBoxAlertFacts, PaidBoxAlertFacts>["code"][] = [
  "storage.space_low",
  "backup.archives_deleted",
  "backup.run_stopped",
  "backup.downloaded",
  "backup.overdue",
  "backup.resumed",
  "upgrade.rolled_back",
  "clock.corrected",
];

export function isCloudBoxAlert(code: unknown): code is (typeof CLOUD_BOX_ALERT_CODES)[number] {
  return CLOUD_BOX_ALERT_CODES.some((candidate) => candidate === code);
}

const PAID_BOX_ALERT_CODES: readonly PaidBoxAlertFacts["code"][] = [
  "start.unplanned_stop",
  "start.shutdown_paused",
  "start.shutdown_upload_stalled",
  "start.selling_unconfirmed",
  "venue.bank_account_changed",
];
export function isPaidCloudBoxAlert(code: unknown): code is PaidBoxAlertFacts["code"] {
  return PAID_BOX_ALERT_CODES.some((candidate) => candidate === code);
}

export function isPaidCloudMail(kind: string, alertCode: unknown): boolean {
  return kind === "box_alert"
    ? isPaidCloudBoxAlert(alertCode)
    : paidMailClasses.some((paid) => paid === kind);
}

function isBookingMail(kind: string): kind is BookingMailKind {
  return bookingMailKinds.some((candidate) => candidate === kind);
}

export type CloudStaffNotice = CloudEmailDetails &
  (
    | { class: "collection_ready"; facts: { orderNumber: number } }
    | { class: BookingMailKind; facts: BookingEmail["facts"] }
    | { class: "email_changed"; facts: EditorFacts }
    | { class: "daily_report"; facts: DailyReportFacts }
    | { class: "shift_swap"; facts: ShiftSwapFacts }
    | {
        class: "attendance_question";
        facts: { businessDay: string; missing: "in" | "out" | "both" };
      }
    | {
        class: "monthly_hours_reminder";
        facts: { periodStart: string; scheduledCloseAt: string; count: number; hoursUrl: string };
      }
    | {
        class: "invoice";
        facts: {
          orderUrl?: string;
          invoiceNumber: string;
          cancellation?: CollectionCancellation;
          invoiceType: string;
          total: string;
          duplicate: boolean;
          privacy?: InvoiceEmailPrivacy;
        };
        pdf: { filename: string; bytes: Buffer; issuerName?: string; logo?: Buffer };
      }
    | { class: "box_alert"; facts: CloudBoxAlertFacts }
    | { class: "certificate_reminder"; facts: FiscalCertificateReminder["notice"]["facts"] }
    | {
        class: "security_change";
        facts:
          | { change: keyof typeof SECURITY_CHANGE_EMAIL_WORDS.en.changes; at: string }
          | (EditorFacts & { change: "pin_changed_by_manager" });
      }
    | {
        class: "role_membership_changed";
        facts: EditorFacts & { change: "added" | "removed" } & (
            | { builtInKey: BuiltInRoleKey; roleName?: never }
            | { roleName: string; builtInKey?: never }
          );
      }
  );
export type CloudEmail = CloudAccountEmail | (CloudStaffNotice & { recipient: string });

export type CloudEmailOutcome =
  | { status: "sent" }
  | { status: "paused" }
  | {
      status: "rejected";
      failureCode: "mail.relay_refused" | "mail.relay_allowance_exhausted" | "mail.address_refused";
      serverRefused: true;
    }
  | { status: "unknown"; failureCode: "mail.relay_unknown" };
export type PaidMailRetryOutcome =
  | {
      status: "queued" | "refused" | "paused" | "blocked" | "unknown" | "allowance_exhausted";
    }
  | { status: "cooldown"; retryAfterSeconds: number };
const unknown = (): CloudEmailOutcome => ({ status: "unknown", failureCode: "mail.relay_unknown" });
const refused = (): CloudEmailOutcome => ({
  status: "rejected",
  failureCode: "mail.relay_refused",
  serverRefused: true,
});
const PAID_MAIL_PAUSED = "paid_mail_paused";
const RECIPIENT_REFUSED: RelayFailedReason = "recipient_refused";
type SendOutcome = PaidMailRetryOutcome | { status: "recipient_refused" };
const REFUSALS: Record<number, readonly string[]> = {
  400: ["invalid_message"],
  401: ["invalid_proof"],
  403: ["relay_disabled", "grant_unavailable"],
  409: ["message_conflict"],
  429: ["rate_limited"],
  503: ["relay_unavailable"],
};

function contentProof(bytes: Buffer | string) {
  return {
    length: Buffer.byteLength(bytes),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function emailReceipt(value: unknown, messageId: string, revision = 1) {
  if (
    !record(value) ||
    value.version !== 1 ||
    value.messageId !== messageId ||
    typeof value.statusRevision !== "number" ||
    !Number.isSafeInteger(value.statusRevision) ||
    value.statusRevision < revision ||
    typeof value.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(value.expiresAt))
  )
    return undefined;
  return { state: value.state, revision: value.statusRevision, reason: value.reason };
}

function retryReceipt(value: unknown, messageId: string): PaidMailRetryOutcome {
  const receipt = emailReceipt(value, messageId);
  switch (receipt?.state) {
    case "accepted":
    case "queued":
    case "sending":
      return { status: "queued" };
    case "failed":
    case "expired":
      return { status: "refused" };
    case "cancelled":
      return { status: receipt.reason === PAID_MAIL_PAUSED ? "paused" : "refused" };
    default:
      return { status: "unknown" };
  }
}

function retryRefusal(response: Response, value: unknown): PaidMailRetryOutcome {
  const code = record(value) && typeof value.error === "string" ? value.error : undefined;
  if (response.status === 409) {
    return {
      status: code === "retry_blocked" || code === "provider_suppressed" ? "blocked" : "unknown",
    };
  }
  if (response.status === 429 && code === "retry_cooldown") {
    const seconds = Number(response.headers.get("retry-after"));
    if (Number.isSafeInteger(seconds) && seconds > 0)
      return { status: "cooldown", retryAfterSeconds: seconds };
    return { status: "refused" };
  }
  if (response.status === 429 && code === "allowance_exhausted") return { status: code };
  if (response.status === 403 && code === PAID_MAIL_PAUSED) return { status: "paused" };
  if (code === "invalid_input" && [400, 408, 413].includes(response.status))
    return { status: "refused" };
  return { status: code && REFUSALS[response.status]?.includes(code) ? "refused" : "unknown" };
}

export async function checkCloudMailRetry(
  state: SavedCloudState,
  messageId: string,
): Promise<PaidMailRetryOutcome> {
  const { response, value } = await emailExchange(
    state,
    "email-status",
    randomUUID(),
    JSON.stringify({ version: 1, messageId }),
  );
  return response.ok ? retryReceipt(value, messageId) : { status: "unknown" };
}

export async function sendCloudEmail(
  state: SavedCloudState,
  grant: CloudEmailGrant,
  messageId: string,
  message: CloudEmail,
  signal?: AbortSignal,
): Promise<CloudEmailOutcome> {
  const { status } = await sendCloudMail(state, grant, messageId, message, false, signal);
  if (status === "queued") return { status: "sent" };
  if (status === "paused") return { status };
  if (status === "allowance_exhausted")
    return {
      status: "rejected",
      failureCode: "mail.relay_allowance_exhausted",
      serverRefused: true,
    };
  if (status === "recipient_refused")
    return { status: "rejected", failureCode: "mail.address_refused", serverRefused: true };
  return status === "refused" ? refused() : unknown();
}

export function sendCloudMailRetry(
  state: SavedCloudState,
  grant: CloudEmailGrant,
  messageId: string,
  message: CloudEmail,
): Promise<PaidMailRetryOutcome> {
  return sendCloudMail(state, grant, messageId, message, true);
}

function sendCloudMail(
  state: SavedCloudState,
  grant: CloudEmailGrant,
  messageId: string,
  message: CloudEmail,
  typedRetry: true,
): Promise<PaidMailRetryOutcome>;
function sendCloudMail(
  state: SavedCloudState,
  grant: CloudEmailGrant,
  messageId: string,
  message: CloudEmail,
  typedRetry: false,
  signal?: AbortSignal,
): Promise<SendOutcome>;
async function sendCloudMail(
  state: SavedCloudState,
  grant: CloudEmailGrant,
  messageId: string,
  message: CloudEmail,
  typedRetry: boolean,
  signal?: AbortSignal,
): Promise<SendOutcome> {
  const paid = isPaidCloudMail(
    message.class,
    message.class === "box_alert" ? message.facts.code : undefined,
  );
  if (
    !state.view?.registration ||
    state.lifecycle?.revoked ||
    !state.lifecycle?.lease ||
    (message.class === "password_reset" &&
      message.purpose === "sign_in" &&
      (!grant.enabled || grant.signInCode !== true)) ||
    (paid && (!grant.enabled || grant.paid !== true)) ||
    (isBookingMail(message.class) && grant.bookingMail !== true) ||
    (typedRetry && !paid)
  )
    return { status: "refused" };
  if (grant.collectionMail !== true) {
    if (message.class === "collection_ready") return { status: "refused" };
    if (message.class === "invoice" && message.facts.orderUrl !== undefined) {
      const facts = { ...message.facts };
      delete facts.orderUrl;
      message = { ...message, facts };
    }
  }
  const { pdf, ...original } =
    message.class === "invoice" ? message : { ...message, pdf: undefined };
  let template = original;
  const withoutOrders =
    template.class === "daily_report" && template.facts.stuckOrders
      ? { ...template, facts: { ...template.facts } }
      : undefined;
  if (withoutOrders) {
    delete withoutOrders.facts.stuckOrders;
    if (grant.dailyReportStuckOrders !== true) template = withoutOrders;
  }
  if (pdf && (pdf.bytes.length === 0 || pdf.bytes.length > 1024 * 1024))
    return { status: "refused" };
  const attachment = pdf && {
    filename: pdf.filename,
    contentType: "application/pdf",
    ...contentProof(pdf.bytes),
  };
  const content = pdf && { attachment: pdf.bytes.toString("base64") };
  const branding = grant.invoiceBranding === true ? pdf : undefined;
  let logo = branding?.logo;
  if (logo && (!logo.length || logo.length > 98304)) logo = undefined;
  let issuerName = branding?.issuerName?.trim();
  if (
    issuerName &&
    ([...issuerName].length > 200 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(issuerName))
  ) {
    issuerName = undefined;
    logo = undefined;
  }
  const deadline = AbortSignal.timeout(30000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let revision = 0;
  for (let submit = true; ;) {
    try {
      const issuedAt = Date.now();
      const notice = "facts" in message;
      const body = JSON.stringify(
        submit
          ? {
              version: notice ? 2 : 1,
              messageId,
              grantId: grant.id,
              grantRevision: grant.revision,
              ...template,
              ...(attachment && { attachment }),
              ...(logo && { logo: contentProof(logo) }),
              ...(issuerName &&
                message.class === "invoice" &&
                message.facts.privacy && {
                  facts: { ...message.facts, privacy: { ...message.facts.privacy, issuerName } },
                }),
              ...(typedRetry && { typedRetry: true }),
              ...(notice && {
                expiresAt: new Date(
                  Math.min(Date.parse(message.expiresAt), issuedAt + 86400000),
                ).toISOString(),
              }),
            }
          : { version: 1, messageId },
      );
      if (Buffer.byteLength(body) > 4096) throw emailRequestTooLarge;
      const { response, value } = await emailExchange(
        state,
        submit ? "email-submit" : "email-status",
        submit ? messageId : randomUUID(),
        body,
        stop,
        issuedAt,
        submit && content
          ? { ...content, ...(logo && { logo: logo.toString("base64") }) }
          : undefined,
      );
      if (
        submit &&
        withoutOrders &&
        template !== withoutOrders &&
        response.status === 400 &&
        record(value) &&
        value.error === "invalid_message"
      ) {
        template = withoutOrders;
        continue;
      }
      if (typedRetry)
        return response.ok ? retryReceipt(value, messageId) : retryRefusal(response, value);
      if (!response.ok) {
        if (!submit || !record(value)) return { status: "unknown" };
        if (paid && response.status === 403 && value.error === PAID_MAIL_PAUSED)
          return { status: "paused" };
        if (response.status === 429 && value.error === "allowance_exhausted")
          return { status: "allowance_exhausted" };
        return {
          status: REFUSALS[response.status]?.includes(String(value.error)) ? "refused" : "unknown",
        };
      }
      const receipt = emailReceipt(value, messageId, Math.max(1, revision));
      if (!receipt) return { status: "unknown" };
      revision = receipt.revision;
      if (receipt.state === "accepted") return { status: "queued" };
      if (paid && receipt.state === "cancelled" && receipt.reason === PAID_MAIL_PAUSED)
        return { status: "paused" };
      if (receipt.state === "failed" && receipt.reason === RECIPIENT_REFUSED)
        return { status: "recipient_refused" };
      if (["failed", "expired", "cancelled"].includes(String(receipt.state)))
        return { status: "refused" };
      if (!["queued", "sending"].includes(String(receipt.state))) return { status: "unknown" };
      {
        const retry = Number(response.headers.get("retry-after"));
        await sleep(
          Math.max(2000, Math.min(30000, Number.isFinite(retry) ? retry * 1000 : 2000)),
          undefined,
          { signal: stop },
        );
      }
      submit = false;
    } catch (error) {
      // The size sentinel is raised before fetch. Never resubmit after a delivery attempt.
      if (error !== emailRequestTooLarge || !submit) return { status: "unknown" };
      if (logo) logo = undefined;
      else if (issuerName) issuerName = undefined;
      else return { status: "refused" };
    }
  }
}
