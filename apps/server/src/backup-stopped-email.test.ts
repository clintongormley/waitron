import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { asc } from "drizzle-orm";
import { CORE_MIGRATIONS, outgoingMail, readSettings } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { recordBackupOutcome, type BackupOutcomeHolder } from "./alert-sources.js";
import { BACKUP_STALE_AFTER_MS } from "./backup-config.js";
import { backupArchiveKey } from "./backup-keys.js";
import { nextFireMs } from "./backup-schedule.js";
import { readDestinationStatus } from "./backup-status.js";
import { BACKUP_WATCH, type BackupReads } from "./backup-stopped-email.js";
import type { BackupRuntimeStatus } from "./backup-supervisor.js";
import {
  createBoxEmailDuty,
  readBoxEmailContext,
  transientBoxAlertMail,
} from "./box-alert-email.js";
import { boxAlertMail } from "./box-alert-mail.js";
import type { EmailDelivery } from "./email-delivery.js";
import { runMailPass } from "./mail-sender.js";
import type { StorageBackend } from "./storage-backend.js";
import type { HostStreamView } from "./stream-host.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";

const REFUSAL = new AppError("backup.destination_request_failed", {
  operation: "put",
  key: "k",
  status: 403,
  name: "AccessDenied",
});
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VENUE = "Corner Bistro";
const OFF: HostStreamView = { state: "off" };

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

type Result = "ok" | "fails" | "refused";
type Places = Partial<Record<"primary" | "bucket" | "cloud", Result>>;

/** The venue over many switch-ons: what survives a restart is here, the rest is in `start()`. */
let now: Date;
let ids: string[];
let storage: Record<string, { stored?: string; unreadable: boolean }>;
let delivery: EmailDelivery;
let mailUp: boolean;
let sent: { to: string; subject: string; text: string }[];
let current: Partial<BackupRuntimeStatus>;
let stream: HostStreamView;
let running: boolean;
let runStart: string;
let openFailed: boolean;
let elapsed: number;
let statusReads: number;
let duringStatusRead: () => void;
let awaitingFirst: boolean;
let readSpare: NonNullable<BackupReads["readSpare"]>;
let unreadableCloud = false;
let weekly: { due: number; lastGood: string | undefined; lost: boolean } | undefined;
let planned: import("./backup-status.js").PlannedAfter | undefined;
let isOverdue: (stored: number) => boolean | Promise<boolean>;
let outcomes: BackupOutcomeHolder;
let duty: ReturnType<typeof createBoxEmailDuty>;
let mail: Parameters<typeof runMailPass>[0];
let primary: boolean;
let quiet: boolean;
let nodeId: string;
let installedAt: Date | null;

async function start(safeMode = false): Promise<void> {
  elapsed = 0;
  openFailed = false;
  outcomes = { failed: new Map() };
  running = false;
  const isPrimary = () => primary;
  const leftovers = await suite.db
    .select({ id: outgoingMail.id })
    .from(outgoingMail)
    .where(transientBoxAlertMail());
  mail = {
    db: suite.db,
    owners: [
      boxAlertMail({
        previousEpisodeMailIds: new Set(leftovers.map((row) => row.id)),
        venueLanguage: "en",
        managementOrigin: "https://waitron.local",
        log: () => {},
      }),
    ],
    now: () => now,
    isPrimary,
    signal: new AbortController().signal,
    log: () => {},
    resolveDelivery: async () => delivery,
    send: async (_smtp, message) => {
      if (!mailUp)
        return {
          status: "rejected",
          serverRefused: false,
          reason: "email.test_connection_refused",
        };
      sent.push({
        to: String(message.to),
        subject: String(message.subject),
        text: String(message.text),
      });
      return { status: "sent" };
    },
  };
  duty = createBoxEmailDuty({
    db: suite.db,
    now: () => now,
    disk: { since: () => null },
    space: { current: () => ({ freeBytes: null, readAt: null, lowSince: null }) },
    moduleNotices: async () => ({ notices: [], unavailable: [] }),
    emailedIncidents: async () => [],
    backupStopped: () => undefined,
    context: async () => ({
      ...(await readBoxEmailContext(suite.db, {
        ring: undefined as never,
        practiceMode: true,
        venueLanguage: "en",
      })),
      delivery,
    }),
    send: async () => "sent",
    isPrimary,
    quiet: () => quiet,
    log: (level, event, fields) => {
      if (event === "box_email.check_failed") throw new Error(JSON.stringify(fields) + level);
    },
    backupReads: {
      safeMode,
      monotonicMs: () => elapsed,
      nodeId,
      readInstallationStart: async () => installedAt,
      outcomes,
      now: () => now,
      readStream: () => stream,
      readSpare: () => readSpare(),
      supervisor: {
        watchSettings: () =>
          ({
            enabled: true,
            isPrimary: primary,
            revision: "r1",
            storedDisabled: false,
            loadErrorCode: null,
            cloud: ids.includes("cloud"),
            destinations: ids.filter((id) => id !== "cloud").map((id) => ({ id })),
            ...current,
          }) as BackupRuntimeStatus,
        get openFailed() {
          return openFailed;
        },
        get runStartedAt() {
          return running ? runStart : undefined;
        },
        cloudTiming: async () => {
          if (unreadableCloud) throw Error("unreadable");
          const storedAt = now.getTime();
          return weekly ? { ...weekly, storedAt } : { storedAt };
        },
        plannedAfter: () => planned,
      },
      listStatus: async () => {
        statusReads++;
        duringStatusRead();
        if (current.loadErrorCode)
          return { configured: false, loadErrorCode: current.loadErrorCode };
        if (openFailed || ids.length === 0) return { configured: false };
        return {
          configured: true,
          destinations: await Promise.all(
            ids.map(async (id) => {
              const { stored, unreadable } = storage[id] ?? { unreadable: false };
              const at = unreadable ? undefined : stored;
              return {
                id,
                lastBackupAt: at ?? null,
                lastBackupStartedAt: at ?? null,
                ageSeconds: null,
                stale: !at || (await isOverdue(Date.parse(at))),
                readErrorCode: null,
                ...(awaitingFirst ? { awaitingFirst } : {}),
              };
            }),
          ),
        };
      },
    },
  });
}

async function check(): Promise<void> {
  await duty.check();
  while ((await runMailPass(mail)).processed);
}

/** The box stays on for `ms`, looking once at the end. */
async function on(ms: number): Promise<void> {
  elapsed += ms;
  now = new Date(now.getTime() + ms);
  await check();
}

/** One backup run now, seen by the next check. */
async function run(places: Places): Promise<void> {
  const at = now.toISOString();
  for (const [id, result] of Object.entries(places)) {
    storage[id] = {
      stored: result === "ok" ? at : storage[id]?.stored,
      unreadable: result === "refused",
    };
    recordBackupOutcome(
      outcomes,
      id,
      result === "ok",
      at,
      result === "refused" ? REFUSAL : undefined,
    );
  }
  await on(60_000);
}

async function off(ms: number): Promise<void> {
  now = new Date(now.getTime() + ms);
  await start();
}

const subjects = () => sent.map((message) => message.subject);
const STOPPED = `${VENUE}: a backup has stopped working`;
const BACK = `${VENUE}: a backup is working again`;
const LINK = "\n\nOpen Backups: https://waitron.local/backup";
const rows = () => suite.db.select().from(outgoingMail).orderBy(asc(outgoingMail.seq));

beforeEach(async () => {
  now = new Date("2026-12-21T03:00:00.000Z");
  ids = ["bucket"];
  storage = {};
  delivery = { mode: "smtp", smtp: { url: "smtp://127.0.0.1:1", from: "box@example.test" } };
  mailUp = true;
  sent = [];
  current = {};
  stream = OFF;
  statusReads = 0;
  duringStatusRead = () => {};
  awaitingFirst = false;
  readSpare = async () => null;
  unreadableCloud = false;
  weekly = undefined;
  planned = undefined;
  isOverdue = (stored) => now.getTime() - stored > BACKUP_STALE_AFTER_MS;
  primary = true;
  quiet = false;
  nodeId = "node-1";
  installedAt = null;
  await seedVenue(suite.db, { name: VENUE });
  await seedPersons(suite.db, {
    id: "p-ben",
    displayName: "Ben",
    role: "admin",
    email: "ben@example.test",
    locale: "en-GB",
  });
  await start();
});

describe("when a backup has stopped", () => {
  it("says nothing for an hour's refusal, then one email two days after the last good copy", async () => {
    await run({ bucket: "ok" });
    await on(HOUR);
    await run({ bucket: "refused" });
    expect(sent).toEqual([]);
    expect(statusReads).toBe(0);
    await on(DAY);
    await run({ bucket: "refused" });
    expect(sent).toEqual([]);
    await on(DAY);
    await on(DAY);
    expect(sent).toEqual([
      {
        to: "ben@example.test",
        subject: STOPPED,
        text: `Not working:\n\nOff-box storage: last good backup 21 Dec 2026. Access was refused.${LINK}`,
      },
    ]);
  });

  it("says nothing for a week switched off when the next backup works", async () => {
    await run({ bucket: "ok" });
    await off(7 * DAY);
    await check();
    await on(DAY / 2);
    await run({ bucket: "ok" });
    await on(DAY);
    expect(sent).toEqual([]);
  });

  it("says nothing when the first backup after a week off fails and the next works", async () => {
    await run({ bucket: "ok" });
    await off(7 * DAY);
    await run({ bucket: "fails" });
    await on(DAY - HOUR);
    await run({ bucket: "ok" });
    await on(DAY);
    expect(sent).toEqual([]);
  });

  it("tells once of a box switched off every night, with the real date", async () => {
    await run({ bucket: "ok" });
    for (let day = 0; day < 5; day++) {
      await on(10 * HOUR);
      await off(14 * HOUR);
      await run({ bucket: "refused" });
    }
    expect(subjects()).toEqual([STOPPED]);
    expect(sent[0]!.text).toContain("last good backup 21 Dec 2026.");
  });

  it("stays told across a restart, then says once that it is back", async () => {
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    await off(HOUR);
    await run({ bucket: "fails" });
    await on(2 * DAY);
    expect(subjects()).toEqual([STOPPED]);
    expect(statusReads).toBe(1);
    await off(HOUR);
    await run({ bucket: "ok" });
    await on(DAY);
    expect(subjects()).toEqual([STOPPED, BACK]);
    expect(sent[1]!.text).toBe(
      `Working again: Off-box storage, last good backup 26 Dec 2026.${LINK}`,
    );
  });

  it("keeps a Cloud failure and its waiting email while safe mode pauses backups", async () => {
    ids = ["cloud", "bucket"];
    mailUp = false;
    await run({ cloud: "fails" });
    await on(3 * DAY);
    const saved = async () => (await readSettings(suite.db, BACKUP_WATCH)).doc.places.cloud;
    const before = await saved();
    expect(before?.told).toHaveLength(1);
    await start(true);
    await run({ bucket: "ok" });
    expect.soft(await saved()).toEqual(before);
    expect((await rows()).some((row) => row.finishedAt === null)).toBe(true);
  });

  it("in safe mode emails only about the restaurant's own storage", async () => {
    ids = ["bucket", "cloud"];
    await start(true);
    await run({ bucket: "fails", cloud: "fails" });
    await on(3 * DAY);
    expect(subjects()).toEqual([STOPPED]);
    expect(sent[0]!.text).toBe(
      `Not working:\n\nOff-box storage: failing since at least 21 Dec 2026.${LINK}`,
    );
  });

  it("puts places failing together in one email, and a later one in a second", async () => {
    ids = ["primary", "bucket", "cloud"];
    await run({ primary: "ok", bucket: "ok", cloud: "ok" });
    await on(HOUR);
    await run({ primary: "fails", bucket: "refused", cloud: "ok" });
    for (let day = 0; day < 3; day++) {
      await on(DAY);
      await run({ primary: "fails", bucket: "refused", cloud: "ok" });
    }
    expect(sent.map((message) => message.text)).toEqual([
      `Not working:\n\nBackup folder: last good backup 21 Dec 2026.\n\nOff-box storage: last good backup 21 Dec 2026. Access was refused.\n\nOther backups: Waitron Cloud, last good backup 22 Dec 2026.${LINK}`,
    ]);
    await run({ primary: "ok", bucket: "refused", cloud: "fails" });
    expect(sent[1]).toMatchObject({
      subject: BACK,
      text: `Working again: Backup folder, last good backup 24 Dec 2026. Still failing: Off-box storage.${LINK}`,
    });
    for (let day = 0; day < 3; day++) {
      await on(DAY);
      await run({ primary: "ok", bucket: "refused", cloud: "fails" });
    }
    expect(subjects()).toEqual([STOPPED, BACK, STOPPED]);
    expect(sent[2]!.text).toContain("Waitron Cloud: last good backup 24 Dec 2026.");
    await run({ primary: "ok", bucket: "ok", cloud: "ok" });
    expect(sent[3]!.text).toBe(
      `Working again: Off-box storage, last good backup 27 Dec 2026; Waitron Cloud, last good backup 27 Dec 2026.${LINK}`,
    );
  });

  it("warns once when late without a failure, strictly past 48 hours", async () => {
    await run({ bucket: "ok" });
    await on(2 * DAY - 60_000);
    expect(statusReads).toBe(0);
    expect(sent).toEqual([]);
    await on(60_000);
    await on(HOUR);
    expect(sent).toEqual([
      {
        to: "ben@example.test",
        subject: STOPPED,
        text: `Not working:\n\nOff-box storage: last good backup 21 Dec 2026.${LINK}`,
      },
    ]);
    await run({ bucket: "ok" });
    expect(subjects()).toEqual([STOPPED, BACK]);
  });

  it("after a restart with a saved failure waits a steady day without a new attempt", async () => {
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await off(4 * DAY);
    await check();
    now = new Date(now.getTime() + DAY);
    await on(DAY - 1);
    expect(sent).toEqual([]);
    await on(1);
    expect(subjects()).toEqual([STOPPED]);
  });

  it("stays quiet on Monday morning after a Sunday closure and failed startup backup", async () => {
    now = new Date("2026-12-26T10:00:00+01:00");
    await run({ bucket: "ok" });
    await off(2 * DAY + 14 * 60_000);
    await run({ bucket: "fails" });
    await on(HOUR);
    expect(sent).toEqual([]);
  });

  it("checks again after a run has hung for a day", async () => {
    await run({ bucket: "ok" });
    await on(2 * DAY - 60_000);
    runStart = now.toISOString();
    running = true;
    await on(DAY - 1);
    expect(statusReads).toBe(0);
    await on(1);
    expect(subjects()).toEqual([STOPPED]);
  });

  it("warns if the backup database cannot open after a good backup", async () => {
    await run({ bucket: "ok" });
    await off(3 * DAY);
    openFailed = true;
    await on(DAY);
    expect(subjects()).toEqual([STOPPED]);
  });

  it("a failed open confirms a saved failure only for the remaining place", async () => {
    ids = ["primary", "bucket"];
    await run({ primary: "ok", bucket: "ok" });
    await run({ primary: "fails", bucket: "fails" });
    await off(3 * DAY);
    ids = ["bucket"];
    openFailed = true;
    await on(HOUR);
    expect(sent.map((m) => m.text)).toEqual([
      `Not working:\n\nOff-box storage: last good backup 21 Dec 2026.${LINK}`,
    ]);
  });

  it("without a good backup a restart still needs a fresh failure", async () => {
    await run({ bucket: "fails" });
    await off(3 * DAY);
    await on(DAY);
    expect(sent).toEqual([]);
    await run({ bucket: "fails" });
    expect(subjects()).toEqual([STOPPED]);
  });

  it("keeps the first day quiet after a holiday with a late weekly file", async () => {
    ids = ["cloud"];
    weekly = { due: now.getTime() + 7 * DAY, lastGood: now.toISOString(), lost: false };
    await run({ cloud: "ok" });
    await off(12 * DAY);
    await on(DAY - 1);
    expect(await rows()).toEqual([]);
    await on(60000);
    expect(subjects()).toEqual([STOPPED]);
  });

  it("waits until weekly Cloud is over 48 hours late without a recorded failure", async () => {
    ids = ["cloud"];
    weekly = { due: now.getTime() + 7 * DAY, lastGood: now.toISOString(), lost: false };
    await run({ cloud: "ok" });
    await on(9 * DAY - 60_000);
    expect(await rows()).toEqual([]);
    await on(1);
    expect(subjects()).toEqual([STOPPED]);
  });

  it.each([true, false])(
    "keeps the first loss through three replacements until confirmation (prior file %s)",
    async (prior) => {
      ids = ["cloud"];
      const previous = now.toISOString();
      await run({ cloud: "ok" });
      await on(DAY);
      weekly = { due: now.getTime(), lastGood: prior ? previous : undefined, lost: true };
      isOverdue = () => true;
      for (let i = 0; i < 3; i++) {
        await run({ cloud: "ok" });
        if (i < 2) await on(DAY - 60_000);
      }
      expect(subjects()).toEqual([STOPPED]);
      unreadableCloud = true;
      await run({ cloud: "ok" });
      expect(subjects()).toEqual([STOPPED]);
      unreadableCloud = false;
      await off(HOUR);
      await on(DAY);
      expect(subjects()).toEqual([STOPPED]);
      expect(sent[0]!.text).toContain(
        prior ? "last good backup 21 Dec 2026" : "failing since at least 22 Dec 2026",
      );
      weekly = { due: now.getTime() + 7 * DAY, lastGood: storage.cloud!.stored, lost: false };
      await check();
      expect(subjects()).toEqual([STOPPED, BACK]);
    },
  );

  it("daily Cloud does not wait for the folder schedule", async () => {
    ids = ["cloud"];
    await run({ cloud: "ok" });
    planned = async () => now.getTime();
    await on(2 * DAY);
    expect(subjects()).toEqual([STOPPED]);
  });

  it("never lists or queues mail when never configured", async () => {
    ids = [];
    await on(3 * DAY);
    expect(statusReads).toBe(0);
    expect(await rows()).toEqual([]);
  });

  it("sends nothing more for a place the alert does not call overdue", async () => {
    ids = ["primary", "bucket"];
    await run({ primary: "ok", bucket: "ok" });
    await run({ primary: "fails", bucket: "fails" });
    storage["primary"]!.stored = new Date(now.getTime() + 3 * DAY).toISOString();
    await on(3 * DAY);
    await on(HOUR);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).not.toContain("Backup folder:");
  });

  it.each([
    ["the folder cannot be read and no run fails", null],
    ["only the planned backups fail", false],
    ["one a person starts on Saturday fails first", true],
  ])("on a Monday to Friday plan, emails on Tuesday night when %s", async (_name, saturday) => {
    const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
    const at = { hour: 23, minute: 0 };
    planned = async (last) =>
      nextFireMs({ kind: "wall-clock", days: [1, 2, 3, 4, 5], at }, clock, last, "seed");
    isOverdue = async (stored) => {
      const key = backupArchiveKey(new Date(stored), { nodeId: BACKUP_NODE_ID });
      const folder = { id: "bucket", list: async () => [{ key, size: 1, mtimeMs: stored }] };
      const read = readDestinationStatus(
        folder as unknown as StorageBackend,
        BACKUP_STALE_AFTER_MS,
        now,
        BACKUP_NODE_ID,
        undefined,
        planned,
      );
      return (await read.status).stale;
    };
    now = new Date("2026-12-25T23:00:00+01:00");
    await run({ bucket: "ok" });
    now = new Date("2026-12-26T12:00:00+01:00");
    if (saturday === null) storage["bucket"]!.unreadable = true;
    if (saturday) await run({ bucket: "fails" });
    const monday = Date.parse("2026-12-28T23:00:00+01:00");
    while (now.getTime() + HOUR < monday) await on(HOUR);
    now = new Date(monday);
    if (saturday !== null) await run({ bucket: "fails" });
    now = new Date(monday);
    await on(DAY);
    expect(sent).toEqual([]);
    await on(60_000);
    expect(sent.map((message) => message.text)).toEqual([
      `Not working:\n\nOff-box storage: last good backup 25 Dec 2026.${LINK}`,
    ]);
  });

  it("dates a first backup that was never made from its first failure", async () => {
    outcomes.runStopped = {
      code: "backup.recovery_key_missing",
      at: now.toISOString(),
      since: now.toISOString(),
    };
    await on(60_000);
    await on(2 * DAY - 2 * 60_000);
    expect(sent).toEqual([]);
    await on(HOUR);
    expect(sent[0]!.text).toBe(
      `Not working:\n\nOff-box storage: failing since at least 21 Dec 2026.${LINK}`,
    );
  });

  it("a place waiting for its first backup is still counted as before", async () => {
    awaitingFirst = true;
    await run({ bucket: "fails" });
    await on(2 * DAY - 2 * 60_000);
    expect(sent).toEqual([]);
    await on(HOUR);
    expect(subjects()).toEqual([STOPPED]);
  });

  it("does not count a run stopped by a change of settings", async () => {
    outcomes.runStopped = {
      code: "backup.settings_changed",
      at: now.toISOString(),
      since: now.toISOString(),
    };
    await on(4 * DAY);
    expect(sent).toEqual([]);
  });

  it("tells of settings that cannot be used after a restart", async () => {
    await run({ bucket: "ok" });
    current = { enabled: false, revision: null, loadErrorCode: "backup.recovery_key_missing" };
    await off(DAY);
    ids = [];
    await check();
    await on(DAY + HOUR);
    expect(sent[0]!.text).toBe(
      `Not working:\n\nOff-box storage: last good backup 21 Dec 2026.${LINK}`,
    );
  });

  it.each([
    [{ lagMs: 1000 }, " Continuous copy, up to date."],
    [{ lagMs: 1000, toSpare: true }, " Copy on the spare box, up to date."],
    [{ lagMs: 16 * 60_000 }, undefined],
  ])("names the continuous copy only while it is up to date: %o", async (view, words) => {
    stream = { state: "streaming", reason: null, bucketProblem: null, ...view } as never;
    readSpare = async () => ({ lagMs: 0, phase: "apply" });
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    if (words === undefined) expect(sent[0]!.text).not.toContain("Other backups");
    else expect(sent[0]!.text).toContain("Other backups:" + words);
  });
});

describe("who is not told", () => {
  it.each([
    ["switched off by a person", () => (current = { enabled: false, storedDisabled: true })],
    ["place removed", () => (ids = ["primary"])],
    ["another box's record", () => (nodeId = "node-2")],
    ["a restored box's record", () => (installedAt = now)],
  ])("sends nothing and forgets the place: %s", async (_name, change) => {
    mailUp = false;
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    expect((await rows()).map((row) => row.status)).toEqual(["rejected"]);
    change();
    await start();
    await check();
    mailUp = true;
    await on(DAY / 2);
    expect(sent).toEqual([]);
    expect((await rows()).map((row) => row.status)).toEqual(["cancelled"]);
    expect((await readSettings(suite.db, BACKUP_WATCH)).doc.places).toEqual({});
  });

  it("keeps the record when the backups are merely not running", async () => {
    await run({ bucket: "ok" });
    current = { enabled: false, revision: null };
    ids = [];
    await on(5 * DAY);
    expect(sent).toEqual([]);
    expect((await readSettings(suite.db, BACKUP_WATCH)).doc.places).toHaveProperty("bucket");
  });

  it("forgets the failure of a place removed and added again", async () => {
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    ids = [];
    await on(60_000);
    ids = ["bucket"];
    await on(60_000);
    await on(3 * DAY);
    expect(subjects()).toEqual([STOPPED]);
    expect((await readSettings(suite.db, BACKUP_WATCH)).doc.places).toEqual({});
  });

  it.each([{ enabled: false, storedDisabled: true, revision: "r2" }, { revision: "r2" }])(
    "queues nothing when the settings change while the storage is read: %o",
    async (change) => {
      await run({ bucket: "ok" });
      await run({ bucket: "fails" });
      duringStatusRead = () => (current = change);
      await on(3 * DAY);
      expect(statusReads).toBe(1);
      expect(await rows()).toEqual([]);
    },
  );

  it("queues nothing when the box stops being the main one while the storage is read", async () => {
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    duringStatusRead = () => (primary = false);
    await on(3 * DAY);
    expect(statusReads).toBe(1);
    expect(await rows()).toEqual([]);
  });

  it("does nothing on a spare box", async () => {
    primary = false;
    await run({ bucket: "fails" });
    await on(3 * DAY);
    expect(await rows()).toEqual([]);
    expect((await readSettings(suite.db, BACKUP_WATCH)).revision).toBe(0);
  });
});

describe("when email does not work", () => {
  it("keeps one email waiting, with that day's facts", async () => {
    mailUp = false;
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    for (let hour = 0; hour < 5 * 24; hour += 6) await on(6 * HOUR);
    const waiting = (await rows()).filter((row) => row.finishedAt === null);
    expect(waiting).toHaveLength(1);
    expect((await rows()).length).toBeGreaterThan(1);
    recordBackupOutcome(outcomes, "bucket", false, now.toISOString(), REFUSAL);
    await on(25 * HOUR);
    mailUp = true;
    await on(HOUR);
    expect(subjects()).toEqual([STOPPED]);
    expect(sent[0]!.text).toContain("Access was refused.");
  });

  it.each([false, true])("sends neither when backups work first (quiet: %s)", async (fresh) => {
    mailUp = false;
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    if (fresh) await off(HOUR);
    quiet = fresh;
    await run({ bucket: "ok" });
    mailUp = true;
    await on(HOUR);
    expect(sent).toEqual([]);
    expect((await rows()).map((row) => row.status)).toEqual(["cancelled"]);
  });

  it("sends an email queued before a restart once", async () => {
    mailUp = false;
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    mailUp = true;
    await off(HOUR);
    await check();
    await on(60_000);
    expect(subjects()).toEqual([STOPPED]);
  });

  it.each(["sending", "unknown"] as const)(
    "says backups are back when the first email is %s",
    async (status) => {
      await run({ bucket: "ok" });
      await run({ bucket: "fails" });
      await on(3 * DAY);
      const claim = { claimToken: "t", claimedAt: now.toISOString(), recipient: "b" };
      const finishedAt = status === "sending" ? null : now.toISOString();
      await suite.db.update(outgoingMail).set({ ...claim, status, finishedAt });
      await run({ bucket: "ok" });
      expect(subjects()).toEqual([STOPPED, BACK]);
    },
  );

  it("queues nothing with no email set up, and one once it is", async () => {
    delivery = { mode: "unconfigured" };
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    await on(DAY);
    expect(await rows()).toEqual([]);
    expect(statusReads).toBe(0);
    delivery = { mode: "smtp", smtp: { url: "smtp://127.0.0.1:1", from: "box@example.test" } };
    await on(60_000);
    await on(60_000);
    expect(subjects()).toEqual([STOPPED]);
  });
});

it("writes once for each run that stored, and nothing between", async () => {
  ids = ["primary", "bucket"];
  runStart = now.toISOString();
  running = true;
  recordBackupOutcome(outcomes, "primary", true, now.toISOString());
  await on(60_000);
  expect((await readSettings(suite.db, BACKUP_WATCH)).revision).toBe(0);
  running = false;
  await run({ primary: "ok", bucket: "ok" });
  await on(HOUR);
  await on(HOUR);
  expect((await readSettings(suite.db, BACKUP_WATCH)).revision).toBe(1);
  await run({ primary: "ok", bucket: "ok" });
  expect((await readSettings(suite.db, BACKUP_WATCH)).revision).toBe(2);
});

it("saves and emails nothing just after a start, and forgets nothing it saw meanwhile", async () => {
  const saved = () => readSettings(suite.db, BACKUP_WATCH);
  await run({ bucket: "ok" });
  const before = await saved();
  await off(3 * DAY);
  quiet = true;
  await run({ bucket: "fails" });
  await on(DAY + HOUR);
  expect([await saved(), await rows(), statusReads]).toEqual([before, [], 0]);
  quiet = false;
  await on(60_000);
  expect(subjects()).toEqual([STOPPED]);

  await off(HOUR);
  quiet = true;
  const told = await saved();
  const at = now.toISOString();
  // The continuous copy is good at one look only.
  const view = { state: "streaming", reason: null, bucketProblem: null };
  stream = { ...view, lagMs: 0 } as never;
  await run({ bucket: "ok" });
  const good = now.toISOString();
  stream = { ...view, lagMs: DAY } as never;
  await on(60_000);
  expect([await saved(), (await rows()).length]).toEqual([told, 1]);
  quiet = false;
  await on(60_000);
  expect(subjects()).toEqual([STOPPED, BACK]);
  expect((await saved()).doc.places).toEqual({
    bucket: { lastGood: at },
    stream: { lastGood: good },
  });
});

it("saves a good backup when the spare box cannot be read", async () => {
  stream = { state: "off", reason: "start_failed", stateSince: "x", toSpare: true };
  readSpare = async () => {
    throw new Error("spare");
  };
  const at = now.toISOString();
  await run({ bucket: "ok" });
  expect((await readSettings(suite.db, BACKUP_WATCH)).doc.places).toEqual({
    bucket: { lastGood: at },
  });
});

it("refuses a record of another shape", () => {
  expect(BACKUP_WATCH.parse({ box: 1, places: {} })).toEqual({ ok: false, field: "box" });
  expect(BACKUP_WATCH.parse({ box: "a", places: [] })).toEqual({ ok: false, field: "places" });
});

describe("the continuous copy", () => {
  const view = (over: object): HostStreamView =>
    ({ state: "streaming", reason: null, lagMs: 0, bucketProblem: null, ...over }) as never;
  const GOOD = view({});
  const BEHIND = view({ lagMs: DAY });
  const OPENING = view({ state: "opening" });
  const REFUSED = view({
    state: "opening",
    bucketProblem: { reason: "access_denied", since: "x" },
  });
  const NOT_STARTED = view({ state: "off", reason: "reseal_required" });
  const SPARE = view({ toSpare: true });
  const SPARE_BEHIND = view({ lagMs: DAY, toSpare: true });
  const UNREACHABLE = { bucketProblem: { reason: "write_failed", since: "x" } };
  const SPARE_UNREACHABLE = view({ ...UNREACHABLE, toSpare: true });
  const STREAM_STOPPED = "Not working:\n\nContinuous copy: ";
  /** The copy reads `next` for `ms`, looked at every `step`. */
  const live = async (next: HostStreamView, ms: number, step = 10 * 60_000) => {
    stream = next;
    for (let at = 0; at < ms; at += step) await on(step);
  };
  const texts = () => sent.map((message) => message.text.replace(LINK, ""));
  const record = () => readSettings(suite.db, BACKUP_WATCH);
  beforeEach(() => {
    ids = [];
    readSpare = async () => ({ lagMs: 0, phase: "apply" });
  });

  it("tells after two days, with the last good day, and once that it is back", async () => {
    await live(GOOD, 2 * HOUR);
    await live(BEHIND, 2 * DAY - HOUR);
    expect(sent).toEqual([]);
    await live(BEHIND, 3 * DAY);
    expect(subjects()).toEqual([STOPPED]);
    await live(GOOD, DAY);
    expect(subjects()).toEqual([STOPPED, BACK]);
    expect(texts()).toEqual([
      `${STREAM_STOPPED}last good backup 21 Dec 2026.`,
      "Working again: Continuous copy, last good backup 26 Dec 2026.",
    ]);
  });

  it.each([
    ["20 minutes behind the storage", { lagMs: 20 * 60_000 }],
    ["2 minutes behind on the spare box", { lagMs: 120_000, toSpare: true }],
  ])("says nothing while it keeps up but stays %s", async (_name, behind) => {
    await live(view({ ...behind, lagMs: 0 }), HOUR);
    await live(view(behind), 4 * DAY);
    expect(sent).toEqual([]);
  });

  it("writes once a day while up to date, and nothing for a short lag", async () => {
    await live(GOOD, 3 * HOUR);
    await live(BEHIND, 50 * 60_000);
    await live(GOOD, 3 * HOUR);
    expect((await record()).revision).toBe(1);
    await live(GOOD, DAY);
    expect((await record()).revision).toBe(2);
  });

  it("dates a copy good until after midnight by the venue's day, across a restart", async () => {
    now = new Date("2026-12-21T18:00:00+01:00");
    await live(GOOD, 6 * HOUR + 40 * 60_000);
    await off(10 * HOUR);
    await live(BEHIND, 3 * DAY);
    expect(texts()).toEqual([`${STREAM_STOPPED}last good backup 22 Dec 2026.`]);
  });

  it("says nothing on return from a week closed when the spare box was switched off first", async () => {
    await live(SPARE, 5 * HOUR);
    await live(SPARE_BEHIND, 3 * HOUR);
    await off(7 * DAY);
    await live(view({ state: "opening", toSpare: true }), 40 * 60_000);
    await live(SPARE, DAY);
    expect(sent).toEqual([]);
  });

  it("tells once of a refused copy on a box switched off every night", async () => {
    await live(GOOD, 5 * HOUR);
    for (let day = 0; day < 4; day++) {
      await off(14 * HOUR);
      await live(REFUSED, 10 * HOUR);
    }
    expect(texts()).toEqual([`${STREAM_STOPPED}last good backup 21 Dec 2026. Access was refused.`]);
  });

  it.each([false, true])(
    "keeps what was told through a reload's moment of off, restarted first: %s",
    async (restarted) => {
      await live(GOOD, HOUR);
      await live(BEHIND, 3 * DAY);
      if (restarted) await off(HOUR);
      await live(OFF, 10 * 60_000);
      await live(OPENING, 20 * 60_000);
      await live(GOOD, HOUR);
      expect(subjects()).toEqual([STOPPED, BACK]);
    },
  );

  it("forgets a copy switched off, and its date", async () => {
    current = { enabled: false, revision: null };
    await live(GOOD, HOUR);
    await live(BEHIND, 2 * DAY - 10 * 60_000);
    await live(OFF, 2 * HOUR);
    expect(sent).toEqual([]);
    expect((await record()).doc.places).toEqual({});
    await live(REFUSED, 3 * DAY);
    expect(texts()).toEqual([
      `${STREAM_STOPPED}failing since at least 23 Dec 2026. Access was refused.`,
    ]);
  });

  it("dates one that never started from its first failure, and leaves a held first start alone", async () => {
    await live(view({ state: "off", reason: "first_start_pending" }), 3 * DAY);
    expect(sent).toEqual([]);
    await live(NOT_STARTED, 3 * DAY);
    expect(texts()).toEqual([`${STREAM_STOPPED}failing since at least 24 Dec 2026.`]);
  });

  it("starts afresh when the spare box takes over from the storage", async () => {
    await live(GOOD, HOUR);
    await live(BEHIND, 3 * DAY);
    await live(SPARE_BEHIND, 3 * DAY);
    expect(subjects()).toEqual([STOPPED, STOPPED]);
    expect(texts()[1]).toBe(
      "Not working:\n\nCopy on the spare box: failing since at least 24 Dec 2026.",
    );
  });

  it("does not take a spare box that cannot be asked for one that has caught up", async () => {
    let lagMs: number | null = 0;
    readSpare = async () => ({ lagMs, phase: "apply" });
    await live(SPARE, HOUR);
    for (let day = 0; day < 4; day++) {
      lagMs = DAY;
      await live(SPARE, DAY);
      lagMs = null;
      await on(60_000);
    }
    expect(texts()).toEqual([
      "Not working:\n\nCopy on the spare box: last good backup 21 Dec 2026.",
    ]);
    lagMs = 0;
    await on(60_000);
    expect(subjects()).toEqual([STOPPED, BACK]);
  });

  it.each([null, { lagMs: null, phase: "upload" as const }])(
    "takes a spare box not yet heard from after a restart as neither back nor failing: %j",
    async (silent) => {
      const caughtUp = readSpare;
      await live(SPARE, HOUR);
      for (let day = 0; day < 5; day++) {
        await off(HOUR);
        readSpare = async () => silent;
        await live(SPARE, 2 * HOUR);
        readSpare = async () => ({ lagMs: DAY, phase: "apply" });
        await live(SPARE, 21 * HOUR);
      }
      expect(texts()).toEqual([
        "Not working:\n\nCopy on the spare box: last good backup 21 Dec 2026.",
      ]);
      readSpare = caughtUp;
      await on(60_000);
      expect(subjects()).toEqual([STOPPED, BACK]);
    },
  );

  it("says nothing of a copy always 20 minutes behind on a box restarted every night", async () => {
    await live(GOOD, HOUR);
    for (let day = 0; day < 5; day++) {
      await off(HOUR);
      await live(OPENING, 20 * 60_000);
      await live(view({ lagMs: 20 * 60_000 }), 22 * HOUR);
    }
    expect(sent).toEqual([]);
  });

  it("names it as up to date, without a date, when only the scheduled backups stopped", async () => {
    ids = ["bucket"];
    stream = GOOD;
    await run({ bucket: "ok" });
    outcomes.runStopped = { code: "x", at: now.toISOString(), since: now.toISOString() };
    await live(GOOD, 3 * DAY);
    expect(texts()).toEqual([
      "Not working:\n\nOff-box storage: last good backup 21 Dec 2026.\n\nOther backups: Continuous copy, up to date.",
    ]);
  });

  it.each([
    [null, ""],
    [0, "\n\nOther backups: Copy on the spare box, up to date."],
  ])("calls the copy on the spare box up to date only once it says so: %j", async (lagMs, line) => {
    ids = ["bucket"];
    readSpare = async () => ({ lagMs, phase: "apply" });
    await run({ bucket: "ok" });
    outcomes.runStopped = { code: "x", at: now.toISOString(), since: now.toISOString() };
    await live(SPARE, 3 * DAY);
    expect(texts()).toEqual([
      `Not working:\n\nOff-box storage: last good backup 21 Dec 2026.${line}`,
    ]);
  });

  it("tells once of a spare box lost after a restart with nothing waiting to be sent", async () => {
    await live(SPARE, HOUR);
    await off(HOUR);
    readSpare = async () => null;
    await live(SPARE_UNREACHABLE, 4 * DAY);
    expect(texts()).toEqual([
      "Not working:\n\nCopy on the spare box: last good backup 21 Dec 2026.",
    ]);
  });

  it.each([
    ["cannot be reached", SPARE_UNREACHABLE, null, true],
    ["answers but refuses the files", SPARE_UNREACHABLE, 0, true],
    ["takes the files but no longer answers", SPARE, null, false],
  ])("does not list as up to date a spare box that %s", async (_name, next, lagMs, told) => {
    ids = ["bucket"];
    await run({ bucket: "ok" });
    outcomes.runStopped = { code: "x", at: now.toISOString(), since: now.toISOString() };
    await live(SPARE, 1.5 * DAY);
    readSpare = async () => ({ lagMs, phase: "apply" });
    await live(next, DAY);
    const scheduled = "Not working:\n\nOff-box storage: last good backup 21 Dec 2026.";
    expect(texts()).toEqual([scheduled]);
    await live(next, 2 * DAY);
    const spare = "\n\nCopy on the spare box: last good backup 22 Dec 2026.";
    expect(texts()).toEqual([scheduled, ...(told ? [scheduled + spare] : [])]);
  });

  it.each([
    ["is behind", SPARE_BEHIND, " Still failing: Copy on the spare box."],
    ["takes files again without a word from the spare box", SPARE, ""],
    ["was switched off", OFF, ""],
  ])(
    "calls the copy still failing in another's back email only if it %s",
    async (_n, next, line) => {
      ids = ["bucket"];
      await run({ bucket: "ok" });
      outcomes.runStopped = { code: "x", at: now.toISOString(), since: now.toISOString() };
      await live(SPARE, HOUR);
      readSpare = async () => null;
      await live(SPARE_BEHIND, 3 * DAY);
      await live(next, 20 * 60_000);
      delete outcomes.runStopped;
      await run({ bucket: "ok" });
      expect(texts().at(-1)).toBe(
        `Working again: Off-box storage, last good backup 24 Dec 2026.${line}`,
      );
    },
  );

  it("says a stopped copy is back only once the spare box answers again", async () => {
    await live(SPARE, HOUR);
    const caughtUp = readSpare;
    readSpare = async () => null;
    await live(SPARE_BEHIND, 3 * DAY);
    await live(SPARE, DAY);
    expect(subjects()).toEqual([STOPPED]);
    readSpare = caughtUp;
    await live(SPARE, DAY);
    expect(subjects()).toEqual([STOPPED, BACK]);
  });

  it("still counts as good a copy whose spare box had caught up and stops answering", async () => {
    await live(SPARE, HOUR);
    readSpare = async () => null;
    await live(SPARE, 4 * DAY);
    expect(sent).toEqual([]);
    await live(SPARE_BEHIND, 3 * DAY);
    expect(texts()).toEqual([
      "Not working:\n\nCopy on the spare box: last good backup 25 Dec 2026.",
    ]);
  });

  it("still counts as failing a copy whose spare box was behind and stops answering", async () => {
    await live(SPARE, HOUR);
    readSpare = async () => ({ lagMs: DAY, phase: "apply" });
    await on(60_000);
    readSpare = async () => null;
    await live(SPARE, 3 * DAY);
    expect(subjects()).toEqual([STOPPED]);
  });

  it("says nothing when the storage's check fails with nothing waiting to be sent", async () => {
    await live(view(UNREACHABLE), 4 * DAY);
    expect(sent).toEqual([]);
  });

  it("tells of the copy and its return whatever the scheduled backups do", async () => {
    ids = ["bucket"];
    isOverdue = () => false;
    await run({ bucket: "ok" });
    outcomes.runStopped = { code: "x", at: now.toISOString(), since: now.toISOString() };
    await live(GOOD, HOUR);
    await live(BEHIND, 3 * DAY);
    await live(GOOD, HOUR);
    expect(texts()).toEqual([
      `${STREAM_STOPPED}last good backup 21 Dec 2026.\n\nOther backups: Off-box storage, last good backup 21 Dec 2026.`,
      "Working again: Continuous copy, last good backup 24 Dec 2026.",
    ]);
  });

  it("keeps the right date when the clock jumps ahead and back while it is good", async () => {
    await live(GOOD, HOUR);
    now = new Date(now.getTime() + 400 * DAY);
    await live(GOOD, 2 * HOUR);
    now = new Date(now.getTime() - 400 * DAY);
    await live(GOOD, 2 * HOUR);
    await live(BEHIND, 3 * DAY);
    expect(texts()).toEqual([`${STREAM_STOPPED}last good backup 21 Dec 2026.`]);
  });

  it("says nothing when the clock is corrected while the copy starts after a closure", async () => {
    await live(GOOD, 5 * HOUR);
    await off(60_000);
    await live(OPENING, 5 * 60_000, 60_000);
    now = new Date(now.getTime() + 3 * DAY);
    await live(OPENING, 2 * 60_000, 60_000);
    await live(GOOD, HOUR);
    expect(sent).toEqual([]);
  });

  it("still tells when the box started with its clock a year ahead", async () => {
    await live(GOOD, 5 * HOUR);
    await off(365 * DAY);
    await live(REFUSED, 5 * 60_000, 60_000);
    now = new Date(now.getTime() - 365 * DAY);
    await live(REFUSED, 4 * DAY);
    expect(subjects()).toEqual([STOPPED]);
  });
});
