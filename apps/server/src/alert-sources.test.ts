import { suggestionEvidence } from "@waitron/menu/test/suggestion-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  contentSuggestionJobs,
  contentSuggestions,
  recordSuggestionJobEnded,
  resolveTranslationCells,
  writeContentLanguages,
} from "@waitron/menu";
import {
  CORE_MIGRATIONS,
  devices,
  printAgents,
  printJobs,
  printers,
  products,
  kitchenStations,
  type Database,
  withTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import {
  seedTaxpayer,
  seedDevice,
  seedVenue,
  seedVenueSettings,
  attachStationPrinterForTest,
} from "@waitron/db/testing/seed.js";
import type { AlertSource } from "@waitron/module";
import type { StreamStatus, StreamView } from "@waitron/stream";
import {
  cardReaders,
  type CardProviderContribution,
  type CardProviderRuntimeDeps,
  PAYMENTS_MIGRATIONS,
  type ReaderStatus,
} from "@waitron/payments";
import { MAX_DELIVERY_ATTEMPTS, resendPrintJob } from "@waitron/printing";
import {
  awaitingCertAlertSource,
  backupAlertSource,
  type BackupOutcomeHolder,
  batteryAlertSource,
  deviceBatteryAlertSource,
  certificateAlertSource,
  contentSuggestionsAlertSource,
  BATTERY_ERROR,
  BATTERY_WARN,
  appendOnlyRestoredAlertSource,
  firstStartAlertSource,
  overpaidBillAlertSource,
  printingAlertSource,
  stationOutputAlertSource,
  recordBackupOutcome,
  sealedStateAlertSource,
  STREAM_BEHIND_AFTER_MS,
  storageAlertSource,
} from "./alert-sources.js";
import { unreadDestination, type BackupStatus, type DestinationStatus } from "./backup-status.js";
import {
  provisionBillVenue,
  refundAsManager,
  seatedWith,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { closeBillOnNextDay, clockAtIso } from "./testing/later-sale-date-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { deleteCardReader } from "./card-reader-delete.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { createDiskFullState } from "./disk-full-state.js";
import { createFreeSpaceState } from "./free-space-watch.js";
import type { SealedStateStatus } from "./sealed-state.js";
import type { HostStreamView } from "./stream-host.js";
import { createTtlCache } from "./ttl-cache.js";

const NOW = new Date("2026-09-15T12:00:00Z");
const ctx = { tx: {} as never, now: NOW };

describe("overpaid table bills after closing time", () => {
  const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

  it("counts bills only after closing and keeps one warning through a partial refund", async () => {
    const venue = await provisionBillVenue(suite.db);
    const served = await seatedWith(venue, "Croquettes", "Croquettes");
    const empty = await seatedWith(venue, "Croquettes");
    const emptyPayment = await takeCashContribution(venue, empty.tabId, "5.00");
    expect((await cancelItemHttp(suite.db, venue.app, venue.cookie, empty.tabId, 1)).status).toBe(
      200,
    );
    const paymentId = await takeCashContribution(venue, served.tabId, "15.00");
    expect(await cancelItemHttp(suite.db, venue.app, venue.cookie, served.tabId, 1)).toMatchObject({
      status: 200,
    });
    const source = overpaidBillAlertSource();
    expect(source).toMatchObject({ area: "bills", permission: "report.view" });
    const read = (now: Date) => withTransaction(suite.db, async (tx) => source.read({ tx, now }));
    const { closedAt, outcome } = await closeBillOnNextDay(venue, served.tabId);
    expect(outcome).toMatchObject({ kind: "issued" });
    const at = new Date(closedAt.getTime() + 60_000);
    const warning = {
      key: "bill.overpaid",
      severity: "warning",
      code: "bill.overpaid",
      screen: "sales",
      since: new Date(closedAt.getTime() - 60_000).toISOString(),
    };
    expect(await read(at)).toEqual([
      { ...warning, params: { count: 1, billIds: [served.tabId], allIssued: true } },
    ]);
    await closeBillOnNextDay(venue, empty.tabId);
    const both = [
      {
        ...warning,
        params: {
          count: 2,
          billIds: expect.arrayContaining([served.tabId, empty.tabId]),
          allIssued: false,
        },
      },
    ];
    expect(await read(at)).toEqual(both);
    const refundVenue = { ...venue, app: venue.appAt(clockAtIso(at.toISOString())) };
    await expect(
      refundAsManager(refundVenue, served.tabId, paymentId, "2.00", { overpaid: true }),
    ).resolves.toMatchObject({ status: 200 });
    expect(await read(at)).toEqual(both);
    await expect(
      refundAsManager(refundVenue, served.tabId, paymentId, "3.00", { overpaid: true }),
    ).resolves.toMatchObject({ status: 200 });
    expect(await read(at)).toEqual([
      { ...warning, params: { count: 1, billIds: [empty.tabId], allIssued: false } },
    ]);
    await expect(
      refundAsManager(refundVenue, empty.tabId, emptyPayment, "5.00", { overpaid: true }),
    ).resolves.toMatchObject({ status: 200 });
    expect(await read(at)).toEqual([]);
  });

  it("warns of a bill left open and overpaid once its business day ends, not saying the day close issued its receipt", async () => {
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(new Date("2026-11-22T12:00:00.000Z"));
    const venue = await provisionBillVenue(suite.db);
    const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
    await takeCashContribution(venue, tabId, "30.00");
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    expect((await cancelItemHttp(suite.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
    const read = (now: string) =>
      withTransaction(suite.db, (tx) => overpaidBillAlertSource().read({ tx, now: new Date(now) }));
    const dayEnds = "2026-11-23T04:00:00.000Z";
    expect(await read("2026-11-23T03:59:59.999Z")).toEqual([]);
    expect(await read(dayEnds)).toEqual([
      {
        key: "bill.overpaid",
        severity: "warning",
        code: "bill.overpaid",
        screen: "sales",
        since: dayEnds,
        params: { count: 1, billIds: [tabId], allIssued: false, open: true },
      },
    ]);
  });

  it("says a bill is open once one the day close closed is reopened, still saying it issued every receipt", async () => {
    const venue = await provisionBillVenue(suite.db);
    const closeOverpaid = async () => {
      const { tabId } = await seatedWith(venue, "Croquettes", "Croquettes");
      await takeCashContribution(venue, tabId, "15.00");
      expect((await cancelItemHttp(suite.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
      const { closedAt, outcome } = await closeBillOnNextDay(venue, tabId);
      expect(outcome).toMatchObject({ kind: "issued" });
      return { tabId, closedAt };
    };
    const closed = await closeOverpaid();
    const reopened = await closeOverpaid();
    const read = async () => {
      const [alert] = await withTransaction(suite.db, (tx) =>
        overpaidBillAlertSource().read({ tx, now: reopened.closedAt }),
      );
      return alert?.params;
    };
    const both = {
      count: 2,
      billIds: expect.arrayContaining([closed.tabId, reopened.tabId]),
      allIssued: true,
    };
    expect(await read()).toEqual(both);
    const approver = { personId: venue.adminId, pin: "1234" };
    expect((await reopenInPlace(venue, reopened.tabId, { approver })).status).toBe(200);
    expect(await read()).toEqual({ ...both, open: true });
  });
});

const OFF: () => StreamView = () => ({ state: "off" });

function src(
  status: BackupStatus,
  outcomes: BackupOutcomeHolder,
  readStream: () => HostStreamView = OFF,
) {
  return backupAlertSource({
    listStatus: async () => status,
    outcomes,
    now: () => NOW,
    readStream,
  });
}

const stream = (overrides: Partial<StreamStatus>): StreamStatus => ({
  state: "streaming",
  generation: "gen-0-node-a-20260915T110000Z",
  reason: null,
  stateSince: "2026-09-15T11:00:00.000Z",
  bucketProblem: null,
  lagMs: 0,
  lastConfirmedUploadAt: "2026-09-15T11:59:00.000Z",
  ...overrides,
});

describe("firstStartAlertSource", () => {
  it("raises restore.first_start_failed, since the failure, while the first start is unfinished", async () => {
    const at = "2026-09-15T11:20:00.000Z";
    expect(await firstStartAlertSource({ failedSince: at }).read(ctx)).toEqual([
      {
        key: "restore.first_start_failed",
        code: "restore.first_start_failed",
        params: {},
        severity: "warning",
        since: at,
        screen: "backup",
      },
    ]);
    expect(await firstStartAlertSource({ failedSince: null }).read(ctx)).toEqual([]);
  });
});

describe("appendOnlyRestoredAlertSource", () => {
  it("raises append_only.triggers_restored, since the start, only when a start put a trigger back", async () => {
    const at = "2026-10-11T10:00:00.000Z";
    const source = appendOnlyRestoredAlertSource({ restoredAt: at });
    expect(source.area).toBe("fiscal");
    expect(source.permission).toBe("fiscal.view");
    expect(await source.read(ctx)).toStrictEqual([
      {
        key: "append_only.triggers_restored",
        code: "append_only.triggers_restored",
        params: {},
        severity: "warning",
        since: at,
      },
    ]);
    expect(await appendOnlyRestoredAlertSource({ restoredAt: null }).read(ctx)).toEqual([]);
  });
});

describe("storageAlertSource", () => {
  const GIB = 1024 ** 3;
  const t1 = new Date("2026-10-22T09:00:00.000Z");
  const t2 = new Date("2026-10-22T09:01:00.000Z");
  const t3 = new Date("2026-10-22T09:02:00.000Z");
  const log = () => {};

  function setup() {
    const space = createFreeSpaceState({ log });
    const disk = createDiskFullState({
      dir: "/venue",
      now: () => t3,
      log,
      statfs: async () => ({ bavail: 0, frsize: 4096 }),
    });
    return { space, disk, source: storageAlertSource({ space, disk }) };
  }

  it("belongs to the box area and needs system.manage", () => {
    const { source } = setup();
    expect(source.area).toBe("box");
    expect(source.permission).toBe("system.manage");
  });

  it("raises nothing while the disk has room and no save has failed", async () => {
    const { space, source } = setup();
    space.record(10 * GIB, t1);
    expect(await source.read(ctx)).toEqual([]);
  });

  it("raises storage.space_low with the latest free space, since the warning began", async () => {
    const { space, source } = setup();
    space.record(GIB, t1);
    space.record(GIB / 2, t2);
    expect(await source.read(ctx)).toStrictEqual([
      {
        key: "storage.space_low",
        code: "storage.space_low",
        params: { freeBytes: GIB / 2 },
        severity: "warning",
        since: t1.toISOString(),
        screen: "box-status",
      },
    ]);
  });

  it("raises storage.disk_full, since the stop began, and leaves the warning out", async () => {
    const { space, disk, source } = setup();
    space.record(GIB, t1);
    space.record(GIB / 2, t2);
    disk.noteRefused();
    expect(await source.read(ctx)).toStrictEqual([
      {
        key: "storage.disk_full",
        code: "storage.disk_full",
        params: {},
        severity: "error",
        since: t3.toISOString(),
        screen: "box-status",
      },
    ]);
  });

  it("raises storage.disk_full with room on the disk too", async () => {
    const { space, disk, source } = setup();
    space.record(10 * GIB, t1);
    disk.noteRefused();
    expect(await source.read(ctx)).toStrictEqual([
      {
        key: "storage.disk_full",
        code: "storage.disk_full",
        params: {},
        severity: "error",
        since: t3.toISOString(),
        screen: "box-status",
      },
    ]);
  });
});

describe("backupAlertSource beside a copy held for a restore's first start", () => {
  it("raises no backup.stream_stopped for the hold", async () => {
    const held = () => ({
      state: "off" as const,
      reason: "first_start_pending",
      stateSince: "2026-09-15T11:20:00.000Z",
    });
    const alerts = await src(
      { configured: true, destinations: [] },
      { failed: new Map() },
      held,
    ).read(ctx);
    expect(alerts).toEqual([]);
  });
});

describe("backupAlertSource", () => {
  it("raises backup.disabled when not configured", async () => {
    const alerts = await src({ configured: false }, { failed: new Map() }).read(ctx);
    expect(alerts.map((a) => a.code)).toEqual(["backup.disabled"]);
    expect(alerts[0].severity).toBe("warning");
    expect(alerts[0].screen).toBe("backup");
  });

  it("raises archive_settings_unusable in place of backup.disabled when the stored settings could not be used", async () => {
    const unusable: BackupStatus = {
      configured: false,
      loadErrorCode: "credentials.decrypt_failed",
    };
    expect(await src(unusable, { failed: new Map() }).read(ctx)).toEqual([
      {
        key: "backup.archive_settings_unusable",
        code: "backup.archive_settings_unusable",
        params: {},
        severity: "error",
        since: null,
        screen: "backup",
      },
    ]);
    const current = () => stream({ lagMs: 0 });
    expect(
      (await src(unusable, { failed: new Map() }, current).read(ctx)).map((a) => a.code),
    ).toEqual(["backup.archive_settings_unusable"]);
  });

  it("raises destination_overdue for a stale destination, with the last good backup as since", async () => {
    const status: BackupStatus = {
      configured: true,
      destinations: [
        {
          id: "local",
          lastBackupAt: "2026-09-10T00:00:00Z",
          lastBackupStartedAt: "2026-09-10T00:00:00Z",
          ageSeconds: 999999,
          stale: true,
          readErrorCode: null,
        },
      ],
    };
    const alerts = await src(status, { failed: new Map() }).read(ctx);
    const overdue = alerts.find((a) => a.code === "backup.destination_overdue");
    expect(overdue).toMatchObject({
      key: "backup.destination_overdue:local",
      severity: "error",
      since: "2026-09-10T00:00:00Z",
      screen: "backup",
      params: { destination: "local" },
    });
  });

  it("raises destination_overdue and destination_failed for a destination whose status read failed", async () => {
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    recordBackupOutcome(outcomes, "bucket", false, "2026-09-15T11:59:00Z");
    const status: BackupStatus = {
      configured: true,
      destinations: [
        {
          id: "bucket",
          lastBackupAt: null,
          lastBackupStartedAt: null,
          ageSeconds: null,
          stale: true,
          readErrorCode: "backup.destination_timed_out",
        },
        {
          id: "local",
          lastBackupAt: NOW.toISOString(),
          lastBackupStartedAt: NOW.toISOString(),
          ageSeconds: 5,
          stale: false,
          readErrorCode: null,
        },
      ],
    };
    const alerts = await src(status, outcomes).read(ctx);
    expect(alerts.map((a) => [a.key, a.since])).toEqual([
      ["backup.destination_overdue:bucket", null],
      ["backup.destination_failed:bucket", "2026-09-15T11:59:00Z"],
    ]);
    expect(alerts[0]!.params).toEqual({ destination: "bucket", unchecked: true });
  });

  describe("says why a destination is reported", () => {
    const place = (facts: Partial<DestinationStatus>): BackupStatus => ({
      configured: true,
      destinations: [
        {
          id: "cloud",
          lastBackupAt: null,
          lastBackupStartedAt: null,
          ageSeconds: null,
          stale: true,
          readErrorCode: null,
          ...facts,
        },
      ],
    });
    const alertFor = async (facts: Partial<DestinationStatus>) => {
      const alerts = await src(place(facts), { failed: new Map() }).read(ctx);
      expect(alerts).toHaveLength(1);
      const { key, code, params, severity, screen } = alerts[0]!;
      expect([key, code]).toEqual([
        "backup.destination_overdue:cloud",
        "backup.destination_overdue",
      ]);
      return { params, severity, screen };
    };

    it("says a place could not be checked, not that it is overdue", async () => {
      expect(await alertFor({ readErrorCode: "cloud.unavailable" })).toEqual({
        params: { destination: "cloud", unchecked: true },
        severity: "error",
        screen: "backup",
      });
    });

    it("raises nothing while the first backup is running or not yet due, and an error after that", async () => {
      const waiting = place({ awaitingFirst: true });
      expect(await src(waiting, { failed: new Map() }).read(ctx)).toEqual([]);
      const params = { destination: "cloud", noneYet: true };
      expect(await alertFor({})).toEqual({ params, severity: "error", screen: "backup" });
    });

    it("raises only destination_failed when a first backup failed and the next is not yet due", async () => {
      const outcomes: BackupOutcomeHolder = { failed: new Map() };
      recordBackupOutcome(outcomes, "cloud", false, "2026-09-15T11:59:00Z");
      expect(await src(place({ awaitingFirst: true }), outcomes).read(ctx)).toEqual([
        {
          key: "backup.destination_failed:cloud",
          code: "backup.destination_failed",
          params: { destination: "cloud" },
          severity: "warning",
          since: "2026-09-15T11:59:00Z",
          screen: "backup",
        },
      ]);
    });

    it("in safe mode only warns about backups outside Cloud", async () => {
      const source = backupAlertSource({
        safeMode: true,
        listStatus: async () => ({
          configured: true,
          destinations: [
            unreadDestination("cloud", "cloud.unavailable"),
            unreadDestination("local", null),
          ],
        }),
        outcomes: { failed: new Map([["cloud", { at: NOW.toISOString() }]]) },
        now: () => NOW,
        readStream: () => stream({ lagMs: 16 * 60_000 }),
      });
      expect((await source.read(ctx)).map((a) => a.key)).toEqual([
        "backup.stream_behind",
        "backup.destination_overdue:local",
      ]);
    });

    it("reports the ended connection once and keeps unrelated storage alerts", async () => {
      const ended = place({ readErrorCode: "backup.cloud_disconnected" });
      const paused = stream({ state: "paused", reason: "side_file_limit", lagMs: 16 * 60_000 });
      const codes = async (view: HostStreamView) =>
        (await src(ended, { failed: new Map() }, () => view).read(ctx)).map((a) => a.code);
      paused.bucketProblem = { reason: "access_denied", since: paused.stateSince };
      expect(await codes({ ...paused, toCloud: true })).toEqual(["backup.destination_overdue"]);
      expect(
        await codes({ ...stream({ state: "off", reason: "supervisor_failed" }), toCloud: true }),
      ).toEqual(["backup.destination_overdue"]);
      expect(await codes(paused)).toEqual([
        "backup.stream_behind",
        "backup.stream_paused",
        "backup.stream_bucket_unusable",
        "backup.destination_overdue",
      ]);
    });

    it("sends a disconnected Cloud to Cloud services, and to Backups when the restaurant went live elsewhere", async () => {
      const ended = {
        readErrorCode: "backup.cloud_disconnected",
        lastBackupAt: "2026-09-10T00:00:00Z",
      };
      const params = { destination: "cloud", cloudEnded: true };
      expect(await alertFor(ended)).toEqual({ params, severity: "error", screen: "cloud" });
      expect(await alertFor({ ...ended, cloudElsewhere: true })).toEqual({
        params,
        severity: "error",
        screen: "backup",
      });
      for (const elsewhere of [{}, { cloudElsewhere: true }] as const) {
        const [alert] = await src(place({ ...ended, ...elsewhere }), { failed: new Map() }).read(
          ctx,
        );
        expect(alert!.since).toBeNull();
      }
    });
  });

  it("raises nothing for a fresh, non-failed destination", async () => {
    const status: BackupStatus = {
      configured: true,
      destinations: [
        {
          id: "local",
          lastBackupAt: NOW.toISOString(),
          lastBackupStartedAt: NOW.toISOString(),
          ageSeconds: 5,
          stale: false,
          readErrorCode: null,
        },
      ],
    };
    expect(await src(status, { failed: new Map() }).read(ctx)).toEqual([]);
  });

  it("raises destination_failed from the outcome holder, cleared by a success", async () => {
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    recordBackupOutcome(outcomes, "local", false, "2026-09-15T11:59:00Z");
    const status: BackupStatus = {
      configured: true,
      destinations: [
        {
          id: "local",
          lastBackupAt: NOW.toISOString(),
          lastBackupStartedAt: NOW.toISOString(),
          ageSeconds: 5,
          stale: false,
          readErrorCode: null,
        },
      ],
    };
    let alerts = await src(status, outcomes).read(ctx);
    expect(alerts).toMatchObject([
      {
        code: "backup.destination_failed",
        severity: "warning",
        since: "2026-09-15T11:59:00Z",
        params: { destination: "local" },
      },
    ]);
    recordBackupOutcome(outcomes, "local", true, NOW.toISOString());
    alerts = await src(status, outcomes).read(ctx);
    expect(alerts).toEqual([]);
  });
});

describe("backupAlertSource and a run that stopped before any destination", () => {
  const configured: BackupStatus = {
    configured: true,
    destinations: [
      {
        id: "local",
        lastBackupAt: NOW.toISOString(),
        lastBackupStartedAt: NOW.toISOString(),
        ageSeconds: 5,
        stale: false,
        readErrorCode: null,
      },
    ],
  };
  const stopped = (): BackupOutcomeHolder => ({
    failed: new Map(),
    runStopped: {
      code: "backup.staging_space_low",
      at: "2026-09-15T11:58:00Z",
      since: "2026-09-15T11:58:00Z",
      sizes: { neededBytes: 6_300_000_000, availableBytes: 1_900_000_000 },
    },
  });

  it("raises backup.run_stopped naming the code the run stopped on", async () => {
    expect(await src(configured, stopped()).read(ctx)).toEqual([
      {
        key: "backup.run_stopped",
        code: "backup.run_stopped",
        params: {
          errorCode: "backup.staging_space_low",
          spaceLow: true,
          neededBytes: 6_300_000_000,
          availableBytes: 1_900_000_000,
        },
        severity: "error",
        since: "2026-09-15T11:58:00Z",
        screen: "backup",
      },
    ]);
  });

  it("marks a space refusal that carries no sizes as a space refusal still", async () => {
    const outcomes: BackupOutcomeHolder = {
      failed: new Map(),
      runStopped: {
        code: "backup.staging_space_low",
        at: "2026-09-15T11:58:00Z",
        since: "2026-09-15T11:58:00Z",
      },
    };
    const [alert] = await src(configured, outcomes).read(ctx);
    expect(alert!.params).toEqual({ errorCode: "backup.staging_space_low", spaceLow: true });
  });

  it("names only the code for a run that stopped on anything else", async () => {
    const outcomes: BackupOutcomeHolder = {
      failed: new Map(),
      runStopped: {
        code: "recovery.state_incomplete",
        at: "2026-09-15T11:58:00Z",
        since: "2026-09-15T11:58:00Z",
      },
    };
    const [alert] = await src(configured, outcomes).read(ctx);
    expect(alert!.params).toEqual({ errorCode: "recovery.state_incomplete" });
  });

  it("raises no backup.run_stopped while backups are not configured", async () => {
    const alerts = await src({ configured: false }, stopped()).read(ctx);
    expect(alerts.map((a) => a.code)).not.toContain("backup.run_stopped");
  });

  it("raises no backup.run_stopped when the last run did not stop early", async () => {
    const alerts = await src(configured, { failed: new Map() }).read(ctx);
    expect(alerts.map((a) => a.code)).not.toContain("backup.run_stopped");
  });
});

describe("backupAlertSource and the bucket copy", () => {
  const none = { failed: new Map() };
  const configured: BackupStatus = { configured: true, destinations: [] };
  const codesAndSince = async (view: StreamView, status: BackupStatus = configured) =>
    (await src(status, none, () => view).read(ctx)).map((a) => [a.code, a.since]);

  it("does not raise backup.disabled while the bucket copy is on and current", async () => {
    const alerts = await src({ configured: false }, none, () => stream({})).read(ctx);
    expect(alerts).toEqual([]);
  });

  it("raises a retention warning beside lag, clears it, and suppresses it outside an active copy", async () => {
    const since = "2026-09-15T10:00:00.000Z";
    let view: HostStreamView = stream({ pruneBlockedSince: since, lagMs: 20 * 60_000 });
    const source = src(configured, none, () => view);
    const alerts = await source.read(ctx);
    expect(alerts.map((a) => a.code)).toEqual([
      "backup.stream_behind",
      "backup.stream_retention_blocked",
    ]);
    expect(alerts[1]).toEqual({
      key: "backup.stream_retention_blocked",
      code: "backup.stream_retention_blocked",
      params: {},
      severity: "warning",
      since,
      screen: "backup",
    });
    for (const state of ["streaming", "paused"] as const) {
      view = { ...stream({ state, pruneBlockedSince: since }), toSpare: true };
      expect(
        (await source.read(ctx)).find((a) => a.code === "backup.stream_retention_blocked"),
      ).toMatchObject({ params: { toSpare: true }, severity: "warning", since });
    }
    for (const state of ["off", "opening", "refused"] as const) {
      view = stream({ state, pruneBlockedSince: since });
      expect((await source.read(ctx)).map((a) => a.code)).not.toContain(
        "backup.stream_retention_blocked",
      );
    }
    view = stream({});
    expect(await source.read(ctx)).toEqual([]);
  });

  it("raises backup.stream_behind at fifteen minutes, and backup.disabled with it", async () => {
    const lagMs = 20 * 60_000 + 59_999;
    const alerts = await src({ configured: false }, none, () => stream({ lagMs })).read(ctx);
    expect(alerts.map((a) => a.code)).toEqual(["backup.stream_behind", "backup.disabled"]);
    expect(alerts[0]).toEqual({
      key: "backup.stream_behind",
      code: "backup.stream_behind",
      params: { minutes: 20 },
      severity: "error",
      since: new Date(NOW.getTime() - lagMs).toISOString(),
      screen: "backup",
    });
  });

  it("identifies Cloud on concurrent delay, pause and access alerts", async () => {
    const alerts = await src(configured, none, () => ({
      ...stream({
        state: "paused",
        reason: "side_file_limit",
        lagMs: 16 * 60_000,
        bucketProblem: { reason: "access_denied", since: "2026-09-15T11:50:00.000Z" },
      }),
      toCloud: true,
    })).read(ctx);
    expect(alerts.map((a) => [a.code, a.params])).toEqual([
      ["backup.stream_behind", { minutes: 16, toCloud: true }],
      ["backup.stream_paused", { toCloud: true }],
      ["backup.stream_bucket_unusable", { toCloud: true }],
    ]);
  });

  it("raises backup.stream_behind at exactly fifteen minutes", async () => {
    const alerts = await src(configured, none, () =>
      stream({ lagMs: STREAM_BEHIND_AFTER_MS }),
    ).read(ctx);
    expect(alerts.map((a) => [a.code, a.params])).toEqual([
      ["backup.stream_behind", { minutes: 15 }],
    ]);
  });

  it("raises backup.stream_behind for a copy that is still starting after fifteen minutes", async () => {
    const opening = stream({ state: "opening", generation: null, lagMs: STREAM_BEHIND_AFTER_MS });
    const alerts = await src(configured, none, () => opening).read(ctx);
    expect(alerts.map((a) => a.code)).toEqual(["backup.stream_behind"]);
  });

  it("does not raise backup.stream_behind just under fifteen minutes", async () => {
    const alerts = await src(configured, none, () => stream({ lagMs: 15 * 60_000 - 1 })).read(ctx);
    expect(alerts).toEqual([]);
  });

  it("raises paused, refused and bucket-unusable from the copy's state, since when each began", async () => {
    expect(
      await codesAndSince(
        stream({
          state: "paused",
          reason: "side_file_limit",
          stateSince: "2026-09-15T11:30:00.000Z",
        }),
      ),
    ).toEqual([["backup.stream_paused", "2026-09-15T11:30:00.000Z"]]);
    expect(
      await codesAndSince(
        stream({
          state: "refused",
          reason: "pointer_changed",
          stateSince: "2026-09-15T11:40:00.000Z",
        }),
      ),
    ).toEqual([["backup.stream_refused", "2026-09-15T11:40:00.000Z"]]);
    expect(
      await codesAndSince(
        stream({
          bucketProblem: { reason: "create_only_ignored", since: "2026-09-15T11:50:00.000Z" },
        }),
      ),
    ).toEqual([["backup.stream_bucket_unusable", "2026-09-15T11:50:00.000Z"]]);
  });

  it.each([
    ["pointer_changed", "backup.stream_refused"],
    ["pointer_newer_term", "backup.stream_refused"],
    ["config_unsafe", "backup.stream_settings_unusable"],
    ["folder_in_use", "backup.stream_settings_unusable"],
  ])("carries %s on %s so the dashboard can explain the refusal", async (reason, code) => {
    const since = "2026-09-15T11:40:00.000Z";
    const alerts = await src(configured, none, () =>
      stream({ state: "refused", reason, stateSince: since }),
    ).read(ctx);
    expect(alerts.map((a) => [a.code, a.params, a.since])).toEqual([[code, { reason }, since]]);
  });

  it.each(["something_new", "pointer_missing"])(
    "raises backup.stream_stopped for %s",
    async (reason) => {
      const alerts = await src(configured, none, () =>
        stream({ state: "refused", reason, stateSince: "2026-09-15T11:40:00.000Z" }),
      ).read(ctx);
      expect(alerts).toEqual([
        {
          key: "backup.stream_stopped",
          code: "backup.stream_stopped",
          params: { reason },
          severity: "error",
          since: "2026-09-15T11:40:00.000Z",
          screen: "backup",
        },
      ]);
    },
  );

  for (const reason of ["supervisor_failed", "litestream_unavailable"]) {
    it(`raises backup.stream_stopped for a copy that stopped itself (${reason}), which is not current`, async () => {
      const failed = stream({ state: "off", reason, stateSince: "2026-09-15T11:45:00.000Z" });
      const alerts = await src({ configured: false }, none, () => failed).read(ctx);
      expect(alerts).toEqual([
        {
          key: "backup.stream_stopped",
          code: "backup.stream_stopped",
          params: { reason },
          severity: "error",
          since: "2026-09-15T11:45:00.000Z",
          screen: "backup",
        },
        expect.objectContaining({ code: "backup.disabled" }),
      ]);
    });
  }

  // Its own alert already says why nothing reaches the bucket; "behind" would point the owner at
  // the internet connection instead.
  const explained: [string, Partial<StreamStatus>, string][] = [
    ["stopped itself", { state: "off", reason: "supervisor_failed" }, "backup.stream_stopped"],
    [
      "refused for another box",
      { state: "refused", reason: "pointer_changed" },
      "backup.stream_refused",
    ],
    [
      "refused its settings",
      { state: "refused", reason: "config_unsafe" },
      "backup.stream_settings_unusable",
    ],
    [
      "refused for no named reason",
      { state: "refused", reason: "something_new" },
      "backup.stream_stopped",
    ],
  ];
  for (const [name, overrides, code] of explained) {
    it(`raises only its own alert, not backup.stream_behind, for a copy that ${name}`, async () => {
      const view = stream({ ...overrides, lagMs: 16 * 60_000 });
      expect((await src(configured, none, () => view).read(ctx)).map((a) => a.code)).toEqual([
        code,
      ]);
    });
  }

  it("raises backup.stream_behind beside a pause or a refusing bucket, which do not say it", async () => {
    const lagMs = 16 * 60_000;
    const paused = stream({ state: "paused", reason: "side_file_limit", lagMs });
    expect((await src(configured, none, () => paused).read(ctx)).map((a) => a.code)).toEqual([
      "backup.stream_behind",
      "backup.stream_paused",
    ]);
    const refusing = stream({
      lagMs,
      bucketProblem: { reason: "access_denied", since: "2026-09-15T11:50:00.000Z" },
    });
    expect((await src(configured, none, () => refusing).read(ctx)).map((a) => a.code)).toEqual([
      "backup.stream_behind",
      "backup.stream_bucket_unusable",
    ]);
  });

  it("raises backup.stream_stopped for a copy set up here that could not start", async () => {
    const notStarted: StreamView = {
      state: "off",
      reason: "no_membership",
      stateSince: "2026-09-15T11:20:00.000Z",
    };
    const alerts = await src({ configured: false }, none, () => notStarted).read(ctx);
    expect(alerts.map((a) => [a.code, a.params, a.since])).toEqual([
      ["backup.stream_stopped", { reason: "no_membership" }, "2026-09-15T11:20:00.000Z"],
      ["backup.disabled", {}, null],
    ]);
  });

  it("tells the dashboard when a bucket copy needs a numbered backup key", async () => {
    const notStarted: StreamView = {
      state: "off",
      reason: "numbered_key_required",
      stateSince: "2026-09-15T11:20:00.000Z",
    };
    const alerts = await src(configured, none, () => notStarted).read(ctx);
    expect(alerts).toMatchObject([
      {
        code: "backup.stream_stopped",
        params: { reason: "numbered_key_required", numberedKeyRequired: true },
      },
    ]);
  });

  it("raises nothing for a copy that was stopped on purpose, and backup.disabled with no archive", async () => {
    for (const reason of ["stopped", null]) {
      const off = stream({ state: "off", reason });
      expect(await codesAndSince(off)).toEqual([]);
      expect(await codesAndSince(off, { configured: false })).toEqual([["backup.disabled", null]]);
    }
  });

  it("raises nothing for a copy that is not set up, and backup.disabled with no archive", async () => {
    const alerts = await src({ configured: false }, none, OFF).read(ctx);
    expect(alerts.map((a) => a.code)).toEqual(["backup.disabled"]);
  });

  it("keeps the archive's alerts beside the copy's", async () => {
    const status: BackupStatus = {
      configured: true,
      destinations: [
        {
          id: "local",
          lastBackupAt: "2026-09-10T00:00:00Z",
          lastBackupStartedAt: "2026-09-10T00:00:00Z",
          ageSeconds: 999999,
          stale: true,
          readErrorCode: null,
        },
      ],
    };
    const alerts = await src(status, none, () =>
      stream({ state: "paused", reason: "side_file_limit" }),
    ).read(ctx);
    expect(alerts.map((a) => a.code)).toEqual([
      "backup.stream_paused",
      "backup.destination_overdue",
    ]);
  });
});

// A box paired with a standby streams to the standby's store over the venue's network; there is
// no bucket, so the wording must not send the owner to one.
describe("backupAlertSource and the copy to the spare box", () => {
  const none = { failed: new Map() };
  const configured: BackupStatus = { configured: true, destinations: [] };
  const toSpare = (overrides: Partial<StreamStatus>) => ({
    ...stream(overrides),
    toSpare: true as const,
  });
  const codesAndParams = async (
    view: ReturnType<typeof toSpare>,
    status: BackupStatus = configured,
  ) => (await src(status, none, () => view).read(ctx)).map((a) => [a.code, a.params]);

  it("warns only above sixty seconds of the worse upload/apply delay and recovers", async () => {
    let upload = 60_000,
      apply = 59_000;
    const source = backupAlertSource({
      listStatus: async () => configured,
      outcomes: none,
      now: () => NOW,
      readStream: () => toSpare({ lagMs: upload }),
      readSpare: async () => ({ lagMs: apply, phase: "apply" as const }),
    });
    expect(await source.read(ctx)).toEqual([]);
    apply = 60_001;
    expect((await source.read(ctx)).map((a) => [a.code, a.params])).toEqual([
      ["backup.stream_behind", { seconds: 61, phase: "apply", toSpare: true }],
    ]);
    upload = 90_000;
    expect((await source.read(ctx))[0]!.params).toEqual({
      seconds: 90,
      phase: "upload",
      toSpare: true,
    });
    const withoutArchive = backupAlertSource({
      listStatus: async () => ({ configured: false }),
      outcomes: none,
      now: () => NOW,
      readStream: () => toSpare({ lagMs: 0 }),
      readSpare: async () => ({ lagMs: 70000, phase: "apply" as const }),
    });
    expect((await withoutArchive.read(ctx)).map((a) => a.code)).toEqual([
      "backup.stream_behind",
      "backup.disabled",
    ]);
    upload = apply = 0;
    expect(await source.read(ctx)).toEqual([]);
  });

  it("waits two continuous minutes through reason changes, then recovers", async () => {
    let at = NOW,
      problem: StreamStatus["bucketProblem"] = { reason: "ECONNREFUSED", since: NOW.toISOString() };
    const source = backupAlertSource({
      listStatus: async () => configured,
      outcomes: none,
      now: () => at,
      readStream: () => toSpare({ bucketProblem: problem }),
    });
    {
      expect(await source.read(ctx)).toEqual([]);
      at = new Date(NOW.getTime() + 119999);
      problem = { reason: "CERT_SIGNATURE_FAILURE", since: NOW.toISOString() };
      expect(await source.read(ctx)).toEqual([]);
      at = new Date(NOW.getTime() + 120000);
      expect((await source.read(ctx)).map((a) => [a.code, a.since])).toEqual([
        ["backup.stream_bucket_unusable", NOW.toISOString()],
      ]);
      problem = null;
      expect(await source.read(ctx)).toEqual([]);
      problem = { reason: "ECONNREFUSED", since: at.toISOString() };
      expect(await source.read(ctx)).toEqual([]);
    }
  });

  it("marks behind, paused and an unreachable standby as the standby's", async () => {
    const lagMs = 16 * 60_000;
    expect(
      await codesAndParams(toSpare({ state: "paused", reason: "side_file_limit", lagMs })),
    ).toEqual([
      ["backup.stream_behind", { seconds: 960, phase: "upload", toSpare: true }],
      ["backup.stream_paused", { toSpare: true }],
    ]);
    expect(
      await codesAndParams(
        toSpare({ bucketProblem: { reason: "ECONNREFUSED", since: "2026-09-15T11:50:00.000Z" } }),
      ),
    ).toEqual([["backup.stream_bucket_unusable", { toSpare: true }]]);
  });

  it("marks backup.disabled as the standby's when there is no archive and the standby is behind", async () => {
    expect(
      await codesAndParams(toSpare({ lagMs: STREAM_BEHIND_AFTER_MS }), { configured: false }),
    ).toEqual([
      ["backup.stream_behind", { seconds: 900, phase: "upload", toSpare: true }],
      ["backup.disabled", { toSpare: true }],
    ]);
  });

  it("marks a stopped copy, another box's copy and unusable settings as the standby's, not backup.stream_behind", async () => {
    const lagMs = 2 * 60_000;
    expect(
      await codesAndParams(toSpare({ state: "off", reason: "supervisor_failed", lagMs })),
    ).toEqual([["backup.stream_stopped", { reason: "supervisor_failed", toSpare: true }]]);
    expect(
      await codesAndParams(toSpare({ state: "refused", reason: "pointer_changed", lagMs })),
    ).toEqual([["backup.stream_refused", { reason: "pointer_changed", toSpare: true }]]);
    expect(
      await codesAndParams(toSpare({ state: "refused", reason: "config_unsafe", lagMs })),
    ).toEqual([["backup.stream_settings_unusable", { reason: "config_unsafe", toSpare: true }]]);
  });

  it("marks a copy to the standby that could not start as the standby's", async () => {
    const notStarted = {
      state: "off" as const,
      reason: "start_failed",
      stateSince: "2026-09-15T11:00:00.000Z",
      toSpare: true as const,
    };
    expect(
      (await src(configured, none, () => notStarted).read(ctx)).map((a) => [a.code, a.params]),
    ).toEqual([["backup.stream_stopped", { reason: "start_failed", toSpare: true }]]);
  });

  it("raises nothing while the standby's copy is current", async () => {
    expect(await codesAndParams(toSpare({}), { configured: false })).toEqual([]);
  });
});

describe("sealedStateAlertSource", () => {
  it("raises backup.sealed_state_failed while the last refresh failed, and clears after", async () => {
    const holder: SealedStateStatus = { failedSince: null, errorCode: null };
    const source = sealedStateAlertSource(holder);
    expect(source).toMatchObject({ area: "backup", permission: "system.manage" });
    expect(await source.read(ctx)).toEqual([]);
    holder.failedSince = "2026-09-15T11:00:00.000Z";
    holder.errorCode = "storage.disk_full";
    expect(await source.read(ctx)).toEqual([
      {
        key: "backup.sealed_state_failed",
        code: "backup.sealed_state_failed",
        params: { errorCode: "storage.disk_full" },
        severity: "error",
        since: "2026-09-15T11:00:00.000Z",
        screen: "backup",
      },
    ]);
    holder.failedSince = null;
    expect(await source.read(ctx)).toEqual([]);
  });

  it("names the cause unknown when the refresher recorded none", async () => {
    const source = sealedStateAlertSource({
      failedSince: "2026-09-15T11:00:00.000Z",
      errorCode: null,
    });
    expect(await source.read(ctx)).toMatchObject([{ params: { errorCode: "unknown" } }]);
  });
});

describe("awaitingCertAlertSource", () => {
  it("is silent while the certificate is present", async () => {
    expect(await awaitingCertAlertSource({ current: false }).read(ctx)).toEqual([]);
  });

  it("raises fiscal.awaiting_certificate while waiting", async () => {
    const [a] = await awaitingCertAlertSource({ current: true }).read(ctx);
    expect(a).toMatchObject({
      key: "fiscal.awaiting_certificate",
      code: "fiscal.awaiting_certificate",
      severity: "error",
    });
  });

  it("fiscal.awaiting_certificate links to Venue settings", async () => {
    const [a] = await awaitingCertAlertSource({ current: true }).read(ctx);
    expect(a).toMatchObject({ screen: "venue-settings" });
  });
});

describe("certificateAlertSource", () => {
  it("asks the seat for this node, at the read's time, in the read's transaction", async () => {
    const tx = {} as never;
    const raised = {
      key: "fiscal.certificate_expired",
      code: "fiscal.certificate_expired",
      params: { date: "2026-10-25" },
      severity: "error" as const,
      since: "2026-10-24T22:59:00.000Z",
      screen: "venue-settings",
    };
    const alerts = vi.fn(async () => [raised]);
    const source = certificateAlertSource({ alerts }, { nodeId: "node-a" });
    expect(await source.read({ tx, now: NOW })).toEqual([raised]);
    expect(alerts).toHaveBeenCalledWith(tx, { nodeId: "node-a" }, NOW);
  });

  it("belongs to the fiscal area and needs fiscal.view", () => {
    const source = certificateAlertSource({ alerts: async () => [] }, { nodeId: "node-a" });
    expect(source).toMatchObject({ area: "fiscal", permission: "fiscal.view" });
  });
});

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});

function minsAgo(mins: number): string {
  return new Date(NOW.getTime() - mins * 60_000).toISOString();
}

async function seedFixtureVenue(): Promise<void> {
  await seedVenue(suite.db, {
    name: "Counter",
    invoiceLocales: ["es-ES"],
  });
}

async function seedPrinter(t: { name: string; active?: boolean }): Promise<string> {
  const [row] = await suite.db
    .insert(printers)
    .values({
      name: t.name,
      transport: "network_tcp",
      host: "10.0.0.1",
      active: t.active ?? true,
    })
    .returning({ id: printers.id });
  return row!.id;
}

async function seedAgent(t: {
  name: string;
  lastSeenAt: string | null;
  active?: boolean;
  nodeId?: string;
}): Promise<string> {
  const [row] = await suite.db
    .insert(printAgents)
    .values({
      name: t.name,
      tokenHash: "hash",
      active: t.active ?? true,
      lastSeenAt: t.lastSeenAt,
      nodeId: t.nodeId,
    })
    .returning({ id: printAgents.id });
  return row!.id;
}

async function seedJob(t: {
  printerId: string;
  createdAt: string;
  kind?: "document" | "drawer";
  status?: "queued" | "printing" | "done" | "failed";
  attempts?: number;
  lastError?: string;
}): Promise<string> {
  const [row] = await suite.db
    .insert(printJobs)
    .values({
      printerId: t.printerId,
      payload: Uint8Array.from([0x01]),
      kind: t.kind ?? "document",
      status: t.status ?? "queued",
      attempts: t.attempts ?? 0,
      lastError: t.lastError ?? null,
      createdAt: t.createdAt,
    })
    .returning({ id: printJobs.id });
  return row!.id;
}

const resend = (jobId: string) =>
  withTransaction(suite.db, async (tx) => (await resendPrintJob(tx, jobId)).jobId);

async function setStatus(
  jobId: string,
  values: { status: "done" | "failed"; attempts?: number },
): Promise<void> {
  await suite.db.update(printJobs).set(values).where(eq(printJobs.id, jobId));
}

const exhausted = { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS } as const;

const SERVING_NODE = randomUUID();

async function readAlerts(now = NOW) {
  return withTransaction(suite.db, async (tx) => {
    return printingAlertSource(SERVING_NODE).read({ tx, now });
  });
}

describe("printingAlertSource — agent.silent", () => {
  it("drops a former primary warning after reassignment and keeps the serving spare warning", async () => {
    await seedFixtureVenue();
    const formerNode = randomUUID();
    const former = await seedAgent({
      name: "Former primary",
      lastSeenAt: minsAgo(30),
      nodeId: formerNode,
    });
    const current = await seedAgent({
      name: "Serving box",
      lastSeenAt: minsAgo(6),
      nodeId: SERVING_NODE,
    });
    const spare = randomUUID();
    await writeNodeMembership(
      suite.db,
      signedMembershipDoc(2, {
        signerNodeId: SERVING_NODE,
        nodes: [
          { nodeId: SERVING_NODE, contactUrl: "https://main.example", standing: "serving-primary" },
          { nodeId: formerNode, contactUrl: "https://former.example", standing: "sell-only" },
          { nodeId: spare, contactUrl: "", standing: "serving-secondary" },
        ],
      }),
    );
    const standby = await seedAgent({
      name: "Serving spare",
      nodeId: spare,
      lastSeenAt: minsAgo(6),
    });
    const office = await withTransaction(suite.db, (tx) =>
      insertA4Printer(tx, { agentId: former }),
    );
    const silent = async () => (await readAlerts()).map((alert) => alert.key).sort();
    const warnings = (...ids: string[]) => ids.map((id) => `agent.silent:${id}`).sort();
    expect(await silent()).toEqual(warnings(former, current, standby));

    await suite.db.update(printers).set({ agentId: current }).where(eq(printers.id, office));
    expect(await silent()).toEqual(warnings(current, standby));
  });

  it("stays quiet for an agent seen 4 minutes ago", async () => {
    await seedFixtureVenue();
    await seedAgent({ name: "Kitchen agent", lastSeenAt: minsAgo(4) });
    expect(await readAlerts()).toEqual([]);
  });

  it("raises agent.silent for an agent seen 6 minutes ago, then clears on a fresh pull", async () => {
    await seedFixtureVenue();
    const agentId = await seedAgent({
      name: "Kitchen agent",
      lastSeenAt: minsAgo(6),
    });

    expect(await readAlerts()).toMatchObject([
      {
        key: `agent.silent:${agentId}`,
        code: "agent.silent",
        params: { agent: "Kitchen agent" },
        severity: "warning",
        since: minsAgo(6),
        screen: "printers",
      },
    ]);

    await suite.db.execute(sql`update print_agents set last_seen_at = ${NOW.toISOString()} `);
    expect(await readAlerts()).toEqual([]);
  });

  it("gives two silent agents that share a name two distinct alerts", async () => {
    await seedFixtureVenue();
    const first = await seedAgent({ name: "Kitchen agent", lastSeenAt: minsAgo(6) });
    const second = await seedAgent({
      name: "Kitchen agent",
      lastSeenAt: minsAgo(7),
    });

    const alerts = await readAlerts();
    expect(alerts.every((a) => a.code === "agent.silent")).toBe(true);
    expect(new Set(alerts.map((a) => a.key))).toEqual(
      new Set([`agent.silent:${first}`, `agent.silent:${second}`]),
    );
  });

  it("ignores a deactivated silent agent and a never-seen agent", async () => {
    await seedFixtureVenue();
    await seedAgent({
      name: "Retired",
      lastSeenAt: minsAgo(30),
      active: false,
    });
    await seedAgent({ name: "Never", lastSeenAt: null });
    expect(await readAlerts()).toEqual([]);
  });
});

describe("stationOutputAlertSource", () => {
  it("alerts an open default station's stopped printer and stays quiet while it is closed without waiting dishes", async () => {
    await seedFixtureVenue();
    const [station] = await suite.db
      .insert(kitchenStations)
      .values({
        name: "Kitchen",
        isDefault: true,
      })
      .returning({ id: kitchenStations.id });
    const printerId = await seedPrinter({ name: "Epson" });
    await attachStationPrinterForTest(suite.db, station!.id, printerId);
    await seedJob({ printerId, createdAt: minsAgo(3), status: "failed", attempts: 5 });
    let open = true;
    const source = stationOutputAlertSource({
      stationStates: async () =>
        new Map([[station!.id, { open, isDefault: true, active: true, name: "Kitchen" }]]),
    });
    expect(source.area).toBe("kitchen");
    expect(source.permission).toBe("venue.configure");
    expect(await withTransaction(suite.db, (tx) => source.read({ tx, now: NOW }))).toEqual([
      {
        key: `station.printer_down:${station!.id}:${printerId}`,
        code: "station.default_printer_down",
        params: { station: "Kitchen", printer: "Epson" },
        severity: "error",
        since: minsAgo(3),
        screen: "prep-stations",
      },
    ]);
    open = false;
    expect(await withTransaction(suite.db, (tx) => source.read({ tx, now: NOW }))).toEqual([]);
  });
});

describe("printingAlertSource — printer.jobs_waiting", () => {
  it("raises for a document job queued 3 minutes ago, with the printer name and count", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    await seedJob({ printerId, createdAt: minsAgo(3) });
    await seedJob({ printerId, createdAt: minsAgo(5) });

    expect(await readAlerts()).toMatchObject([
      {
        key: `printer.jobs_waiting:${printerId}`,
        code: "printer.jobs_waiting",
        params: { printer: "Bar printer", count: 2 },
        severity: "error",
        since: minsAgo(5), // the oldest waiting job
        screen: "printers",
      },
    ]);
  });

  it("stays quiet for a job only 1 minute old", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    await seedJob({ printerId, createdAt: minsAgo(1) });
    expect(await readAlerts()).toEqual([]);
  });

  it("never counts a drawer job, however old", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    await seedJob({ printerId, createdAt: minsAgo(30), kind: "drawer" });
    expect(await readAlerts()).toEqual([]);
  });

  it("raises for a fresh failed job that has hit the delivery-attempt ceiling", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    // 1 minute old — below the stuck-time threshold — but exhausted, so it will never print again.
    await seedJob({
      printerId,
      createdAt: minsAgo(1),
      status: "failed",
      attempts: 5,
    });
    expect(await readAlerts()).toMatchObject([
      { code: "printer.jobs_waiting", params: { printer: "Bar printer", count: 1 } },
    ]);
  });

  it("still counts a job whose Bluetooth transport exhausted its attempts", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    await seedJob({
      printerId,
      createdAt: minsAgo(1),
      status: "failed",
      attempts: MAX_DELIVERY_ATTEMPTS,
      lastError: "Bluetooth send failed",
    });
    expect(await readAlerts()).toMatchObject([
      { code: "printer.jobs_waiting", params: { printer: "Bar printer", count: 1 } },
    ]);
  });

  it("stops counting a job that ran out of attempts once a resend of it has printed, and not while the resend waits", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    const failed = await seedJob({ printerId, createdAt: minsAgo(10), ...exhausted });

    const copy = await resend(failed);
    expect(await readAlerts()).toMatchObject([
      { code: "printer.jobs_waiting", params: { printer: "Bar printer", count: 1 } },
    ]);

    await setStatus(copy, { status: "done" });
    expect(await readAlerts()).toEqual([]);
  });

  it("stops counting a job once a resend of it has printed on another printer", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    const otherId = await seedPrinter({ name: "Terrace printer" });
    const failed = await seedJob({ printerId, createdAt: minsAgo(10), ...exhausted });

    const moved = await withTransaction(
      suite.db,
      async (tx) =>
        (await resendPrintJob(tx, failed, { printerId: otherId, payload: Uint8Array.of(27, 64) }))
          .jobId,
    );
    await setStatus(moved, { status: "done" });
    expect(await readAlerts()).toEqual([]);
  });

  it("still counts a job whose resend also ran out of attempts, and the resend beside it", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    const failed = await seedJob({ printerId, createdAt: minsAgo(10), ...exhausted });
    await setStatus(await resend(failed), exhausted);

    expect(await readAlerts()).toMatchObject([
      {
        code: "printer.jobs_waiting",
        params: { printer: "Bar printer", count: 2 },
        since: minsAgo(10),
      },
    ]);
  });

  it("stops counting a job and its failed resend once a resend of that resend has printed", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    const failed = await seedJob({ printerId, createdAt: minsAgo(10), ...exhausted });
    const first = await resend(failed);
    await setStatus(first, exhausted);

    await setStatus(await resend(first), { status: "done" });
    expect(await readAlerts()).toEqual([]);
  });

  it("stops counting a failed resend once a later resend of the same job has printed", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    const failed = await seedJob({ printerId, createdAt: minsAgo(10), ...exhausted });
    await setStatus(await resend(failed), exhausted);

    await setStatus(await resend(failed), { status: "done" });
    expect(await readAlerts()).toEqual([]);
  });

  it("still counts a resend that ran out of attempts though the job it copies printed before it", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    const printed = await seedJob({
      printerId,
      createdAt: minsAgo(10),
      status: "done",
    });
    await setStatus(await resend(printed), exhausted);

    expect(await readAlerts()).toMatchObject([
      { code: "printer.jobs_waiting", params: { printer: "Bar printer", count: 1 } },
    ]);
  });

  it("still counts a resend that ran out of attempts though an earlier resend of the same job printed", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    const failed = await seedJob({ printerId, createdAt: minsAgo(10), ...exhausted });
    const printed = await resend(failed);
    await setStatus(printed, { status: "done" });

    await setStatus(await resend(printed), exhausted);
    expect(await readAlerts()).toMatchObject([
      { code: "printer.jobs_waiting", params: { printer: "Bar printer", count: 1 } },
    ]);
  });

  it("still counts a job that ran out of attempts beside a printed job with the same bytes that is not its resend", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Bar printer" });
    await seedJob({ printerId, createdAt: minsAgo(10), ...exhausted });
    await seedJob({ printerId, createdAt: minsAgo(5), status: "done" });

    expect(await readAlerts()).toMatchObject([
      { code: "printer.jobs_waiting", params: { printer: "Bar printer", count: 1 } },
    ]);
  });

  it("ignores jobs on a deactivated printer", async () => {
    await seedFixtureVenue();
    const printerId = await seedPrinter({ name: "Off", active: false });
    await seedJob({ printerId, createdAt: minsAgo(10) });
    expect(await readAlerts()).toEqual([]);
  });
});

const batterySuite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });

async function seedReader(t: {
  provider?: string;
  providerRef: string;
  name: string;
  active?: boolean;
}): Promise<string> {
  const [row] = await batterySuite.db
    .insert(cardReaders)
    .values({
      provider: t.provider ?? "stub",
      providerRef: t.providerRef,
      name: t.name,
      disabledAt: t.active === false ? "2026-11-01T00:00:00.000Z" : null,
    })
    .returning({ id: cardReaders.id });
  return row!.id;
}

/** A card-provider seat whose only live method is `readers.status`, which counts its calls. */
function stubProvider(opts: {
  id?: string;
  battery: (ref: string) => number | undefined;
  calls: { n: number };
}): CardProviderContribution {
  const unused = (): never => {
    throw new Error("stubProvider: this method is not used by the battery source");
  };
  return {
    providerId: opts.id ?? "stub",
    credentialPurpose: "payments.stripe",
    credentialFields: [],
    readerAdd: { kind: "reference", refLabelKey: "x" },
    connect: unused,
    build: unused,
    readers: {
      canUnpair: false,
      list: unused,
      add: unused,
      remove: unused,
      status: async (_deps: CardProviderRuntimeDeps, ref: string): Promise<ReaderStatus> => {
        opts.calls.n += 1;
        const percent = opts.battery(ref);
        return percent === undefined ? { online: true } : { online: true, batteryPercent: percent };
      },
    },
  };
}

const stubRuntimeDeps = (db: Database) => (): CardProviderRuntimeDeps => ({
  db,
  ring: {} as never,
});

async function readBattery(source: AlertSource, now = NOW) {
  return withTransaction(batterySuite.db, async (tx) => {
    return source.read({ tx, now });
  });
}

describe("batteryAlertSource", () => {
  it("fails the source when a reader names an unregistered provider", async () => {
    await seedTaxpayer(batterySuite.db);
    await seedReader({ providerRef: "unregistered", name: "Terrace" });
    const source = batteryAlertSource({
      providers: [],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    await expect(readBattery(source)).rejects.toThrow();
  });

  it("clears its deadline when a cache seat throws before status reads start", async () => {
    await seedTaxpayer(batterySuite.db);
    await seedReader({ providerRef: "reader", name: "Terrace" });
    const source = batteryAlertSource({
      providers: [stubProvider({ battery: () => 5, calls: { n: 0 } })],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: {
        get() {
          throw new Error("cache seat failed");
        },
      },
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await expect(readBattery(source)).rejects.toThrow("cache seat failed");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a prompt low-battery warning beside a held reader and names the unavailable reader", async () => {
    await seedTaxpayer(batterySuite.db);
    const lowId = await seedReader({ providerRef: "low", name: "Counter" });
    const heldId = await seedReader({ providerRef: "held", name: "Terrace" });
    let started!: () => void;
    const entered = new Promise<void>((resolve) => (started = resolve));
    let release!: (value: ReaderStatus) => void;
    const held = new Promise<ReaderStatus>((resolve) => (release = resolve));
    const provider = stubProvider({ battery: () => 5, calls: { n: 0 } });
    provider.readers.status = async (_deps, ref) => {
      if (ref === "held") {
        started();
        return held;
      }
      return { online: true, batteryPercent: 5 };
    };
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const read = readBattery(source);
      await entered;
      await vi.advanceTimersByTimeAsync(45_000);
      expect(await read).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: `reader.battery_low:${lowId}`,
            code: "reader.battery_low",
          }),
          expect.objectContaining({
            key: `reader.status_unavailable:${heldId}`,
            code: "reader.status_unavailable",
            params: { reader: "Terrace" },
            severity: "warning",
            since: null,
            screen: "payments",
          }),
        ]),
      );
    } finally {
      release({ online: true, batteryPercent: 90 });
      vi.useRealTimers();
    }
  });

  it("keeps a prompt low-battery warning when another reader throws", async () => {
    await seedTaxpayer(batterySuite.db);
    const lowId = await seedReader({ providerRef: "low", name: "Counter" });
    const failedId = await seedReader({ providerRef: "failed", name: "Terrace" });
    const provider = stubProvider({ battery: () => 5, calls: { n: 0 } });
    provider.readers.status = async (_deps, ref) => {
      if (ref === "failed") throw new Error("provider failed");
      return { online: true, batteryPercent: 5 };
    };
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    expect(await readBattery(source)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: `reader.battery_low:${lowId}`, code: "reader.battery_low" }),
        expect.objectContaining({
          key: `reader.status_unavailable:${failedId}`,
          code: "reader.status_unavailable",
          params: { reader: "Terrace" },
        }),
      ]),
    );
  });

  it("keeps the area-level alert when every reader is unavailable", async () => {
    await seedTaxpayer(batterySuite.db);
    await seedReader({ providerRef: "failed", name: "Terrace" });
    const provider = stubProvider({ battery: () => 5, calls: { n: 0 } });
    provider.readers.status = async () => {
      throw new Error("provider failed");
    };
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    expect(await readBattery(source)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "alert.source_unavailable:card_reader",
          code: "alert.source_unavailable",
          severity: "error",
          since: NOW.toISOString(),
        }),
        expect.objectContaining({
          code: "reader.status_unavailable",
          params: { reader: "Terrace" },
        }),
      ]),
    );
  });

  it("warns at the warning floor, errors at the error floor, and is silent above or absent", async () => {
    await seedTaxpayer(batterySuite.db);
    const at25 = await seedReader({ providerRef: "p25", name: "R25" });
    const at20 = await seedReader({ providerRef: "p20", name: "R20" });
    const at10 = await seedReader({ providerRef: "p10", name: "R10" });
    await seedReader({ providerRef: "pNone", name: "RNone" });

    const percentByRef: Record<string, number | undefined> = {
      p25: 25,
      p20: BATTERY_WARN,
      p10: BATTERY_ERROR,
      pNone: undefined,
    };
    const calls = { n: 0 };
    const source = batteryAlertSource({
      providers: [stubProvider({ battery: (ref) => percentByRef[ref], calls })],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    const alerts = await readBattery(source);
    const byKey = new Map(alerts.map((a) => [a.key, a]));
    expect(new Set(byKey.keys())).toEqual(
      new Set([`reader.battery_low:${at10}`, `reader.battery_low:${at20}`]),
    );
    expect(byKey.get(`reader.battery_low:${at20}`)).toMatchObject({
      code: "reader.battery_low",
      severity: "warning",
      since: null,
      screen: "payments",
      params: { reader: "R20", percent: BATTERY_WARN },
    });
    expect(byKey.get(`reader.battery_low:${at10}`)).toMatchObject({
      code: "reader.battery_low",
      severity: "error",
      params: { reader: "R10", percent: BATTERY_ERROR },
    });
    expect(byKey.has(`reader.battery_low:${at25}`)).toBe(false);
  });

  it("reuses one provider status read for five minutes, then reads again", async () => {
    await seedTaxpayer(batterySuite.db);
    await seedReader({ providerRef: "p1", name: "R1" });

    let clock = NOW;
    const calls = { n: 0 };
    const source = batteryAlertSource({
      providers: [stubProvider({ battery: () => 5, calls })],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => clock }),
    });

    await readBattery(source, clock);
    clock = new Date(NOW.getTime() + 4 * 60_000);
    await readBattery(source, clock);
    expect(calls.n).toBe(1);

    clock = new Date(NOW.getTime() + 6 * 60_000);
    await readBattery(source, clock);
    expect(calls.n).toBe(2);
  });

  it("raises nothing for a deleted low reader while an active one still alerts", async () => {
    await seedTaxpayer(batterySuite.db);
    const keptId = await seedReader({ providerRef: "pKept", name: "Counter" });
    const deletedId = await seedReader({ providerRef: "pDeleted", name: "Deleted" });
    const calls = { n: 0 };
    const provider = stubProvider({ battery: () => 5, calls });
    await withTransaction(batterySuite.db, (tx) => deleteCardReader(tx, [provider], deletedId));
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    expect((await readBattery(source)).map((alert) => alert.key)).toEqual([
      `reader.battery_low:${keptId}`,
    ]);
    expect(calls.n).toBe(1);
  });

  it("ignores a deactivated low reader", async () => {
    await seedTaxpayer(batterySuite.db);
    await seedReader({ providerRef: "pOff", name: "Retired", active: false });
    const calls = { n: 0 };
    const source = batteryAlertSource({
      providers: [stubProvider({ battery: () => 5, calls })],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });
    expect(await readBattery(source)).toEqual([]);
    expect(calls.n).toBe(0);
  });

  it("raises reader.offline for a reader its provider reports offline, beside its battery alert", async () => {
    await seedTaxpayer(batterySuite.db);
    const terraceId = await seedReader({ providerRef: "terrace", name: "Terrace" });
    const counterId = await seedReader({ providerRef: "counter", name: "Counter" });
    const provider = stubProvider({ battery: () => undefined, calls: { n: 0 } });
    provider.readers.status = async (_deps, ref) =>
      ref === "terrace" ? { online: false, batteryPercent: 5 } : { online: true };
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    const alerts = await readBattery(source);
    expect(alerts).toEqual(
      expect.arrayContaining([
        {
          key: `reader.offline:${terraceId}`,
          code: "reader.offline",
          params: { reader: "Terrace" },
          severity: "warning",
          since: null,
          screen: "payments",
        },
        expect.objectContaining({ key: `reader.battery_low:${terraceId}` }),
      ]),
    );
    expect(alerts.filter((alert) => alert.key.includes(counterId))).toEqual([]);
  });

  it("treats a status the provider could not read as an unavailable reader", async () => {
    await seedTaxpayer(batterySuite.db);
    const terraceId = await seedReader({ providerRef: "terrace", name: "Terrace" });
    const provider = stubProvider({ battery: () => undefined, calls: { n: 0 } });
    provider.readers.status = async () => ({ online: false, unreachable: true, batteryPercent: 5 });
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    expect(await readBattery(source)).toEqual([
      {
        key: `reader.status_unavailable:${terraceId}`,
        code: "reader.status_unavailable",
        params: { reader: "Terrace" },
        severity: "warning",
        since: null,
        screen: "payments",
      },
      {
        key: "alert.source_unavailable:card_reader",
        code: "alert.source_unavailable",
        params: { area: "card_reader" },
        severity: "error",
        since: NOW.toISOString(),
      },
    ]);
  });

  it("raises no area alert while another reader's status could be read", async () => {
    await seedTaxpayer(batterySuite.db);
    const terraceId = await seedReader({ providerRef: "terrace", name: "Terrace" });
    await seedReader({ providerRef: "counter", name: "Counter" });
    const provider = stubProvider({ battery: () => undefined, calls: { n: 0 } });
    provider.readers.status = async (_deps, ref) =>
      ref === "terrace"
        ? { online: false, unreachable: true }
        : { online: true, batteryPercent: 90 };
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });

    expect((await readBattery(source)).map((alert) => alert.key)).toEqual([
      `reader.status_unavailable:${terraceId}`,
    ]);
  });

  it("asks the provider again on the next read after an unreachable answer", async () => {
    await seedTaxpayer(batterySuite.db);
    const terraceId = await seedReader({ providerRef: "terrace", name: "Terrace" });
    let clock = NOW;
    const answers: ReaderStatus[] = [
      { online: false, unreachable: true },
      { online: true, batteryPercent: 80 },
    ];
    const calls = { n: 0 };
    const provider = stubProvider({ battery: () => undefined, calls });
    provider.readers.status = async () => answers[calls.n++]!;
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => clock }),
    });

    expect((await readBattery(source, clock)).map((alert) => alert.key)).toEqual([
      `reader.status_unavailable:${terraceId}`,
      "alert.source_unavailable:card_reader",
    ]);
    clock = new Date(NOW.getTime() + 60_000);
    expect(await readBattery(source, clock)).toEqual([]);
    expect(calls.n).toBe(2);
  });

  it("reads the status once for both checks within five minutes", async () => {
    await seedTaxpayer(batterySuite.db);
    await seedReader({ providerRef: "counter", name: "Counter" });
    let clock = NOW;
    const calls = { n: 0 };
    const provider = stubProvider({ battery: () => undefined, calls });
    provider.readers.status = async () => {
      calls.n += 1;
      return { online: false };
    };
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: stubRuntimeDeps(batterySuite.db),
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => clock }),
    });

    const first = await readBattery(source, clock);
    clock = new Date(NOW.getTime() + 4 * 60_000);
    const second = await readBattery(source, clock);
    expect(calls.n).toBe(1);
    expect(first.map((alert) => alert.code)).toContain("reader.offline");
    expect(second.map((alert) => alert.code)).toContain("reader.offline");
  });
});

const FINISHED = "2026-09-15T11:30:00.000Z";

async function seedSuggestionJob(
  values: Partial<typeof contentSuggestionJobs.$inferInsert> = {},
): Promise<string> {
  const id = randomUUID();
  await suite.db.insert(contentSuggestionJobs).values({
    id,
    runId: randomUUID(),
    position: 1,
    state: "done",
    sent: {
      "product:p0": { missing: ["en"], source: "{}" },
      "product:p1": { missing: ["en"], source: "{}" },
    },
    runTotal: 2,
    total: 2,
    done: 2,
    failed: 0,
    released: true,
    createdAt: "2026-09-15T11:00:00.000Z",
    finishedAt: FINISHED,
    ...values,
  });
  return id;
}

/** Live missing names with matching baselines, plus one placeholder. */
async function seedWaiting(jobId: string, count: number): Promise<void> {
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db);
  await withTransaction(suite.db, async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en"] });
    for (let i = 0; i < count; i++) {
      await tx.insert(products).values({
        id: `p${i}`,
        name: `STAFF ${i}`,
        kitchenName: `KITCHEN ${i}`,
        unitPrice: 300,
      });
      const { cells } = await resolveTranslationCells(
        tx,
        [{ kind: "product", id: `p${i}`, language: "en", field: "name" }],
        { fallbackLanguage: "en", required: [] },
      );
      await tx.insert(contentSuggestions).values({
        jobId,
        kind: "product",
        itemId: `p${i}`,
        language: "en",
        text: `CLIENT-en ${i}`,
        expected: suggestionEvidence(cells[0]!, "en"),
      });
    }
  });
  await suite.db.insert(contentSuggestions).values({
    jobId,
    kind: "product",
    itemId: "placeholder",
    language: null,
    text: null,
    expected: null,
    placeholder: true,
  });
}

function readNotice() {
  return withTransaction(suite.db, (tx) =>
    contentSuggestionsAlertSource({ fallbackLanguage: "en", required: [] }).read({
      tx,
      now: NOW,
      held: new Set(["menu.manage"]),
    }),
  );
}

describe("contentSuggestionsAlertSource", () => {
  it("belongs to the content area and needs menu.manage", () => {
    const source = contentSuggestionsAlertSource({ fallbackLanguage: "en", required: [] });
    expect(source.area).toBe("content");
    expect(source.permission).toBe("menu.manage");
    expect(source.readOutsideTransaction).toBe(true);
  });

  it("raises nothing before any run", async () => {
    expect(await readNotice()).toEqual([]);
  });

  it("keeps the bell for a spelling correction alone until the name changes", async () => {
    await seedWaiting(await seedSuggestionJob(), 1);
    await suite.db
      .update(products)
      .set({ customerName: { en: "CLIENT Bred" } })
      .where(eq(products.id, "p0"));
    const { cells } = await withTransaction(suite.db, (tx) =>
      resolveTranslationCells(tx, [{ kind: "product", id: "p0", language: "en", field: "name" }], {
        fallbackLanguage: "en",
        required: [],
      }),
    );
    await suite.db
      .update(contentSuggestions)
      .set({
        text: null,
        fixField: "en",
        fixWrong: "CLIENT Bred",
        fixRight: "CLIENT Bread",
        expected: cells[0]!.expected,
      })
      .where(eq(contentSuggestions.itemId, "p0"));
    expect(await readNotice()).toMatchObject([{ params: { count: 1 } }]);
    await suite.db
      .update(products)
      .set({ customerName: { en: "CLIENT Bread" } })
      .where(eq(products.id, "p0"));
    expect(await readNotice()).toEqual([]);
  });

  it("raises a notice for a finished run, leaving out placeholders", async () => {
    await seedWaiting(await seedSuggestionJob(), 2);
    expect(await readNotice()).toEqual([
      {
        key: "content.suggestions_ready",
        code: "content.suggestions_ready",
        params: { count: 2, failed: 0 },
        severity: "notice",
        since: FINISHED,
        screen: "translations",
      },
    ]);
  });

  it("raises the partly done notice, with what could not be done, for a run with failures", async () => {
    const jobId = await seedSuggestionJob({
      state: "partly_done",
      done: 2,
      failed: 88,
      runTotal: 90,
    });
    await seedWaiting(jobId, 2);
    expect(await readNotice()).toEqual([
      {
        key: "content.suggestions_ready",
        code: "content.suggestions_ready_partly",
        params: { count: 2, failed: 88 },
        severity: "notice",
        since: FINISHED,
        screen: "translations",
      },
    ]);
  });

  it("raises nothing while a job runs", async () => {
    const jobId = await seedSuggestionJob({
      state: "running",
      cloudJobId: "cloud-job-1",
      released: false,
      finishedAt: null,
    });
    await seedWaiting(jobId, 1);
    expect(await readNotice()).toEqual([]);
  });

  it("raises nothing for a done job whose Cloud job is not yet released", async () => {
    const jobId = await seedSuggestionJob({ cloudJobId: "cloud-job-1", released: false });
    await seedWaiting(jobId, 1);
    expect(await readNotice()).toEqual([]);
  });

  it("raises nothing for a finished run with no suggestion waiting", async () => {
    await seedWaiting(await seedSuggestionJob(), 0);
    expect(await readNotice()).toEqual([]);
  });

  const STOPPED = [
    ["failed", { state: "failed" as const, failure: "provider" as const }],
    ["refused", { state: "refused" as const, refusal: "consent" as const }],
    ["expired", { state: "expired" as const }],
  ] as const;

  it.each(STOPPED)(
    "raises the notice for a %s run beside waiting suggestions",
    async (_name, values) => {
      await seedWaiting(await seedSuggestionJob(values), 1);
      expect(await readNotice()).toEqual([
        {
          key: "content.suggestions_ready",
          code: "content.suggestions_ready",
          params: { count: 1, failed: 0 },
          severity: "notice",
          since: FINISHED,
          screen: "translations",
        },
      ]);
    },
  );

  it.each(STOPPED)(
    "raises nothing for a %s run with no suggestion waiting",
    async (_name, values) => {
      await seedWaiting(await seedSuggestionJob(values), 0);
      expect(await readNotice()).toEqual([]);
    },
  );

  it("raises the notice for what an earlier job stored when the run's last job failed", async () => {
    const runId = randomUUID();
    const sent = {
      "product:p0": { missing: ["en"], source: "{}" },
      "product:p1": { missing: ["en"], source: "{}" },
      "product:p2": { missing: ["en"], source: "{}" },
    };
    const first = await seedSuggestionJob({ runId, sent, runTotal: 6, total: 3, done: 3 });
    const second = await seedSuggestionJob({
      runId,
      position: 2,
      state: "running",
      sent: {
        "product:p3": { missing: ["en"], source: "{}" },
        "product:p4": { missing: ["en"], source: "{}" },
        "product:p5": { missing: ["en"], source: "{}" },
      },
      runTotal: null,
      total: 0,
      done: 0,
      finishedAt: "2026-09-15T11:40:00.000Z",
    });
    await seedWaiting(first, 3);
    await withTransaction(suite.db, (tx) =>
      recordSuggestionJobEnded(
        tx,
        second,
        "failed",
        "provider",
        new Date("2026-09-15T11:40:00.000Z"),
      ),
    );
    expect(await readNotice()).toEqual([
      {
        key: "content.suggestions_ready",
        code: "content.suggestions_ready_partly",
        params: { count: 3, failed: 3 },
        severity: "notice",
        since: "2026-09-15T11:40:00.000Z",
        screen: "translations",
      },
    ]);
  });

  it("raises the partly done notice for a stopped run whose earlier job had failures", async () => {
    const runId = randomUUID();
    const first = await seedSuggestionJob({
      runId,
      state: "partly_done",
      runTotal: 12,
      total: 7,
      done: 2,
      failed: 5,
    });
    await seedSuggestionJob({
      runId,
      position: 2,
      state: "expired",
      runTotal: null,
      total: 0,
      done: 0,
      finishedAt: "2026-09-15T11:40:00.000Z",
    });
    await seedWaiting(first, 2);
    expect(await readNotice()).toEqual([
      {
        key: "content.suggestions_ready",
        code: "content.suggestions_ready_partly",
        params: { count: 2, failed: 5 },
        severity: "notice",
        since: "2026-09-15T11:40:00.000Z",
        screen: "translations",
      },
    ]);
  });

  it("raises nothing while the run is still sending", async () => {
    const jobId = await seedSuggestionJob({ state: "submitting", finishedAt: null });
    await seedWaiting(jobId, 1);
    expect(await readNotice()).toEqual([]);
  });

  it("raises nothing for a failed job whose Cloud job is not yet released", async () => {
    const jobId = await seedSuggestionJob({
      state: "failed",
      failure: "provider",
      cloudJobId: "cloud-job-1",
      released: false,
    });
    await seedWaiting(jobId, 1);
    expect(await readNotice()).toEqual([]);
  });

  it("raises the notice for a failed run once its Cloud job is released", async () => {
    const jobId = await seedSuggestionJob({
      state: "failed",
      failure: "provider",
      cloudJobId: "cloud-job-1",
      released: true,
    });
    await seedWaiting(jobId, 1);
    expect(await readNotice()).toEqual([
      {
        key: "content.suggestions_ready",
        code: "content.suggestions_ready",
        params: { count: 1, failed: 0 },
        severity: "notice",
        since: FINISHED,
        screen: "translations",
      },
    ]);
  });
});

it("counts only offered names and drops the notice when none remain", async () => {
  await seedWaiting(await seedSuggestionJob(), 3);
  expect(await readNotice()).toMatchObject([{ params: { count: 3 } }]);
  await suite.db.update(products).set({ active: false }).where(eq(products.id, "p0"));
  await suite.db
    .update(products)
    .set({ customerName: { en: "CLIENT Saved" } })
    .where(eq(products.id, "p1"));
  expect(await readNotice()).toEqual([
    {
      key: "content.suggestions_ready",
      code: "content.suggestions_ready",
      params: { count: 1, failed: 0 },
      severity: "notice",
      since: FINISHED,
      screen: "translations",
    },
  ]);
  expect(
    await contentSuggestionsAlertSource({ fallbackLanguage: "en", required: [] }).read({
      tx: suite.db,
      now: NOW,
      held: new Set(["menu.manage"]),
    }),
  ).toEqual(await readNotice());
  await suite.db.update(products).set({ active: false }).where(eq(products.id, "p2"));
  expect(await readNotice()).toEqual([]);
});

describe("deviceBatteryAlertSource", () => {
  it.each([
    [0, "error"],
    [10, "error"],
    [11, "warning"],
    [20, "warning"],
    [21, null],
  ] as const)("reports %s percent as %s", async (percent, severity) => {
    await seedFixtureVenue();
    const { deviceId } = await seedDevice(suite.db, {
      label: "Terrace handheld",
      formFactor: "pos",
    });
    await suite.db
      .update(devices)
      .set({ batteryLevel: percent, batteryCharging: false, batteryReportedAt: NOW.toISOString() })
      .where(eq(devices.id, deviceId));
    const source = deviceBatteryAlertSource();
    expect(source.area).toBe("devices");
    expect(source.permission).toBe("hardware.manage");
    expect(await withTransaction(suite.db, (tx) => source.read({ tx, now: NOW }))).toEqual(
      severity === null
        ? []
        : [
            {
              key: `device.battery_low:${deviceId}`,
              code: "device.battery_low",
              params: { device: "Terrace handheld", percent },
              severity,
              since: null,
              screen: "devices",
            },
          ],
    );
  });

  it.each([
    ["charging", { batteryCharging: true }],
    ["never reported", { batteryLevel: null, batteryCharging: null, batteryReportedAt: null }],
    ["stale", { batteryReportedAt: new Date(NOW.getTime() - 600_001).toISOString() }],
    ["inactive", { active: false }],
    ["deleted", { active: false, deletedAt: NOW.toISOString() }],
  ])("ignores a %s device", async (_reason, values) => {
    await seedFixtureVenue();
    const { deviceId } = await seedDevice(suite.db);
    await suite.db
      .update(devices)
      .set({
        batteryLevel: 5,
        batteryCharging: false,
        batteryReportedAt: NOW.toISOString(),
        ...values,
      })
      .where(eq(devices.id, deviceId));
    expect(
      await withTransaction(suite.db, (tx) => deviceBatteryAlertSource().read({ tx, now: NOW })),
    ).toEqual([]);
  });

  it("keeps distinct stable keys at the freshness boundary and clears a charging device on reread", async () => {
    await seedFixtureVenue();
    const first = await seedDevice(suite.db, { label: "Counter" });
    const second = await seedDevice(suite.db, { label: "Terrace" });
    for (const { deviceId } of [first, second]) {
      await suite.db
        .update(devices)
        .set({
          batteryLevel: 20,
          batteryCharging: false,
          batteryReportedAt: new Date(NOW.getTime() - 600_000).toISOString(),
        })
        .where(eq(devices.id, deviceId));
    }
    const source = deviceBatteryAlertSource();
    const before = await withTransaction(suite.db, (tx) => source.read({ tx, now: NOW }));
    expect(new Set(before.map((alert) => alert.key))).toEqual(
      new Set([`device.battery_low:${first.deviceId}`, `device.battery_low:${second.deviceId}`]),
    );
    await suite.db
      .update(devices)
      .set({ label: "Front counter" })
      .where(eq(devices.id, first.deviceId));
    await suite.db
      .update(devices)
      .set({ batteryCharging: true })
      .where(eq(devices.id, second.deviceId));
    expect(await withTransaction(suite.db, (tx) => source.read({ tx, now: NOW }))).toEqual([
      {
        key: `device.battery_low:${first.deviceId}`,
        code: "device.battery_low",
        params: { device: "Front counter", percent: 20 },
        severity: "warning",
        since: null,
        screen: "devices",
      },
    ]);
  });
});
