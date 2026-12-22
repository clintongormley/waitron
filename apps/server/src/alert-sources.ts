// The server's ongoing-alert sources: one factory per live "keep asking" check the dashboard bell
// polls. The registry stamps each returned alert's `kind` and `area`; a source only supplies the
// per-alert facts.

import {
  and,
  eq,
  exists,
  gt,
  ne,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { deliversAsFullInvoiceSql } from "./invoice-selection.js";
import {
  readActiveSuggestionJob,
  readSuggestionRun,
  countOfferedSuggestions,
  readTranslationSettings,
  type TranslationContext,
} from "@waitron/menu";
import { formatInvoiceNumber } from "@waitron/core";
import {
  type A4HoldCode,
  billPayments,
  invoiceDeliveries,
  invoiceSeries,
  parties,
  isA4Printer,
  printAgents,
  printJobs,
  isReceiptPrinter,
  printers,
  readNodeMembership,
  readVenueClock,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { centsToDecimal, businessDayAt, businessDayBounds, partyTablesName } from "@waitron/shared";
import { listDevices } from "@waitron/layouts";
import { isFencedStanding } from "@waitron/membership";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import {
  type CardProviderContribution,
  cardProviderById,
  type CardProviderRuntimeDeps,
  cardReaders,
  type ReaderStatus,
} from "@waitron/payments";
import type { JobView } from "./job-runner.js";
import type { BackupStatus } from "./backup-status.js";
import type { StaffNoticesRead } from "./staff-notices.js";
import type { DiskFullState } from "./disk-full-state.js";
import type { FreeSpaceState } from "./free-space-watch.js";
import {
  type InvoiceDeliveryStatus,
  pagePrinterHold,
  readInvoiceDeliveriesFor,
  readSendingPagePrinters,
} from "./invoice-delivery-status.js";
import {
  leftUnpaid,
  listableDocument,
  neitherVoidedNorReissued,
  noCompletedPrint,
} from "./owed-receipts.js";
import { latestNextAttempt } from "./invoice-delivery.js";
import { listedWithoutOrder } from "./orders-list.js";
import { correctiveNames, type CorrectiveName } from "./corrective-to-zero.js";
import type { PageTestPages } from "./page-test-pages.js";
import type { AwaitingCertStatus } from "./pass.js";
import type { SealedStateStatus } from "./sealed-state.js";
import { printersInTrouble } from "./print-job-trouble.js";
import {
  passScreensDark,
  stationPrintersDown,
  stationScreensDark,
  stationsWithWaitingDishes,
} from "./station-outputs-down.js";
import { FIRST_START_PENDING, type HostStreamView } from "./stream-host.js";
import type { SpareFollowFacts } from "./spare-follow.js";
import { readDrawerCloseReminders } from "./drawer-close-reminders.js";
import { excessRefunds, undecidedPayments } from "./closed-bill-money.js";
import { readBillExcess } from "./bill-payment-rows.js";
import { refusalOrderName } from "./current-order-label.js";
import { readPartyTables } from "./orders-list.js";
import type { TtlCache } from "./ttl-cache.js";
import "./errors.js";

/** The dashboard screen a backup alert links to. */
export const BACKUP_SCREEN = "backup";

/** Ordinary buckets warn at fifteen minutes; paired spares warn above sixty seconds. */
export const STREAM_BEHIND_AFTER_MS = 15 * 60_000;

/** A supervisor that is off for one of these stopped by itself, not because it was told to. */
const STOPPED_BY_ITSELF: ReadonlySet<string | null> = new Set([
  "supervisor_failed",
  "litestream_unavailable",
]);

/** `scripts/ongoing-alert-codes.test.ts` finds each code by a `code: "..."` literal, so every call
 * site spells its code out. */
function streamAlert(
  alert: Pick<OngoingAlert, "code" | "params" | "since">,
  severity: OngoingAlert["severity"] = "error",
): OngoingAlert {
  const { code, params, since } = alert;
  return { key: code, code, params, severity, since, screen: BACKUP_SCREEN };
}

/** The standby's store is not the owner's bucket and is reached over the venue's network, so the
 * dashboard words these alerts for it. */
function spareParam(stream: HostStreamView): { toSpare?: true } {
  return "toSpare" in stream ? { toSpare: true } : {};
}

function streamAlerts(
  stream: HostStreamView,
  now: Date,
  follow: Pick<SpareFollowFacts, "lagMs" | "phase"> | null,
): OngoingAlert[] {
  if (!("reason" in stream)) return [];
  const spare = spareParam(stream);
  // A failed first start raises its own alert ({@link firstStartAlertSource}); a deferred one raises
  // none.
  if (stream.reason === FIRST_START_PENDING) return [];
  const stopped = streamAlert({
    code: "backup.stream_stopped",
    params: {
      reason: stream.reason,
      ...spare,
      ...(stream.reason === "numbered_key_required" ? { numberedKeyRequired: true } : {}),
    },
    since: stream.stateSince,
  });
  if (!("lagMs" in stream)) return [stopped];
  const refused = stream.state === "refused";
  let explained: OngoingAlert | undefined;
  if (refused && (stream.reason === "pointer_changed" || stream.reason === "pointer_newer_term")) {
    explained = streamAlert({
      code: "backup.stream_refused",
      params: { reason: stream.reason, ...spare },
      since: stream.stateSince,
    });
  } else if (refused && (stream.reason === "config_unsafe" || stream.reason === "folder_in_use")) {
    explained = streamAlert({
      code: "backup.stream_settings_unusable",
      params: { reason: stream.reason, ...spare },
      since: stream.stateSince,
    });
  } else if (refused || (stream.state === "off" && STOPPED_BY_ITSELF.has(stream.reason))) {
    explained = stopped;
  }
  const alerts: OngoingAlert[] = [];
  const toSpare = "toSpare" in stream;
  const lag = Math.max(stream.lagMs, toSpare ? (follow?.lagMs ?? 0) : 0);
  if (explained === undefined && (toSpare ? lag > 60_000 : lag >= STREAM_BEHIND_AFTER_MS)) {
    alerts.push(
      streamAlert({
        code: "backup.stream_behind",
        params: toSpare
          ? {
              seconds: Math.ceil(lag / 1000),
              phase:
                follow !== null && (follow.lagMs ?? 0) >= stream.lagMs ? follow.phase : "upload",
              ...spare,
            }
          : { minutes: Math.floor(lag / 60_000) },
        since: new Date(now.getTime() - lag).toISOString(),
      }),
    );
  }
  if (
    (stream.state === "streaming" || stream.state === "paused") &&
    stream.pruneBlockedSince !== undefined
  ) {
    alerts.push(
      streamAlert(
        { code: "backup.stream_retention_blocked", params: spare, since: stream.pruneBlockedSince },
        "warning",
      ),
    );
  }
  if (stream.state === "paused") {
    alerts.push(
      streamAlert({ code: "backup.stream_paused", params: spare, since: stream.stateSince }),
    );
  }
  if (explained !== undefined) alerts.push(explained);
  if (
    stream.bucketProblem !== null &&
    (!toSpare || now.getTime() - Date.parse(stream.bucketProblem.since) >= 120_000)
  ) {
    alerts.push(
      streamAlert({
        code: "backup.stream_bucket_unusable",
        params: spare,
        since: stream.bucketProblem.since,
      }),
    );
  }
  return alerts;
}

export interface BackupOutcomeHolder {
  /** An entry means that destination's most recent backup attempt failed. In memory only: empty
   * after a restart until the next sweep tick. */
  failed: Map<string, { at: string }>;
  /** The most recent backup stopped before any destination call or was interrupted by a settings
   * reload. `sizes` is the free space it needed and found when the code is
   * `backup.staging_space_low`. In memory only, like `failed`. */
  runStopped?: {
    code: string;
    at: string;
    /** The `at` of the first of the unbroken string of runs that stopped on `code`, so a reader
     * that misses a run in between can tell a new string from the same one. */
    since: string;
    sizes?: { neededBytes: number; availableBytes: number };
  };
}

export function recordBackupOutcome(
  h: BackupOutcomeHolder,
  dest: string,
  ok: boolean,
  at: string,
): void {
  if (ok) h.failed.delete(dest);
  else h.failed.set(dest, { at });
}

/**
 * The backups alert source. A fresh destination can still carry a failed last attempt, so overdue
 * and failed are both reported.
 */
export function backupAlertSource(deps: {
  listStatus: () => Promise<BackupStatus>;
  outcomes: BackupOutcomeHolder;
  now: () => Date;
  readStream: () => HostStreamView;
  readSpare?: () => Promise<Pick<SpareFollowFacts, "lagMs" | "phase"> | null>;
}): AlertSource {
  return {
    area: "backup",
    permission: "system.manage",
    async read(): Promise<readonly OngoingAlert[]> {
      const status = await deps.listStatus();
      const stream = deps.readStream();
      const follow = "toSpare" in stream ? ((await deps.readSpare?.()) ?? null) : null;
      const alerts = streamAlerts(stream, deps.now(), follow);
      const streamCurrent =
        "lagMs" in stream &&
        stream.state === "streaming" &&
        ("toSpare" in stream
          ? Math.max(stream.lagMs, follow?.lagMs ?? 0) <= 60000
          : stream.lagMs < STREAM_BEHIND_AFTER_MS);
      if (!status.configured) {
        if (status.loadErrorCode !== undefined) {
          alerts.push({
            key: "backup.archive_settings_unusable",
            code: "backup.archive_settings_unusable",
            params: {},
            severity: "error",
            since: null,
            screen: BACKUP_SCREEN,
          });
        } else if (!streamCurrent) {
          alerts.push({
            key: "backup.disabled",
            code: "backup.disabled",
            params: spareParam(stream),
            severity: "warning",
            since: null,
            screen: BACKUP_SCREEN,
          });
        }
        return alerts;
      }
      const stopped = deps.outcomes.runStopped;
      if (stopped && stopped.code !== "backup.settings_changed") {
        alerts.push({
          key: "backup.run_stopped",
          code: "backup.run_stopped",
          params:
            stopped.code === "backup.staging_space_low"
              ? { errorCode: stopped.code, spaceLow: true, ...stopped.sizes }
              : { errorCode: stopped.code },
          severity: "error",
          since: stopped.at,
          screen: BACKUP_SCREEN,
        });
      }
      for (const d of status.destinations) {
        if (d.stale) {
          alerts.push({
            key: `backup.destination_overdue:${d.id}`,
            code: "backup.destination_overdue",
            params: { destination: d.id },
            severity: "error",
            since: d.lastBackupAt,
            screen: BACKUP_SCREEN,
          });
        }
        const failed = deps.outcomes.failed.get(d.id);
        if (failed) {
          alerts.push({
            key: `backup.destination_failed:${d.id}`,
            code: "backup.destination_failed",
            params: { destination: d.id },
            severity: "warning",
            since: failed.at,
            screen: BACKUP_SCREEN,
          });
        }
      }
      return alerts;
    },
  };
}

/**
 * The sealed-state alert source: raised while this node's last attempt to rewrite its sealed state
 * row failed (`holder` is the refresher's own, `sealed-state.ts`), so a box rebuilt from the bucket
 * would come back with an out-of-date row, or none.
 */
export function sealedStateAlertSource(holder: SealedStateStatus): AlertSource {
  return {
    area: "backup",
    permission: "system.manage",
    async read(): Promise<readonly OngoingAlert[]> {
      if (holder.failedSince === null) return [];
      return [
        {
          key: "backup.sealed_state_failed",
          code: "backup.sealed_state_failed",
          params: { errorCode: holder.errorCode ?? "unknown" },
          severity: "error",
          since: holder.failedSince,
          screen: BACKUP_SCREEN,
        },
      ];
    },
  };
}

/**
 * Raised while this start's attempt at a restored box's first start (`rebuild-first-start.ts`)
 * failed: the box sells but holds its bucket copy until a later start finishes.
 */
export function firstStartAlertSource(holder: { failedSince: string | null }): AlertSource {
  return {
    area: "backup",
    permission: "system.manage",
    async read(): Promise<readonly OngoingAlert[]> {
      if (holder.failedSince === null) return [];
      return [
        {
          key: "restore.first_start_failed",
          code: "restore.first_start_failed",
          params: {},
          severity: "warning",
          since: holder.failedSince,
          screen: BACKUP_SCREEN,
        },
      ];
    },
  };
}

/** Raised for the rest of this start when it found an append-only trigger missing and put it back. */
export function appendOnlyRestoredAlertSource(holder: { restoredAt: string | null }): AlertSource {
  return {
    area: "fiscal",
    permission: "fiscal.view",
    async read(): Promise<readonly OngoingAlert[]> {
      if (holder.restoredAt === null) return [];
      return [
        {
          key: "append_only.triggers_restored",
          code: "append_only.triggers_restored",
          params: {},
          severity: "warning",
          since: holder.restoredAt,
        },
      ];
    },
  };
}

/** The registry supplies the generic unavailable-check alert when this read throws. */
export function staffNoticeAlertSource(read: () => Promise<StaffNoticesRead>): AlertSource {
  return {
    area: "box",
    permission: "system.manage",
    readOutsideTransaction: true,
    async read() {
      if ((await read()).unavailable.length > 0) throw new Error("staff notice check unavailable");
      return [];
    },
  };
}

export function storageAlertSource(deps: {
  space: Pick<FreeSpaceState, "current">;
  disk: Pick<DiskFullState, "since">;
}): AlertSource {
  return {
    area: "box",
    permission: "system.manage",
    async read(): Promise<readonly OngoingAlert[]> {
      const stoppedSince = deps.disk.since();
      if (stoppedSince !== null) {
        return [
          {
            key: "storage.disk_full",
            code: "storage.disk_full",
            params: {},
            severity: "error",
            since: stoppedSince.toISOString(),
            screen: "box-status",
          },
        ];
      }
      const { freeBytes, lowSince } = deps.space.current();
      if (lowSince === null) return [];
      return [
        {
          key: "storage.space_low",
          code: "storage.space_low",
          params: { freeBytes },
          severity: "warning",
          since: lowSince.toISOString(),
          screen: "box-status",
        },
      ];
    },
  };
}

/**
 * `holder` is the in-memory cell the fiscal pass flips (`apps/server/src/pass.ts`) when a drain pass
 * is skipped for a missing AEAT certificate.
 */
export function awaitingCertAlertSource(holder: AwaitingCertStatus): AlertSource {
  return {
    area: "fiscal",
    permission: "fiscal.view",
    async read(): Promise<readonly OngoingAlert[]> {
      if (!holder.current) return [];
      return [
        {
          key: "fiscal.awaiting_certificate",
          code: "fiscal.awaiting_certificate",
          params: {},
          severity: "error",
          since: null,
          screen: "venue-settings",
        },
      ];
    },
  };
}

export function certificateAlertSource(
  seat: Pick<FiscalCertificateSeat, "alerts">,
  deps: { nodeId: string },
): AlertSource {
  return {
    area: "fiscal",
    permission: "fiscal.view",
    read: ({ tx, now }) => seat.alerts(tx, deps, now),
  };
}

/** An agent quiet for longer than this has stopped checking in; printing may be stalled. */
export const AGENT_SILENT_MS = 5 * 60 * 1000;

/** The printing alert source. A drawer pulse never counts — only document jobs surface here. */
export function printingAlertSource(nodeId: string): AlertSource {
  return {
    area: "printing",
    permission: "hardware.manage",
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      const alerts: OngoingAlert[] = [];

      const silentBefore = new Date(now.getTime() - AGENT_SILENT_MS).toISOString();
      const members = (await readNodeMembership(tx))?.body.nodes ?? [];
      const servingNodes = [
        nodeId,
        ...members.filter((node) => !isFencedStanding(node.standing)).map((node) => node.nodeId),
      ];
      const agents = await tx
        .select({ id: printAgents.id, name: printAgents.name, seen: printAgents.lastSeenAt })
        .from(printAgents)
        .where(
          and(
            eq(printAgents.active, true),
            // A NULL `last_seen_at` (an agent never seen) is UNKNOWN under `lt`, so it is excluded and
            // `seen` below is always a real timestamp.
            lt(printAgents.lastSeenAt, silentBefore),
            or(
              isNull(printAgents.nodeId),
              inArray(printAgents.nodeId, servingNodes),
              exists(
                tx
                  .select({ one: sql`1` })
                  .from(printers)
                  .where(
                    and(
                      isA4Printer(),
                      eq(printers.active, true),
                      eq(printers.agentId, printAgents.id),
                    ),
                  ),
              ),
            ),
          ),
        );
      for (const a of agents) {
        // Keyed by id: an agent's display name is not unique.
        alerts.push({
          key: `agent.silent:${a.id}`,
          code: "agent.silent",
          params: { agent: a.name },
          severity: "warning",
          since: new Date(a.seen!).toISOString(),
          screen: "printers",
        });
      }

      for (const r of await printersInTrouble(tx, now)) {
        alerts.push({
          key: `printer.jobs_waiting:${r.id}`,
          code: "printer.jobs_waiting",
          params: { printer: r.name, count: r.count },
          severity: "error",
          since: new Date(r.oldest).toISOString(),
          screen: "printers",
        });
      }
      return alerts;
    },
  };
}

/** An A4 attempt still queued this long after it was due has been taken by no agent. */
export const A4_UNCLAIMED_AFTER_MS = 2 * 60_000;

export type UndeliveredInvoice = { since: string } & (
  | { kind: "failed" | "uncertain" }
  | { kind: "office_printer_unclaimed" | "uncertain_held"; printer: string }
  | { kind: "held" | "queued_behind_hold"; printer: string; hold: A4HoldCode }
);

/** What {@link undeliveredInvoice} needs beyond a sale's delivery status, read once per poll. */
export interface UndeliveredContext {
  /** Each A4 attempt's office printer, by delivery id. */
  officePrinters: ReadonlyMap<string, { id: string; name: string }>;
  /** What an office printer is holding a job it is sending for, by page printer id. */
  sendingHolds: ReadonlyMap<string, A4HoldCode>;
  /** The page printers with an A4 being sent, held or not: their agent is taking their jobs. */
  sendingPrinters: ReadonlySet<string>;
  testPages: Pick<PageTestPages, "holdOn">;
}

/**
 * Applies the same rules as the till's delivery status (`readInvoiceDeliveries`) about whether the
 * original is still owed, and says why.
 */
export function undeliveredInvoice(
  status: InvoiceDeliveryStatus,
  now: Date,
  context: UndeliveredContext,
): UndeliveredInvoice | null {
  const current = status.current;
  if (status.originalCompleted || current === null) return null;
  const officePrinter = () => context.officePrinters.get(current.id!)!;
  if (current.status === "failed" || current.status === "unknown") {
    const since = current.at ?? current.requestedAt;
    if (current.status === "failed") {
      const mayHaveArrived = status.history.some((attempt) => attempt.lateSuccess);
      return { kind: mayHaveArrived ? "uncertain" : "failed", since };
    }
    // `rowAttempt` keeps a hold on A4 rows only.
    return current.printerHold === null
      ? { kind: "uncertain", since }
      : { kind: "uncertain_held", since, printer: officePrinter().name };
  }
  if (current.status === "sending" && current.printerHold !== null) {
    // `at` moves with every renewal, so the alert dates from the request.
    return {
      kind: "held",
      since: current.requestedAt,
      printer: officePrinter().name,
      hold: current.printerHold,
    };
  }
  if (current.medium !== "a4" || current.status !== "queued") return null;
  // A queued A4 delivery reports its due time. One further ahead than the
  // longest retry wait was stamped before the clock stepped back: it is due now, and when it became
  // due is unknown.
  const stampedAhead = Date.parse(current.at!) > Date.parse(latestNextAttempt(now));
  const due = stampedAhead ? now.toISOString() : current.at!;
  if (!stampedAhead && now.getTime() - Date.parse(due) < A4_UNCLAIMED_AFTER_MS) return null;
  const printer = officePrinter();
  const hold = pagePrinterHold(printer.id, context.sendingHolds, context.testPages);
  if (hold !== null) return { kind: "queued_behind_hold", since: due, printer: printer.name, hold };
  if (context.sendingPrinters.has(printer.id)) return null;
  return { kind: "office_printer_unclaimed", since: due, printer: printer.name };
}

async function readUndeliveredContext(
  tx: Transaction,
  saleIds: readonly string[],
  testPages: Pick<PageTestPages, "holdOn">,
): Promise<UndeliveredContext> {
  const attempts = await tx
    .select({ id: invoiceDeliveries.id, printerId: printers.id, name: printers.name })
    .from(invoiceDeliveries)
    .leftJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
    .innerJoin(
      printers,
      and(
        isA4Printer(),
        eq(printers.id, sql`coalesce(${printJobs.printerId}, ${invoiceDeliveries.printerId})`),
      ),
    )
    .where(inArray(invoiceDeliveries.saleId, [...saleIds]));
  const sending = await readSendingPagePrinters(tx);
  const holds = sending.filter((row) => row.hold !== null);
  return {
    officePrinters: new Map(attempts.map((a) => [a.id, { id: a.printerId, name: a.name }])),
    sendingHolds: new Map(holds.map((h) => [h.printerId!, h.hold!])),
    sendingPrinters: new Set(sending.map((row) => row.printerId!)),
    testPages,
  };
}

const originalSent = alias(invoiceDeliveries, "undelivered_original_sent");
const anyDelivery = alias(invoiceDeliveries, "undelivered_any_delivery");

/** The `completed original` rule of `readInvoiceDeliveries` (and of `readOriginalReceiptPrint`,
 * whose receipt jobs are read with their printer), as a filter on `sales`, where a printed copy can
 * count too ({@link noCompletedPrint}). */
function noCompletedOriginal(tx: Transaction) {
  return and(
    notExists(
      tx
        .select({ one: sql`1` })
        .from(originalSent)
        .where(
          and(
            eq(originalSent.saleId, sales.id),
            eq(originalSent.designation, "original"),
            eq(originalSent.status, "sent"),
          ),
        ),
    ),
    noCompletedPrint(tx),
  );
}

/**
 * The sales whose current attempt could be one this source raises for, which
 * {@link readUndeliveredInvoices} decides, less the receipts {@link neitherVoidedNorReissued} excludes.
 */
async function undeliveredCandidates(tx: Transaction) {
  const warnWhileOff = or(
    eq(sales.replacesOriginal, true),
    // Nobody at a till sees a dashboard sale's print fail.
    eq(sales.source, "dashboard"),
    exists(
      tx
        .select({ one: sql`1` })
        .from(billPayments)
        .where(
          and(
            eq(billPayments.workingOrderId, sales.workingOrderId),
            eq(billPayments.readerChoice, "count-paid"),
          ),
        ),
    ),
  )!;
  const invoice = {
    id: sales.id,
    workingOrderId: sales.workingOrderId,
    correctsSaleId: sales.correctsSaleId,
    creditsSaleId: sales.creditsSaleId,
    warnWhileOff: warnWhileOff.mapWith(Boolean),
    inOrders: or(isNotNull(sales.workingOrderId), listedWithoutOrder(sql`${sales}`))!.mapWith(
      Boolean,
    ),
    full: sql<boolean>`${deliversAsFullInvoiceSql()}`.mapWith(Boolean),
    code: invoiceSeries.code,
    number: sales.invoiceNumber,
  };
  const tracked = await tx
    .selectDistinct(invoice)
    .from(invoiceDeliveries)
    .innerJoin(sales, eq(sales.id, invoiceDeliveries.saleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
    .leftJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .where(
      and(
        or(
          inArray(invoiceDeliveries.status, ["failed", "unknown"]),
          and(eq(invoiceDeliveries.status, "queued"), eq(invoiceDeliveries.medium, "a4")),
          and(eq(invoiceDeliveries.status, "sending"), isNotNull(printJobs.printerHold)),
          and(eq(invoiceDeliveries.status, "queued"), eq(printers.active, false), warnWhileOff),
        ),
        listableDocument(tx, sales.id),
        noCompletedOriginal(tx),
      ),
    );
  // A receipt original no delivery row tracks is the current attempt only while the sale has none.
  const untracked = await tx
    .selectDistinct(invoice)
    .from(printers)
    .innerJoin(printJobs, eq(printJobs.printerId, printers.id))
    .innerJoin(sales, eq(sales.id, printJobs.saleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(
      and(
        isReceiptPrinter(),
        or(
          eq(printJobs.status, "failed"),
          and(eq(printJobs.status, "queued"), eq(printers.active, false), warnWhileOff),
        ),
        eq(printJobs.kind, "document"),
        eq(printJobs.receiptCopy, false),
        or(
          deliversAsFullInvoiceSql(),
          and(or(leftUnpaid(tx, sales.id), warnWhileOff), neitherVoidedNorReissued(tx, sales.id)),
        ),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(anyDelivery)
            .where(eq(anyDelivery.saleId, sales.id)),
        ),
        noCompletedOriginal(tx),
      ),
    );
  return [...tracked, ...untracked];
}

export async function readUndeliveredInvoices(
  tx: Transaction,
  now: Date,
  testPages: Pick<PageTestPages, "holdOn">,
) {
  const candidates = await undeliveredCandidates(tx);
  if (candidates.length === 0) return [];
  const ids = candidates.map((sale) => sale.id);
  const statuses = await readInvoiceDeliveriesFor(tx, ids, {
    emailAvailable: false,
    includeSimplifiedEmail: true,
  });
  const context = await readUndeliveredContext(tx, ids, testPages);
  const switchedOff = candidates.some((sale) => sale.warnWhileOff)
    ? await tx
        .select({ id: printers.id })
        .from(printers)
        .where(and(isReceiptPrinter(), eq(printers.active, false)))
    : [];
  return candidates.flatMap((sale) => {
    const status = statuses.get(sale.id)!;
    const { current, originalPrinterId } = status;
    // No printer alert covers a switched-off printer.
    const waitsOnSwitchedOff =
      sale.warnWhileOff &&
      current?.medium === "receipt" &&
      current.status === "queued" &&
      switchedOff.some((printer) => printer.id === originalPrinterId);
    const found = waitsOnSwitchedOff
      ? ({ kind: "failed", since: current.requestedAt } as const)
      : undeliveredInvoice(status, now, context);
    if (found === null) return [];
    const attemptId = status.current?.id;
    const officePrinter = attemptId == null ? undefined : context.officePrinters.get(attemptId);
    return [{ sale, found, officePrinter }];
  });
}

/** The alert wording's variant for a corrective or a receipt's credit, so it has Find a bill's name. */
function correctiveVariant(full: boolean, name: CorrectiveName | undefined): string {
  if (name === "receiptCredit") return "receiptCredit";
  if (name === "replacesOriginal") return full ? "replacement" : "receiptReplacement";
  if (name === "cancellation") return full ? "cancellation" : "receiptCancellation";
  return full ? "corrective" : "receiptCorrection";
}

/** The alert names the invoice number, whether it is a receipt, and its Orders destination if it has
 * one or, for a corrective or a receipt's credit, which kind it is, without including customer details. */
export function invoiceDeliveryAlertSource(deps: {
  testPages: Pick<PageTestPages, "holdOn">;
}): AlertSource {
  return {
    area: "invoice_delivery",
    permission: "report.view",
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      const alerts: OngoingAlert[] = [];
      const undelivered = await readUndeliveredInvoices(tx, now, deps.testPages);
      const names = await correctiveNames(
        tx,
        undelivered.map(({ sale }) => sale.id),
      );
      for (const { sale, found } of undelivered) {
        const invoice = formatInvoiceNumber(sale.code, sale.number);
        const corrective = sale.correctsSaleId !== null || sale.creditsSaleId !== null;
        const params = corrective
          ? { invoice, [correctiveVariant(sale.full, names.get(sale.id))]: true }
          : {
              invoice,
              ...(sale.full ? {} : { receipt: true }),
              ...(sale.inOrders ? { orderId: sale.workingOrderId ?? sale.id } : {}),
            };
        const alert = {
          key: `invoice_delivery.undelivered:${sale.id}`,
          severity: "error",
          since: found.since,
          // Orders opens no other document, so its alert names no screen.
          ...(sale.inOrders ? { screen: "orders" } : {}),
        } as const;
        switch (found.kind) {
          case "failed":
            alerts.push({ ...alert, code: "invoice_delivery.failed", params });
            break;
          case "uncertain":
            alerts.push({ ...alert, code: "invoice_delivery.uncertain", params });
            break;
          case "office_printer_unclaimed":
            alerts.push({
              ...alert,
              code: "invoice_delivery.office_printer_unclaimed",
              params: { ...params, printer: found.printer },
            });
            break;
          case "uncertain_held":
            alerts.push({
              ...alert,
              code: "invoice_delivery.uncertain_held",
              params: { ...params, printer: found.printer },
            });
            break;
          case "held":
            alerts.push({
              ...alert,
              code: "invoice_delivery.held",
              params: { ...params, printer: found.printer, hold: found.hold },
            });
            break;
          case "queued_behind_hold":
            alerts.push({
              ...alert,
              code: "invoice_delivery.queued_behind_hold",
              params: { ...params, printer: found.printer, hold: found.hold },
            });
            break;
        }
      }
      return alerts;
    },
  };
}

export function stationOutputAlertSource(deps: {
  stationStates: (
    tx: Transaction,
    at: Date,
  ) => Promise<
    ReadonlyMap<string, { open: boolean; isDefault: boolean; active: boolean; name: string }>
  >;
}): AlertSource {
  return {
    area: "kitchen",
    permission: "venue.configure",
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      const printersDown = await stationPrintersDown(tx, now);
      const screensDark = await stationScreensDark(tx, now);
      const states = await deps.stationStates(tx, now);
      const closed = printersDown
        .filter((p) => !states.get(p.stationId)?.open)
        .map((p) => p.stationId);
      const waiting = await stationsWithWaitingDishes(tx, now, closed);
      const alerts: OngoingAlert[] = [];
      for (const p of printersDown) {
        if (!states.get(p.stationId)?.open && !waiting.has(p.stationId)) continue;
        alerts.push({
          key: `station.printer_down:${p.stationId}:${p.printerId}`,
          ...(states.get(p.stationId)?.isDefault
            ? { code: "station.default_printer_down" }
            : { code: "station.printer_down" }),
          params: { station: p.stationName, printer: p.printerName },
          severity: "error",
          since: p.since,
          screen: "prep-stations",
        });
      }
      for (const s of screensDark) {
        alerts.push({
          key: `station.screens_dark:${s.stationId}`,
          ...(states.get(s.stationId)?.isDefault
            ? { code: "station.default_screens_dark" }
            : { code: "station.screens_dark" }),
          params: { station: s.stationName },
          severity: "warning",
          since: s.lastSeenAt ?? now.toISOString(),
          screen: "prep-stations",
        });
      }
      return alerts;
    },
  };
}

export function passScreenAlertSource(): AlertSource {
  return {
    area: "kitchen",
    permission: "venue.configure",
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      return (await passScreensDark(tx, now)).map((p) => ({
        key: `kitchen_screen.pass_dark:${p.deviceId}`,
        ...(p.kind === "pass"
          ? { code: "kitchen_screen.pass_dark" }
          : { code: "kitchen_screen.pass_monitor_dark" }),
        params: { device: p.deviceName },
        severity: "warning",
        since: p.lastSeenAt ?? now.toISOString(),
        screen: "devices",
      }));
    },
  };
}

/** A reader at or below this whole-percent battery reading raises a warning. */
export const BATTERY_WARN = 20;
/** At or below this it is an error — the reader is close to dying at the till. */
export const BATTERY_ERROR = 10;
/** Above SumUp's two sequential 20-second status calls; a stalled provider cannot hold alerts open. */
const BATTERY_CHECK_LIMIT_MS = 45_000;

const DEVICE_BATTERY_STALE_MS = 10 * 60_000;

export function deviceBatteryAlertSource(): AlertSource {
  return {
    area: "devices",
    permission: "hardware.manage",
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      const alerts: OngoingAlert[] = [];
      for (const device of await listDevices(tx)) {
        const percent = device.batteryLevel;
        if (
          percent === null ||
          percent > BATTERY_WARN ||
          device.batteryCharging !== false ||
          device.batteryReportedAt === null ||
          now.getTime() - Date.parse(device.batteryReportedAt) > DEVICE_BATTERY_STALE_MS
        )
          continue;
        alerts.push({
          key: `device.battery_low:${device.id}`,
          code: "device.battery_low",
          params: { device: device.label, percent },
          severity: percent <= BATTERY_ERROR ? "error" : "warning",
          since: null,
          screen: "devices",
        });
      }
      return alerts;
    },
  };
}

/**
 * The card-reader alert source: a reader its provider reports offline, and a low battery. A reader
 * whose provider reports no battery raises no battery alert. A status the provider could not read,
 * whether it threw, ran out of time or answered `unreachable`, raises `reader.status_unavailable`
 * and no offline or battery alert; when no reader's status could be read, the area's
 * `alert.source_unavailable` is raised as well. Readable status answers are cached per reader id so
 * a polling dashboard does not call the provider every time; a read that threw or answered
 * `unreachable` is not kept, so the next read asks the provider again.
 */
export function batteryAlertSource(deps: {
  providers: readonly CardProviderContribution[];
  runtimeDeps: () => CardProviderRuntimeDeps;
  cache: Pick<TtlCache<ReaderStatus>, "get">;
}): AlertSource {
  return {
    area: "card_reader",
    permission: "hardware.manage",
    readOutsideTransaction: true,
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      const readers = await tx
        .select({
          id: cardReaders.id,
          provider: cardReaders.provider,
          ref: cardReaders.providerRef,
          name: cardReaders.name,
        })
        .from(cardReaders)
        .where(isNull(cardReaders.disabledAt));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, BATTERY_CHECK_LIMIT_MS);
      });
      let results: ({ kind: "reading"; status: ReaderStatus } | { kind: "unavailable" })[];
      try {
        // One deadline bounds the whole batch while each reader retains its own result.
        const pending = readers.map((r) => {
          const seat = cardProviderById(deps.providers, r.provider);
          return Promise.race([
            deps.cache
              .get(r.id, async () => {
                const status = await seat.readers.status(deps.runtimeDeps(), r.ref);
                if (status.unreachable === true) throw new Error("reader status unreachable");
                return status;
              })
              .then(
                (status) => ({ kind: "reading" as const, status }),
                () => ({ kind: "unavailable" as const }),
              ),
            deadline.then(() => ({ kind: "unavailable" as const })),
          ]);
        });
        results = await Promise.all(pending);
      } finally {
        clearTimeout(timer);
      }
      const alerts: OngoingAlert[] = [];
      readers.forEach((r, i) => {
        const result = results[i]!;
        if (result.kind === "unavailable") {
          alerts.push({
            key: `reader.status_unavailable:${r.id}`,
            code: "reader.status_unavailable",
            params: { reader: r.name },
            severity: "warning",
            since: null,
            screen: "payments",
          });
          return;
        }
        const { status } = result;
        if (status.online === false)
          alerts.push({
            key: `reader.offline:${r.id}`,
            code: "reader.offline",
            params: { reader: r.name },
            severity: "warning",
            since: null,
            screen: "payments",
          });
        const percent = status.batteryPercent ?? null;
        if (percent === null || percent > BATTERY_WARN) return;
        alerts.push({
          key: `reader.battery_low:${r.id}`,
          code: "reader.battery_low",
          params: { reader: r.name, percent },
          severity: percent <= BATTERY_ERROR ? "error" : "warning",
          since: null,
          screen: "payments",
        });
      });
      if (readers.length > 0 && results.every((result) => result.kind === "unavailable")) {
        alerts.push({
          key: "alert.source_unavailable:card_reader",
          code: "alert.source_unavailable",
          params: { area: "card_reader" },
          severity: "error",
          since: now.toISOString(),
        });
      }
      return alerts;
    },
  };
}

// Opening cannot clear a stopped job that still holds an unreleased Cloud job.
export function contentSuggestionsAlertSource(context: TranslationContext): AlertSource {
  return {
    area: "content",
    permission: "menu.manage",
    readOutsideTransaction: true,
    async read({ tx }): Promise<readonly OngoingAlert[]> {
      const run = await readSuggestionRun(tx);
      if (run === null || run.opened || run.waiting === 0 || (await readActiveSuggestionJob(tx)))
        return [];
      const count = await countOfferedSuggestions(tx, await readTranslationSettings(tx, context));
      if (count === 0) return [];
      const params = { count, failed: run.failed };
      const shared = {
        key: "content.suggestions_ready",
        params,
        severity: "notice",
        since: run.finishedAt,
        screen: "translations",
      } as const;
      return [
        run.failed === 0
          ? { ...shared, code: "content.suggestions_ready" }
          : { ...shared, code: "content.suggestions_ready_partly" },
      ];
    },
  };
}

export const JOB_FAILING_MIN_FAILURES = 3;
export const JOB_FAILING_MIN_MS = 600_000;

export function jobFailingAlertSource(deps: {
  views: () => Readonly<Record<string, JobView>>;
  now: () => Date;
}): AlertSource {
  return {
    area: "box",
    permission: "system.manage",
    async read(): Promise<readonly OngoingAlert[]> {
      return Object.entries(deps.views()).flatMap(([name, view]): OngoingAlert[] => {
        if (
          view.ownFailureAlert !== null ||
          view.throwsSinceClean < JOB_FAILING_MIN_FAILURES ||
          view.throwingSince === null ||
          deps.now().getTime() - Date.parse(view.throwingSince) < JOB_FAILING_MIN_MS
        )
          return [];
        return [
          {
            key: `job.failing:${name}`,
            code: "job.failing",
            params: { job: name },
            severity: view.judged ? "error" : "warning",
            since: view.throwingSince,
            screen: "box-status",
          },
        ];
      });
    },
  };
}

export function drawerCloseAlertSource(): AlertSource {
  return {
    area: "drawers",
    permission: "report.view",
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      const drawers = await readDrawerCloseReminders(tx, await readVenueClock(tx), now);
      return drawers.map(({ id, name, since, needsTill }) => {
        const alert = {
          key: `drawer.close_overdue:${id}:${since}`,
          params: { drawer: name },
          severity: "warning",
          since,
        } as const;
        return needsTill
          ? { ...alert, code: "drawer.close_overdue_unassigned", screen: "devices" }
          : { ...alert, code: "drawer.close_overdue", screen: "sales" };
      });
    },
  };
}

export function overpaidBillAlertSource(): AlertSource {
  return {
    area: "bills",
    permission: "report.view",
    async read({ tx, now }) {
      const clock = await readVenueClock(tx);
      const { startAt } = businessDayBounds(clock, businessDayAt(clock, now));
      const bills = await tx
        .select({
          id: workingOrders.id,
          partyId: parties.id,
          orderNumber: workingOrders.orderNumber,
          label: workingOrders.label,
          tableNames: parties.tableNames,
          status: workingOrders.status,
          openedAt: workingOrders.trustedOpenedAt,
          billName: workingOrders.billName,
          billNumber: workingOrders.billNumber,
          source: sales.source,
        })
        .from(workingOrders)
        .leftJoin(parties, eq(parties.id, workingOrders.partyId))
        .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
        .where(
          and(
            or(
              and(or(isNull(workingOrders.partyId),eq(parties.state, "open")), inArray(workingOrders.status, ["open", "placed"])),
              eq(workingOrders.status, "settled"),
            ),
            eq(workingOrders.beforeRestore, false),
            lt(workingOrders.trustedOpenedAt, startAt),
            or(isNull(sales.id), eq(sales.source, "business_day_close")),
            exists(
              tx
                .select({ id: billPayments.id })
                .from(billPayments)
                .where(
                  and(
                    eq(billPayments.workingOrderId, workingOrders.id),
                    eq(billPayments.state, "received"),
                    or(ne(workingOrders.status, "settled"), gt(billPayments.held, 0)),
                  ),
                ),
            ),
          ),
        );
      const tables = await readPartyTables(
        tx,
        bills.flatMap((bill) => (bill.partyId === null ? [] : [bill.partyId])),
        { currentOnly: true },
      );
      const alerts: OngoingAlert[] = [];
      for (const bill of bills) {
        const table =
          bill.partyId === null
            ? bill.label || refusalOrderName(bill.orderNumber, undefined)
            : partyTablesName(bill.tableNames ?? tables.get(bill.partyId) ?? []);
        if (table === "") continue;
        const excess =
          bill.status === "settled"
            ? centsToDecimal(
                (await undecidedPayments(tx, bill.id)).reduce((sum, move) => sum + move.cents, 0),
              )
            : (await readBillExcess(tx, bill.id, { receivedOnly: true })).excess;
        if (excess === undefined || excess === "0.00") continue;
        const { billName, billNumber } = bill;
        const billLabel = billName !== null ? "named" : billNumber !== null ? "numbered" : "plain";
        const alert = {
          key: `bill.refund_due:${bill.id}`,
          severity: "warning",
          since: businessDayBounds(clock, businessDayAt(clock, new Date(bill.openedAt!))).endAt,
          params: { table, amount: excess, billLabel, billName, billNumber },
        } as const;
        alerts.push(
          bill.source === null
            ? { ...alert, code: "bill.refund_due_open" }
            : { ...alert, code: "bill.refund_due_issued" },
        );
      }
      for (const row of excessRefunds(tx)) {
        alerts.push({
          key: `bill.excess_refund:${row.payment}`,
          severity: "error",
          code: "bill.excess_refund",
          ...(row.orderId ? { screen: "orders" } : {}),
          since: row.since,
          params: {
            ...(row.orderId ? { orderId: row.orderId } : {}),
            ...(row.receipt ? { receipt: true } : {}),
            invoice: formatInvoiceNumber(row.code, row.number),
            amount: centsToDecimal(row.excess),
          },
        });
      }
      return alerts;
    },
  };
}
