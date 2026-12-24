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
import { BACKUP_WATCH } from "./backup-stopped-email.js";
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
const OFF: HostStreamView = { state: "off", reason: "not_configured" } as never;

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
let statusReads: number;
let duringStatusRead: () => void;
let readSpare: () => Promise<null>;
let isOverdue: (stored: number) => boolean | Promise<boolean>;
let outcomes: BackupOutcomeHolder;
let duty: ReturnType<typeof createBoxEmailDuty>;
let mail: Parameters<typeof runMailPass>[0];
let primary: boolean;
let nodeId: string;
let installedAt: Date | null;

async function start(): Promise<void> {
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
    log: (level, event, fields) => {
      if (event === "box_email.check_failed") throw new Error(JSON.stringify(fields) + level);
    },
    backupReads: {
      nodeId,
      readInstallationStart: async () => installedAt,
      outcomes,
      now: () => now,
      readStream: () => stream,
      readSpare: () => readSpare(),
      supervisor: {
        current: () =>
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
        get running() {
          return running;
        },
      },
      listStatus: async () => {
        statusReads++;
        duringStatusRead();
        if (current.loadErrorCode)
          return { configured: false, loadErrorCode: current.loadErrorCode };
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
  readSpare = async () => null;
  isOverdue = (stored) => now.getTime() - stored > BACKUP_STALE_AFTER_MS;
  primary = true;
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

  it("says nothing while no backup has failed, though the alert says overdue", async () => {
    await run({ bucket: "ok" });
    await on(3 * DAY);
    await run({ bucket: "ok" });
    expect(sent).toEqual([]);
  });

  it("sends nothing before a backup fails again after a restart", async () => {
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await off(4 * DAY);
    await check();
    expect(sent).toEqual([]);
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
    ["only the planned backups fail", false],
    ["one a person starts on Saturday fails first", true],
  ])("on a Monday to Friday plan, emails on Tuesday night when %s", async (_name, saturday) => {
    const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
    const at = { hour: 23, minute: 0 };
    isOverdue = async (stored) => {
      const key = backupArchiveKey(new Date(stored), { nodeId: BACKUP_NODE_ID });
      const folder = { id: "bucket", list: async () => [{ key, size: 1, mtimeMs: stored }] };
      const read = readDestinationStatus(
        folder as unknown as StorageBackend,
        BACKUP_STALE_AFTER_MS,
        now,
        BACKUP_NODE_ID,
        undefined,
        async (last) =>
          nextFireMs({ kind: "wall-clock", days: [1, 2, 3, 4, 5], at }, clock, last, "seed"),
      );
      return (await read.status).stale;
    };
    now = new Date("2026-12-25T23:00:00+01:00");
    await run({ bucket: "ok" });
    now = new Date("2026-12-26T12:00:00+01:00");
    if (saturday) await run({ bucket: "fails" });
    const monday = Date.parse("2026-12-28T23:00:00+01:00");
    while (now.getTime() + HOUR < monday) await on(HOUR);
    now = new Date(monday);
    await run({ bucket: "fails" });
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
    [{ state: "streaming", lagMs: 1000 }, " Continuous copy, up to date."],
    [{ state: "streaming", lagMs: 1000, toSpare: true }, " Copy on the spare box, up to date."],
    [{ state: "streaming", lagMs: 16 * 60_000 }, undefined],
  ])("names the continuous copy only while it is up to date: %o", async (view, words) => {
    stream = view as never;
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

  it("sends neither email when backups work first", async () => {
    mailUp = false;
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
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

it("saves a good backup when the spare box cannot be read", async () => {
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
