import type { NodeStanding } from "@waitron/membership";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  readSettings,
  EQUIPMENT_NOT_NEEDED,
  isReceiptPrinter,
  printers,
  sales,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { ShutdownView } from "./admin-shutdown.js";
import type { TrustedClock } from "@waitron/fiscal";
import { persons } from "@waitron/identity";
import { cardReaders, readPaymentsSettings } from "@waitron/payments";
import type { SpareFollowView } from "./spare-follow.js";
import type { StreamView } from "@waitron/stream";
import type { DiskFullState } from "./disk-full-state.js";
import type { DiskUsage } from "./disk-usage.js";
import type { LeftoverSurvey } from "./free-space-now.js";
import type { FreeSpaceState } from "./free-space-watch.js";
import {
  readStaffNoticesInTurns,
  type OwnedStaffNotice,
  type OwnedStaffNoticeSource,
  type StaffNoticeLog,
} from "./staff-notices.js";
import type {
  LastOfferedUpgrade,
  UpgradeSettingsAnswer,
  UpgradeStatus,
  WaitingUpgrade,
} from "./box-host-client.js";
import type { TimeHealth } from "./time-health.js";
import type { StartClockWaiting } from "./clock-unconfirmed-alert.js";
import type { FiscalOutboxState } from "@waitron/fiscal";
import { codeOf } from "@waitron/server-kit";
import { originalSale } from "./sale-originals.js";
import type { SystemRow } from "./box-system.js";

export interface BoxHealth {
  /** The box's clock when the read was made. */
  at: string;
  sales: { lastAt: string | null };
  notices: OwnedStaffNotice[];
  noticesUnavailable: string[];
  /** Whether this box files records with the tax agency. */
  filing: boolean;
  /** Null when the box does not file, the seat has no outbox, or its read failed. */
  outbox: (FiscalOutboxState & { awaitingCertificate: boolean }) | null;
  stream: StreamView;
  spare?: SpareFollowView | null;
  lastOfferedUpgrade?: LastOfferedUpgrade;
  upgradeBackup?: {
    version: string;
    start: string;
    end: string;
    lastAt?: string;
    installing?: boolean;
    permission?: { name: string | null; at: string; reason: WaitingUpgrade["reason"] };
  };
  shutdown?: ShutdownView & { available: boolean };
  system?: SystemRow;
  clock: {
    sync: TimeHealth;
    /** Present only while this box files records and its start waits for its time. */
    waiting?: StartClockWaiting & { boxAt: string };
  };
  notNeeded?: Record<"printers" | "readers", boolean>;
  printers: { id: string; name: string }[];
  /** Null when the payments module is off: its table does not exist. */
  readers: { id: string; name: string }[] | null;
  otherCardMachines?: string[];
  role: "main" | "replaced" | "removed";
  /** False on a mirror or fenced node, whose read-only gate refuses a free-space deletion. */
  canFree: boolean;
  disk: DiskUsage & {
    notLocked?: true;
    stoppedSince: string | null;
    lowSince: string | null;
    reclaimable: LeftoverSurvey;
  };
}

export interface BoxHealthReaders {
  now: () => Date;
  notices: {
    /** Settled before the first source's turn, so a wait here holds no write lock. */
    sources: () => readonly OwnedStaffNoticeSource[] | Promise<readonly OwnedStaffNoticeSource[]>;
    clock: Pick<TrustedClock, "now">;
    filing: () => boolean;
    log: StaffNoticeLog;
  };
  stream: () => StreamView;
  spare?: () => Promise<SpareFollowView | null>;
  /** Absent when the fiscal seat has no outbox. `read` must only select. */
  outbox?: {
    read: (tx: Transaction) => Promise<FiscalOutboxState>;
    awaitingCertificate: () => boolean;
  };
  /** Absent where nothing waits for the start's time. */
  startClock?: () => StartClockWaiting | null;
  timeHealth: () => Promise<TimeHealth>;
  upgradeBackup?: {
    status: () => Promise<UpgradeStatus>;
    settings: () => Promise<UpgradeSettingsAnswer> | undefined;
    last: () => Promise<string | undefined>;
  };
  lastOfferedUpgrade?: () => Promise<LastOfferedUpgrade | null>;
  shutdown?: () => Promise<BoxHealth["shutdown"]>;
  system?: () => Promise<SystemRow | undefined>;
  disk: Pick<DiskFullState, "since">;
  space: Pick<FreeSpaceState, "current">;
  diskNotLocked?: () => Promise<boolean>;
  /** May be cached; its `freeBytes` is replaced by `free()`'s. */
  usage: () => Promise<DiskUsage>;
  /** The venue folder's free space, read on every call. */
  free: () => Promise<number | null>;
  leftovers: () => Promise<LeftoverSurvey>;
  /** Boot's own test of whether the payments migration set is applied. */
  paymentsEnabled: boolean;
  standing?: NodeStanding | undefined;
  canFree: () => boolean;
}

/** The person's display name; null when no person row has the id. */
export async function displayNameOf(tx: Transaction, personId: string): Promise<string | null> {
  const [row] = await tx
    .select({ displayName: persons.displayName })
    .from(persons)
    .where(eq(persons.id, personId));
  return row?.displayName ?? null;
}

export async function lastSaleAt(db: Database, includeCorrections = true, nodeId?: string) {
  const [last] = await db
    .select({ issuedAt: sql<string>`${sales.issuedAt}` })
    .from(includeCorrections ? sales : sql`${sales} indexed by sales_issued_idx`)
    .where(
      and(
        includeCorrections ? undefined : originalSale(sql`${sales}`),
        nodeId === undefined ? undefined : eq(sales.nodeId, nodeId),
      ),
    )
    .orderBy(desc(sales.issuedAt))
    .limit(1);
  return last?.issuedAt ?? null;
}

const OUTBOX_WROTE = new Error("the fiscal outbox read changed rows");

async function readUpgradeBackup(db: Database, read: BoxHealthReaders["upgradeBackup"]) {
  if (!read) return;
  const { waiting, installing } = await read.status();
  if (!waiting || (!waiting.permission && waiting.reason !== "backup")) return;
  const answer = await read.settings();
  if (!answer?.ok) return;
  const { automatic, start, end } = answer.settings;
  if (!automatic || !start || !end) return;
  const facts = { version: waiting.version, start, end, ...(installing ? { installing } : {}) };
  if (waiting.permission) {
    const { personId, at } = waiting.permission;
    const name = await displayNameOf(db, personId);
    return { ...facts, permission: { name, at, reason: waiting.reason } };
  }
  const lastAt = await read.last().catch(() => undefined);
  return { ...facts, ...(lastAt === undefined ? {} : { lastAt }) };
}

function activePrinters(db: Database | Transaction) {
  return db
    .select({ id: printers.id, name: printers.name })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.active, true)))
    .orderBy(asc(printers.name));
}
function activeReaders(db: Database | Transaction) {
  return db
    .select({ id: cardReaders.id, name: cardReaders.name })
    .from(cardReaders)
    .where(and(isNull(cardReaders.disabledAt), isNull(cardReaders.deletedAt)))
    .orderBy(asc(cardReaders.name));
}

export async function equipmentPresent(tx: Transaction, kind: "printers" | "readers") {
  if (kind === "printers") return (await activePrinters(tx)).length > 0;
  return (
    (await activeReaders(tx)).length > 0 ||
    (await readPaymentsSettings(tx)).doc.otherCardMachines.length > 0
  );
}

export async function collectBoxHealth(
  db: Database,
  readers: BoxHealthReaders,
): Promise<BoxHealth> {
  const at = readers.now().toISOString();
  // Not `withTransaction`: its closing change-log drain is a write, which a full disk refuses.
  const rows = await db.withWriteLock(async () => {
    const lastAt = await lastSaleAt(db, false);
    const printerRows = await activePrinters(db);
    const readerRows = readers.paymentsEnabled ? await activeReaders(db) : null;
    const { doc: notNeeded } = await readSettings(db, EQUIPMENT_NOT_NEEDED).catch(
      (error: unknown) => {
        if (codeOf(error) !== "settings.invalid") throw error;
        readers.notices.log.log("error", "staff_notice.source_unavailable", {
          owner: "equipment-not-needed",
          errorCode: codeOf(error),
        });
        return { doc: null };
      },
    );
    const otherCardMachines =
      readerRows?.length === 0
        ? await readPaymentsSettings(db)
            .then(({ doc }) => doc.otherCardMachines.map(({ name }) => name))
            .catch((error: unknown) => {
              readers.notices.log.log("error", "staff_notice.source_unavailable", {
                owner: "other-card-machines",
                errorCode: codeOf(error),
              });
              return null;
            })
        : [];
    return {
      notNeeded,
      otherCardMachines,
      lastAt,
      printers: printerRows,
      readers: readerRows,
    };
  });

  const filing = readers.notices.filing();
  const noticeLog = readers.notices.log;
  const noticeRead = noticeLog.begin();
  const sources = await readers.notices.sources();
  const read = await readStaffNoticesInTurns(
    db,
    sources.map(({ owner, source }) => ({
      owner,
      source: { read: (ctx) => source.read({ ...ctx, filing: { enabled: filing } }) },
    })),
    { reading: readers.notices.clock.now(), log: noticeLog.log },
  );

  const noticesUnavailable = [...read.unavailable];
  if (rows.otherCardMachines === null) noticesUnavailable.push("other-card-machines");
  let outbox: BoxHealth["outbox"] = null;
  const outboxReader = readers.outbox;
  const readsOutbox = filing && outboxReader !== undefined;
  if (readsOutbox) {
    const changes = () => db.all<{ n: number }>(sql`select total_changes() as n`)[0]!.n;
    try {
      // Thrown inside the turn, so whatever a writing read changed goes with it.
      const state = await db.withWriteLock(async () => {
        const before = changes();
        const answer = await outboxReader.read(db);
        if (changes() !== before) throw OUTBOX_WROTE;
        return answer;
      });
      outbox = { ...state, awaitingCertificate: outboxReader.awaitingCertificate() };
    } catch (error) {
      const errorCode = error === OUTBOX_WROTE ? "box_health.outbox_wrote" : codeOf(error);
      noticeLog.log("error", "staff_notice.source_unavailable", {
        owner: "fiscal-outbox",
        errorCode,
      });
      noticesUnavailable.push("fiscal-outbox");
    }
  }
  // An outbox this read did not try stays failing until a read that tries it succeeds.
  noticeRead.settle([
    ...noticesUnavailable,
    ...(readsOutbox ? [] : ["fiscal-outbox"]),
    ...(rows.notNeeded ? [] : ["equipment-not-needed"]),
  ]);

  const [
    usage,
    free,
    reclaimable,
    sync,
    lastOfferedUpgrade,
    shutdown,
    notLocked,
    upgradeBackup,
    system,
  ] = await Promise.all([
    readers.usage(),
    readers.free(),
    readers.leftovers(),
    readers.timeHealth(),
    readers.lastOfferedUpgrade?.().catch(() => null),
    readers.shutdown?.(),
    readers.diskNotLocked?.().catch(() => false),
    readUpgradeBackup(db, readers.upgradeBackup).catch(() => undefined),
    readers.system?.().catch(() => undefined),
  ]);

  const stream: StreamView & { pruneBlockedSince?: string } = { ...readers.stream() };
  delete stream.pruneBlockedSince;

  const waiting = readers.startClock?.() ?? null;
  const canFree = readers.canFree();
  return {
    at,
    sales: { lastAt: rows.lastAt },
    notices: read.notices,
    noticesUnavailable,
    filing,
    outbox,
    stream,
    ...(readers.spare === undefined ? {} : { spare: await readers.spare() }),
    ...(upgradeBackup ? { upgradeBackup } : {}),
    ...(lastOfferedUpgrade == null ? {} : { lastOfferedUpgrade }),
    ...(shutdown === undefined ? {} : { shutdown }),
    ...(system === undefined ? {} : { system }),
    clock: {
      sync,
      ...(waiting === null ? {} : { waiting: { boxAt: at, ...waiting } }),
    },
    ...(rows.notNeeded?.printers || rows.notNeeded?.readers ? { notNeeded: rows.notNeeded } : {}),
    printers: rows.printers,
    readers: rows.readers,
    ...(rows.otherCardMachines?.length ? { otherCardMachines: rows.otherCardMachines } : {}),
    canFree,
    role: canFree ? "main" : readers.standing === "sell-only" ? "replaced" : "removed",
    disk: {
      ...usage,
      ...(notLocked ? { notLocked: true } : {}),
      freeBytes: free,
      stoppedSince: readers.disk.since()?.toISOString() ?? null,
      lowSince: readers.space.current().lowSince?.toISOString() ?? null,
      reclaimable,
    },
  };
}
