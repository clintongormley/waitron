import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { asc } from "drizzle-orm";
import { CORE_MIGRATIONS, outgoingMail, readSettings } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { recordBackupOutcome, type BackupOutcomeHolder } from "./alert-sources.js";
import { BACKUP_STALE_AFTER_MS } from "./backup-config.js";
import type { BackupSchedule } from "./backup-config.js";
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
import type { HostStreamView } from "./stream-host.js";

const REFUSAL = new AppError("backup.destination_request_failed", {
  operation: "put",
  key: "k",
  status: 403,
  name: "AccessDenied",
});
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VENUE = "Corner Bistro";
const DAILY: BackupSchedule = { kind: "wall-clock", days: "daily", at: "auto" };
const OFF: HostStreamView = { state: "off", reason: "not_configured" } as never;

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

type Result = "ok" | "fails" | "refused";
type Places = Partial<Record<"primary" | "bucket" | "cloud", Result>>;

/** The venue over many switch-ons: what survives a restart is here, the rest is in `start()`. */
let now: Date;
let steady: number;
let ids: string[];
let storage: Record<string, { stored?: string; unreadable: boolean }>;
let delivery: EmailDelivery;
let mailUp: boolean;
let sent: { to: string; subject: string; text: string }[];
let current: Partial<BackupRuntimeStatus>;
let stream: HostStreamView;
let running: boolean;
let statusReads: number;
let outcomes: BackupOutcomeHolder;
let duty: ReturnType<typeof createBoxEmailDuty>;
let mail: Parameters<typeof runMailPass>[0];
let primary: boolean;
let nodeId: string;
let installedAt: Date | null;

async function start(): Promise<void> {
  outcomes = { failed: new Map() };
  steady = 0;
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
      steadyNow: () => steady,
      readStream: () => stream,
      supervisor: {
        current: () =>
          ({
            enabled: true,
            isPrimary: primary,
            revision: "r1",
            storedDisabled: false,
            loadErrorCode: null,
            schedule: DAILY,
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
        if (current.loadErrorCode)
          return { configured: false, loadErrorCode: current.loadErrorCode };
        return {
          configured: true,
          destinations: ids.map((id) => {
            const { stored, unreadable } = storage[id] ?? { unreadable: false };
            const at = unreadable ? undefined : stored;
            return {
              id,
              lastBackupAt: at ?? null,
              lastBackupStartedAt: at ?? null,
              ageSeconds: null,
              stale: !at || now.getTime() - Date.parse(at) > BACKUP_STALE_AFTER_MS,
              readErrorCode: null,
            };
          }),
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
  steady += ms;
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
  outcomes.runEndedAt = steady;
  await on(60_000);
}

async function off(ms: number): Promise<void> {
  now = new Date(now.getTime() + ms);
  await start();
}

const subjects = () => sent.map((message) => message.subject);
const STOPPED = `${VENUE}: a backup has stopped working`;
const BACK = `${VENUE}: backups are working again`;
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
        text: "Backups are failing:\n\nOff-box storage: last good backup 21 Dec 2026. It refused the box access.",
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
    expect(sent[1]!.text).toBe("Working again: Off-box storage, 26 Dec 2026.");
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
      "Backups are failing:\n\nBackup folder: last good backup 21 Dec 2026.\n\nOff-box storage: last good backup 21 Dec 2026. It refused the box access.\n\nOther backups: Waitron Cloud, last good backup 22 Dec 2026.",
    ]);
    await run({ primary: "ok", bucket: "refused", cloud: "fails" });
    expect(sent[1]).toMatchObject({
      subject: BACK,
      text: "Working again: Backup folder, 24 Dec 2026. Still failing: Off-box storage.",
    });
    for (let day = 0; day < 3; day++) {
      await on(DAY);
      await run({ primary: "ok", bucket: "refused", cloud: "fails" });
    }
    expect(subjects()).toEqual([STOPPED, BACK, STOPPED]);
    expect(sent[2]!.text).toContain("Waitron Cloud: last good backup 24 Dec 2026.");
    await run({ primary: "ok", bucket: "ok", cloud: "ok" });
    expect(sent[3]!.text).toBe(
      "Working again: Off-box storage, 27 Dec 2026; Waitron Cloud, 27 Dec 2026.",
    );
  });

  it("says nothing of a weekday schedule that works, though the alert says overdue", async () => {
    current = { schedule: { kind: "wall-clock", days: [1, 2, 3, 4, 5], at: "auto" } };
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

  it.each([true, false])(
    "tells when no backup has ended for 50 hours (one running: %s)",
    async (hangs) => {
      await run({ bucket: "ok" });
      running = hangs;
      await on(48 * HOUR);
      expect(sent).toEqual([]);
      await on(2 * HOUR);
      expect(subjects()).toEqual([STOPPED]);
    },
  );

  it("does not count the time before backups were switched on as a missing run", async () => {
    current = { enabled: false, revision: null };
    await on(10 * DAY);
    current = {};
    running = true;
    await on(60_000);
    expect(await rows()).toEqual([]);
    expect((await readSettings(suite.db, BACKUP_WATCH)).revision).toBe(0);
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
      "Backups are failing:\n\nOff-box storage: no good backup since at least 21 Dec 2026.",
    );
  });

  it("does not count a run stopped by a change of settings", async () => {
    outcomes.runStopped = {
      code: "backup.settings_changed",
      at: now.toISOString(),
      since: now.toISOString(),
    };
    for (let day = 0; day < 4; day++) {
      outcomes.runEndedAt = steady;
      await on(DAY);
    }
    expect(sent).toEqual([]);
  });

  it("takes a saved date ahead of the clock as unknown", async () => {
    now = new Date("2027-03-01T03:00:00.000Z");
    await run({ bucket: "ok" });
    now = new Date("2026-12-21T03:00:00.000Z");
    storage = { bucket: { unreadable: true } };
    await start();
    await run({ bucket: "fails" });
    await on(2 * DAY + HOUR);
    expect(sent[0]!.text).toContain("no good backup since at least 21 Dec 2026.");
  });

  it("tells the real date on time when the box restarted before the first failure", async () => {
    await run({ bucket: "ok" });
    await off(DAY);
    await run({ bucket: "refused" });
    await on(DAY + HOUR);
    expect(sent[0]!.text).toContain("last good backup 21 Dec 2026.");
  });

  it("tells of settings that cannot be used after a restart", async () => {
    await run({ bucket: "ok" });
    current = { enabled: false, revision: null, loadErrorCode: "backup.recovery_key_missing" };
    await off(DAY);
    ids = [];
    await check();
    await on(DAY + HOUR);
    expect(sent[0]!.text).toBe(
      "Backups are failing:\n\nOff-box storage: last good backup 21 Dec 2026.",
    );
  });

  it.each([
    [{ state: "streaming", lagMs: 1000 }, " continuous copy, up to date."],
    [
      { state: "streaming", lagMs: 1000, toSpare: true },
      " Copy on the spare box, last good backup 24 Dec 2026.",
    ],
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
    current = { enabled: false, revision: null, schedule: undefined };
    ids = [];
    await on(5 * DAY);
    expect(sent).toEqual([]);
    expect((await readSettings(suite.db, BACKUP_WATCH)).doc.places).toHaveProperty("bucket");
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
    expect(sent[0]!.text).toContain("It refused the box access.");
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

  it("waits for a send in progress before saying backups are back", async () => {
    await run({ bucket: "ok" });
    await run({ bucket: "fails" });
    await on(3 * DAY);
    const sending = { claimToken: "t", claimedAt: now.toISOString(), recipient: "b" };
    await suite.db.update(outgoingMail).set({ ...sending, status: "sending", finishedAt: null });
    await run({ bucket: "ok" });
    expect(await rows()).toHaveLength(1);
    await suite.db.update(outgoingMail).set({ status: "sent", finishedAt: now.toISOString() });
    await on(60_000);
    expect(subjects()).toEqual([STOPPED, BACK]);
  });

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

it("refuses a record of another shape", () => {
  expect(BACKUP_WATCH.parse({ box: 1, places: {} })).toEqual({ ok: false, field: "box" });
  expect(BACKUP_WATCH.parse({ box: "a", places: [] })).toEqual({ ok: false, field: "places" });
});
