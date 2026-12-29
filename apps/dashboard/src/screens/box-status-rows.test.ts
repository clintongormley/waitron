import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertView, BoxHealth } from "../api/servers-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { es } from "../i18n/strings.js";
import { fill, setLocale, t } from "../i18n/t.js";
import {
  networkOutcome,
  boxStatusRows,
  partOfAlert,
  partsOfNotice,
  type PartRow,
} from "./box-status-rows.js";

beforeEach(() => {
  setLocale("en");
  vi.setSystemTime(new Date("2026-10-22T20:00:00Z"));
});
afterEach(() => {
  setLocale("en");
  vi.useRealTimers();
});

const LAST_SALE = "2026-10-22T19:43:00.000Z";
const MEASURED = "2026-10-22T12:03:00.000Z";
const UPLOADED = "2026-10-22T19:44:00.000Z";

function quietHealth(overrides: Partial<BoxHealth> = {}): BoxHealth {
  return {
    at: "2026-10-22T19:45:00.000Z",
    sales: { lastAt: LAST_SALE },
    notices: [],
    noticesUnavailable: [],
    filing: true,
    outbox: null,
    stream: {
      state: "streaming",
      generation: "g1",
      reason: null,
      stateSince: "2026-10-22T08:00:00.000Z",
      bucketProblem: null,
      lagMs: 0,
      lastConfirmedUploadAt: UPLOADED,
    },
    clock: {
      authority: { state: "ok", driftSeconds: -2, measuredAt: MEASURED },
      sync: { synced: true, source: "unavailable", warn: false },
    },
    printers: [{ id: "p1", name: "Bar" }],
    readers: [{ id: "r1", name: "Reader 1" }],
    role: "main",
    canFree: true,
    disk: {
      freeBytes: 1_800_000_000,
      totalBytes: 32_000_000_000,
      databaseBytes: 120_000_000,
      backupsBytes: 300_000_000,
      logBytes: 40_000_000,
      otherBytes: 29_740_000_000,
      stoppedSince: null,
      lowSince: null,
      reclaimable: { bytes: 45_000_000, backupRunning: false },
    },
    ...overrides,
  };
}

function notice(code: string, severity: "error" | "warning" | "notice", params = {}) {
  return { key: code, code, severity, params, owner: "box" };
}

function alert(code: string, area: string, overrides: Partial<AlertView> = {}): AlertView {
  return {
    key: `${code}:1`,
    kind: "ongoing",
    code,
    params: {},
    severity: "warning",
    since: "2026-10-22T19:00:00.000Z",
    area,
    ...overrides,
  };
}

function row(rows: PartRow[], id: PartRow["id"]): PartRow {
  const found = rows.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no ${id} row`);
  return found;
}

const DISK_FULL = notice("storage.disk_full", "error");
const CLOCK_UNUSABLE = notice("clock.unusable", "error");

describe("partOfAlert", () => {
  it("puts each mapped kind of alert on its row", () => {
    expect(partOfAlert({ area: "printing", code: "printer.jobs_waiting" })).toBe("printers");
    expect(partOfAlert({ area: "printing", code: "agent.silent" })).toBe("printers");
    expect(partOfAlert({ area: "kitchen", code: "station.no_output" })).toBe("printers");
    expect(partOfAlert({ area: "card_reader", code: "reader.battery_low" })).toBe("readers");
    expect(partOfAlert({ area: "backup", code: "backup.stream_behind" })).toBe("bucket");
    expect(partOfAlert({ area: "backup", code: "backup.stream_paused" })).toBe("bucket");
    expect(partOfAlert({ area: "fiscal", code: "fiscal.clock_drift" })).toBe("clock");
    expect(partOfAlert({ area: "box", code: "clock.behind_last_sale" })).toBe("clock");
    expect(partOfAlert({ area: "box", code: "sif.identity_change_blocked" })).toBe("clock");
    expect(partOfAlert({ area: "fiscal", code: "fiscal.submission_delayed" })).toBe("tax");
    expect(partOfAlert({ area: "fiscal", code: "fiscal.awaiting_certificate" })).toBe("tax");
    expect(partOfAlert({ area: "box", code: "storage.space_low" })).toBe("disk");
  });

  it("lists an unexpected stop among the other alerts", () => {
    expect(partOfAlert({ area: "box", code: "start.unplanned_stop" })).toBeNull();
    expect(partOfAlert({ area: "box", code: "start.selling_unconfirmed" })).toBeNull();
  });

  it.each(["email.not_sending", "job.failing"])("keeps %s off the disk row", (code) => {
    expect(partOfAlert({ area: "box", code })).toBeNull();
  });

  it("keeps a scheduled backup failure off a running continuous copy", () => {
    const warning = alert("backup.archive_settings_unusable", "backup");
    expect(partOfAlert(warning, "streaming")).toBeNull();
    expect(partOfAlert(warning, "off")).toBe("bucket");
  });

  it("leaves every other alert off the rows", () => {
    expect(partOfAlert({ area: "kitchen", code: "station.printer_down" })).toBeNull();
    expect(partOfAlert({ area: "backup", code: "backup.destination_failed" })).toBeNull();
    expect(partOfAlert({ area: "invoice_delivery", code: "invoice_delivery.failed" })).toBeNull();
  });
});

describe("the upgrade alerts", () => {
  const alerts = [
    alert("upgrade.failed", "box", { params: { toVersion: "1.3.0", runningVersion: "1.2.2" } }),
    alert("upgrade.waiting", "box", { params: { reason: "busy" } }),
  ];

  it("both show on the upgrade row", () => {
    const { rows, other } = boxStatusRows(
      quietHealth({
        lastOfferedUpgrade: {
          attemptId: "attempt-1",
          finishedAt: "2026-10-22T03:45:00.000Z",
          fromVersion: "1.2.2",
          toVersion: "1.3.0",
          status: "rolled-back",
        },
      }),
      alerts,
    );
    expect(row(rows, "upgrade")).toMatchObject({ state: "attention", alerts });
    expect(row(rows, "disk")).toMatchObject({ state: "ok", alerts: [] });
    expect(other).toBe(0);
  });

  it("tells the failure in the line when the waiting alert comes first", () => {
    const { rows } = boxStatusRows(
      quietHealth({
        lastOfferedUpgrade: {
          attemptId: "attempt-1",
          finishedAt: "2026-10-22T03:45:00.000Z",
          fromVersion: "1.2.2",
          toVersion: "1.3.0",
          status: "rolled-back",
        },
      }),
      [...alerts].reverse(),
    );
    expect(row(rows, "upgrade").line).toMatch(/^Waitron could not be upgraded to 1\.3\.0\./);
  });

  it("keeps the last result as the line over its date while a version waits", () => {
    const lastOfferedUpgrade = {
      attemptId: "attempt-1",
      finishedAt: "2026-10-22T03:45:00.000Z",
      fromVersion: "1.2.1",
      toVersion: "1.2.2",
      status: "upgraded",
    } as const;
    const waiting = alerts.slice(1);
    const { rows } = boxStatusRows(quietHealth({ lastOfferedUpgrade }), waiting);
    expect(row(rows, "upgrade")).toMatchObject({
      line: "Upgraded from 1.2.1 to 1.2.2",
      alerts: waiting,
    });
  });

  it("keeps the previous date above the backup warning and the waiting facts below it", () => {
    const waiting = alert("upgrade.waiting", "box", { params: { reason: "backup" } });
    const upgrade = (lastAt?: string) =>
      row(
        boxStatusRows(
          quietHealth({
            lastOfferedUpgrade: {
              attemptId: "attempt",
              finishedAt: LAST_SALE,
              fromVersion: "1.2.1",
              toVersion: "1.2.2",
              status: "upgraded",
            },
            upgradeBackup: {
              start: "02:00",
              end: "04:00",
              version: "1.5.0",
              ...(lastAt === undefined ? {} : { lastAt }),
            },
          }),
          [waiting],
        ).rows,
        "upgrade",
      );
    expect(upgrade(UPLOADED)).toMatchObject({
      state: "attention",
      line: "Upgraded from 1.2.1 to 1.2.2",
      details: ["Today\u00a019:43"],
      alerts: [waiting],
      screen: "backup",
      backupFacts: "Version 1.5.0 · Last backup outside this box · Today\u00a019:44",
    });
    expect(upgrade().backupFacts).toBe("Version 1.5.0");
  });

  it("keeps permission before the first result and below a previous result and warning", () => {
    const upgradeBackup = {
      version: "1.5.0",
      start: "02:00",
      end: "04:00",
      permission: { name: null, at: UPLOADED, reason: "backup" },
    } as const;
    const allowed = "Upgrade to 1.5.0 allowed without a new backup";
    const first = row(boxStatusRows(quietHealth({ upgradeBackup }), []).rows, "upgrade");
    expect(first.line).toBe(allowed);
    expect(first.details).toEqual(["02:00–04:00 · Today\u00a019:44"]);
    const waiting = alert("upgrade.waiting", "box", { params: { reason: "busy" } });
    const later = row(
      boxStatusRows(
        quietHealth({
          upgradeBackup: {
            ...upgradeBackup,
            permission: { ...upgradeBackup.permission, reason: "busy" },
          },
          lastOfferedUpgrade: {
            attemptId: "attempt",
            finishedAt: LAST_SALE,
            fromVersion: "1.2.1",
            toVersion: "1.2.2",
            status: "upgraded",
          },
        }),
        [waiting],
      ).rows,
      "upgrade",
    );
    expect(later).toMatchObject({
      state: "attention",
      line: "Upgraded from 1.2.1 to 1.2.2",
      details: ["Today\u00a019:43"],
      alerts: [waiting],
      allowed,
      backupFacts: first.details[0],
    });
    expect(later.obstacle).toBeUndefined();
  });

  it("shows a backup warning without a date before the first finished upgrade", () => {
    const waiting = alert("upgrade.waiting", "box", { params: { reason: "backup" } });
    const { rows, other } = boxStatusRows(quietHealth(), [waiting]);
    expect(row(rows, "upgrade")).toMatchObject({
      state: "attention",
      line: alertMessage(waiting.code, waiting.params),
      details: [],
      alerts: [waiting],
    });
    expect(other).toBe(0);
  });

  it("leads with the failure even before a finished upgrade", () => {
    const { rows } = boxStatusRows(quietHealth(), [...alerts].reverse());
    expect(row(rows, "upgrade").line).toMatch(/^Waitron could not be upgraded to 1\.3\.0\./);
  });

  it("counts alerts with no row under other alerts", () => {
    const { rows, other } = boxStatusRows(quietHealth(), [
      alert("start.unplanned_stop", "box"),
      alert("email.not_sending", "box"),
    ]);
    expect(row(rows, "disk")).toMatchObject({ state: "ok", alerts: [] });
    expect(other).toBe(2);
  });
});

describe("partsOfNotice", () => {
  it("names the rows each staff notice colours", () => {
    expect(partsOfNotice("storage.disk_full")).toEqual(["sales", "disk"]);
    expect(partsOfNotice("clock.unusable")).toEqual(["sales", "clock"]);
    expect(partsOfNotice("storage.space_low")).toEqual(["disk"]);
    expect(partsOfNotice("fiscal.records_unsent")).toEqual(["tax"]);
    expect(partsOfNotice("something.new")).toEqual([]);
  });
});

describe("boxStatusRows", () => {
  it("draws a quiet box with every row fine", () => {
    const { rows, other, checksUnavailable } = boxStatusRows(quietHealth(), []);
    expect(rows.map((r) => r.id)).toEqual([
      "sales",
      "tax",
      "bucket",
      "printers",
      "readers",
      "clock",
      "disk",
    ]);
    expect(rows.map((r) => r.state)).toEqual(Array(7).fill("ok"));
    expect(other).toBe(0);
    expect(checksUnavailable).toBe(false);
    expect(row(rows, "sales")).toMatchObject({
      line: t("box_status.sales.ok"),
      details: ["Last sale · Today\u00a019:43"],
      alerts: [],
      screen: null,
    });
    expect(row(rows, "tax")).toMatchObject({
      line: t("box_status.tax.ok"),
      details: [],
      screen: null,
    });
    expect(row(rows, "bucket")).toMatchObject({
      line: t("box_status.bucket.ok"),
      details: ["Last confirmed upload · Today\u00a019:44"],
      screen: "backup",
    });
    expect(row(rows, "printers")).toMatchObject({
      line: t("box_status.no_problems"),
      details: ["Bar"],
      screen: "printers",
    });
    expect(row(rows, "readers")).toMatchObject({
      line: t("box_status.no_problems"),
      details: ["Reader 1"],
      screen: "payments",
    });
    expect(row(rows, "clock")).toMatchObject({
      line: t("box_status.clock.ok"),
      details: [
        "Compared with the tax agency at 22\u00a0Oct\u00a02026\u00a012:03 · 2\u00a0s apart",
      ],
      screen: null,
    });
    expect(row(rows, "disk")).toMatchObject({
      line: fill("box_status.disk.free", {
        free: "1.8\u00a0GB",
        total: "32\u00a0GB",
      }),
      details: [
        [
          "Your data 120\u00a0MB",
          fill("box_status.disk.backups", { size: "300\u00a0MB" }),
          fill("box_status.disk.logs", { size: "40\u00a0MB" }),
          "everything else 29.7\u00a0GB",
        ].join(" · "),
      ],
      screen: null,
    });
  });

  it.each(["ca-ES", "ca-ES-valencia"])(
    "introduces the full tax-agency comparison date in %s",
    (locale) => {
      setLocale(locale);
      const health = quietHealth();
      for (const [driftSeconds, day] of [
        [-90, 1],
        [-2, 11],
        [90, 22],
      ] as const) {
        const measuredAt = `2026-10-${String(day).padStart(2, "0")}T12:03:00.000Z`;
        health.clock.authority = { state: "ok", driftSeconds, measuredAt };
        const clock = row(boxStatusRows(health, []).rows, "clock");
        expect(clock.details[0]).toContain(` el dia ${day}\u00a0`);
      }
    },
  );

  it("stops Sales and Disk on a full disk, both worded as the disk", () => {
    const { rows } = boxStatusRows(quietHealth({ notices: [DISK_FULL] }), []);
    expect(row(rows, "sales")).toMatchObject({
      state: "stopped",
      line: "Sales cannot be saved: the disk is full",
    });
    expect(row(rows, "disk")).toMatchObject({
      state: "stopped",
      line: "The disk is full: nothing can be saved",
    });
    expect(row(rows, "clock").state).toBe("ok");
  });

  it("words Sales as the disk when both reds are on, and stops the Clock with its own words", () => {
    const { rows } = boxStatusRows(quietHealth({ notices: [CLOCK_UNUSABLE, DISK_FULL] }), []);
    expect(row(rows, "sales")).toMatchObject({
      state: "stopped",
      line: "Sales cannot be saved: the disk is full",
    });
    expect(row(rows, "clock")).toMatchObject({
      state: "stopped",
      line: t("box_status.notice.clock_unusable"),
    });
    expect(row(rows, "disk").state).toBe("stopped");
  });

  it("words Sales as the clock when only the clock is red", () => {
    const { rows } = boxStatusRows(quietHealth({ notices: [CLOCK_UNUSABLE] }), []);
    expect(row(rows, "sales")).toMatchObject({
      state: "stopped",
      line: t("box_status.notice.clock_unusable"),
    });
    expect(row(rows, "disk").state).toBe("ok");
  });

  it("turns Disk amber on low space, keeping its free-of-total line", () => {
    const { rows } = boxStatusRows(
      quietHealth({ notices: [notice("storage.space_low", "warning")] }),
      [],
    );
    expect(row(rows, "disk")).toMatchObject({
      state: "attention",
      line:
        "Nearly full: " +
        fill("box_status.disk.free", {
          free: "1.8\u00a0GB",
          total: "32\u00a0GB",
        }),
    });
    expect(row(rows, "sales").state).toBe("ok");
  });

  it("counts unsent records on the Tax row, singular for one", () => {
    const many = boxStatusRows(
      quietHealth({ notices: [notice("fiscal.records_unsent", "warning", { count: 12 })] }),
      [],
    ).rows;
    expect(row(many, "tax")).toMatchObject({
      state: "attention",
      line: fill("box_status.tax.unsent", { count: "12" }),
    });
    expect(row(many, "tax").line).toMatch(/^12 records not yet sent · /);
    const one = boxStatusRows(
      quietHealth({ notices: [notice("fiscal.records_unsent", "warning", { count: 1 })] }),
      [],
    ).rows;
    expect(row(one, "tax").line).toBe(t("box_status.tax.unsent_one"));
  });

  it("says when unsent records are on hold", () => {
    const many = boxStatusRows(
      quietHealth({
        notices: [notice("fiscal.records_unsent", "warning", { count: 12, held: 2 })],
      }),
      [],
    ).rows;
    expect(row(many, "tax")).toMatchObject({
      state: "attention",
      line: "12 records not yet sent · at least one is on hold",
    });
    const one = boxStatusRows(
      quietHealth({
        notices: [notice("fiscal.records_unsent", "warning", { count: 1, held: 1 })],
      }),
      [],
    ).rows;
    expect(row(one, "tax").line).toBe("1 record not yet sent · on hold");
    const none = boxStatusRows(
      quietHealth({
        notices: [notice("fiscal.records_unsent", "warning", { count: 3, held: 0 })],
      }),
      [],
    ).rows;
    expect(row(none, "tax").line).toBe(fill("box_status.tax.unsent", { count: "3" }));
  });

  it("draws a bell error on a row as amber, never red, with the bell's sentence", () => {
    const stuck = alert("printer.jobs_waiting", "printing", {
      severity: "error",
      params: { count: 3, printer: "Bar" },
    });
    const { rows } = boxStatusRows(quietHealth(), [stuck]);
    expect(row(rows, "printers")).toMatchObject({
      state: "attention",
      line: alertMessage("printer.jobs_waiting", { count: 3, printer: "Bar" }, "en"),
      details: ["Bar"],
      alerts: [stuck],
    });
  });

  it("turns Clock, Tax and Bucket amber on their own alerts", () => {
    const drift = alert("fiscal.clock_drift", "fiscal", { params: { seconds: 90 } });
    const delayed = alert("fiscal.submission_delayed", "fiscal", {
      params: { count: 4, hours: 5 },
    });
    const behind = alert("backup.stream_behind", "backup", { params: { minutes: 20 } });
    const { rows, other } = boxStatusRows(quietHealth(), [drift, delayed, behind]);
    expect(row(rows, "clock")).toMatchObject({
      state: "attention",
      line: alertMessage("fiscal.clock_drift", { seconds: 90 }, "en"),
      alerts: [drift],
    });
    expect(row(rows, "tax")).toMatchObject({
      state: "attention",
      line: alertMessage("fiscal.submission_delayed", { count: 4, hours: 5 }, "en"),
      alerts: [delayed],
    });
    expect(row(rows, "bucket")).toMatchObject({ state: "attention", alerts: [behind] });
    expect(other).toBe(0);
  });

  it("shows retention trouble on the bucket row while the copy is current", () => {
    const warning = alert("backup.stream_retention_blocked", "backup");
    const { rows, other } = boxStatusRows(quietHealth(), [warning]);
    expect(row(rows, "bucket")).toMatchObject({
      state: "attention",
      line: alertMessage("backup.stream_retention_blocked", {}, "en"),
      alerts: [warning],
    });
    expect(other).toBe(0);
  });

  it("keeps a row's notice line over its alert's sentence, listing the alerts in the bell's order", () => {
    const first = alert("fiscal.submission_delayed", "fiscal", { key: "a" });
    const second = alert("fiscal.awaiting_certificate", "fiscal", { key: "b" });
    const { rows } = boxStatusRows(
      quietHealth({ notices: [notice("fiscal.records_unsent", "warning", { count: 2 })] }),
      [first, second],
    );
    expect(row(rows, "tax")).toMatchObject({
      state: "attention",
      line: fill("box_status.tax.unsent", { count: "2" }),
      alerts: [first, second],
    });
  });

  it("counts unmapped alerts and unknown notices on the other line", () => {
    const { other } = boxStatusRows(quietHealth({ notices: [notice("x.unknown", "warning")] }), [
      alert("station.printer_down", "kitchen"),
      alert("invoice_delivery.failed", "invoice_delivery"),
    ]);
    expect(other).toBe(3);
  });

  it("says when some checks could not be made", () => {
    expect(boxStatusRows(quietHealth({ noticesUnavailable: ["x"] }), []).checksUnavailable).toBe(
      true,
    );
  });

  it.each(["backup.disabled", "backup.archive_settings_unusable"])(
    "explains %s on the unconfigured copy row instead of counting it below",
    (code) => {
      const health = quietHealth({ stream: { state: "off" } });
      const warning = alert(code, "backup");
      expect(row(boxStatusRows(health, []).rows, "bucket").state).toBe("ok");
      const { rows, other } = boxStatusRows(health, [warning]);
      expect(row(rows, "bucket")).toMatchObject({
        state: "attention",
        line: alertMessage(code, {}, "en"),
        alerts: [warning],
      });
      expect(other).toBe(0);
    },
  );

  it("words the parts a box does not have", () => {
    const { rows } = boxStatusRows(
      quietHealth({ filing: false, printers: [], readers: [], stream: { state: "off" } }),
      [],
    );
    expect(row(rows, "tax")).toMatchObject({ state: "ok", line: t("box_status.tax.not_filing") });
    expect(row(rows, "printers")).toMatchObject({
      state: "attention",
      line: t("box_status.printers.none"),
      details: [],
    });
    expect(row(rows, "readers")).toMatchObject({
      state: "attention",
      line: t("box_status.readers.none"),
      details: [],
    });
    expect(row(rows, "bucket")).toMatchObject({ line: t("box_status.bucket.off"), details: [] });
  });

  it("leaves out the Card readers row with payments off, counting its alerts as other", () => {
    const battery = alert("reader.battery_low", "card_reader");
    const { rows, other } = boxStatusRows(quietHealth({ readers: null }), [battery]);
    expect(rows.map((r) => r.id)).not.toContain("readers");
    expect(rows).toHaveLength(6);
    expect(other).toBe(1);
  });

  it("names the printers and readers set up, joined", () => {
    const { rows } = boxStatusRows(
      quietHealth({
        printers: [
          { id: "p1", name: "Bar" },
          { id: "p2", name: "Invoices" },
        ],
        readers: [
          { id: "r1", name: "Reader 1" },
          { id: "r2", name: "Reader 2" },
        ],
      }),
      [],
    );
    expect(row(rows, "printers").details).toEqual(["Bar, Invoices"]);
    expect(row(rows, "readers").details).toEqual(["Reader 1, Reader 2"]);
  });

  it("names Cloud on a refused copy before the bell catches up", () => {
    const health = quietHealth();
    if (health.stream.state !== "streaming") throw new Error("Expected a running copy");
    const stream = {
      ...health.stream,
      state: "refused" as const,
      reason: "pointer_changed",
      toCloud: true as const,
    };
    const { rows } = boxStatusRows({ ...health, stream }, []);
    expect(row(rows, "bucket").line).toContain(
      "Another box may be writing this venue's copy to Waitron Cloud.",
    );
  });

  it("shows a failed copy program from health before the bell catches up", () => {
    const health = quietHealth();
    const stream = {
      ...health.stream,
      state: "off" as const,
      reason: "litestream_unavailable",
      stateSince: UPLOADED,
    };
    const { rows } = boxStatusRows({ ...health, stream }, []);
    const bucket = row(rows, "bucket");
    expect(bucket.line).toContain("copy program");
    expect(bucket.state).toBe("attention");
  });

  it("words each state of the bucket copy", () => {
    const base = {
      generation: null,
      reason: null,
      stateSince: "2026-10-22T08:00:00.000Z",
      bucketProblem: null,
      lastConfirmedUploadAt: null,
    };
    const line = (stream: BoxHealth["stream"]) =>
      row(boxStatusRows(quietHealth({ stream }), []).rows, "bucket");
    expect(line({ ...base, state: "opening", lagMs: 0 })).toMatchObject({
      line: t("box_status.bucket.starting"),
      details: [],
    });
    expect(line({ ...base, state: "streaming", lagMs: 59_999 }).line).toBe(
      t("box_status.bucket.ok"),
    );
    expect(line({ ...base, state: "streaming", lagMs: 60_000 }).line).toBe(
      fill("box_status.bucket.behind", { minutes: "1" }),
    );
    expect(line({ ...base, state: "streaming", lagMs: 179_999 }).line).toBe("2\u00a0min behind");
    expect(line({ ...base, state: "paused", lagMs: 0 }).line).toBe(
      t("box_status.bucket.not_copying"),
    );
    expect(line({ ...base, state: "refused", lagMs: 0 }).line).toBe(
      t("box_status.bucket.not_copying"),
    );
    expect(line({ ...base, state: "off", lagMs: 0 }).line).toBe(t("box_status.bucket.not_copying"));
    expect(
      line({ state: "off", reason: "settings.unusable", stateSince: base.stateSince }).line,
    ).toBe(t("box_status.bucket.not_copying"));
  });

  it("words a box whose disk cannot be measured, with no details", () => {
    const { rows } = boxStatusRows(
      quietHealth({
        disk: {
          freeBytes: null,
          totalBytes: null,
          databaseBytes: null,
          backupsBytes: null,
          logBytes: null,
          otherBytes: null,
          stoppedSince: null,
          lowSince: null,
          reclaimable: { bytes: 0, backupRunning: false },
        },
      }),
      [],
    );
    expect(row(rows, "disk")).toMatchObject({
      state: "attention",
      line: t("box_status.disk.unreadable"),
      details: [],
    });
  });

  it("omits a zero backup size but keeps the remaining figures", () => {
    const health = quietHealth();
    const { rows } = boxStatusRows({ ...health, disk: { ...health.disk, backupsBytes: 0 } }, []);
    expect(row(rows, "disk").details).toEqual([
      "Your data 120\u00a0MB · logs 40\u00a0MB · everything else 29.7\u00a0GB",
    ]);
  });

  it("leaves out the disk parts it cannot read", () => {
    const health = quietHealth();
    const { rows } = boxStatusRows(
      quietHealth({ disk: { ...health.disk, databaseBytes: null, otherBytes: null } }),
      [],
    );
    expect(row(rows, "disk").details[0]).toMatch(/^Backups on this box /);
    expect(row(rows, "disk").details).toEqual([
      ["Backups on this box 300\u00a0MB", "logs 40\u00a0MB"].join(" · "),
    ]);
  });

  it("words a box with no sales yet, and a clock never compared", () => {
    const { rows } = boxStatusRows(
      quietHealth({
        sales: { lastAt: null },
        clock: {
          authority: { state: "unknown" },
          sync: { synced: false, source: "unavailable", warn: false },
        },
      }),
      [],
    );
    expect(row(rows, "sales").details).toEqual([t("box_status.sales.none")]);
    expect(row(rows, "clock")).toMatchObject({
      line: t("box_status.clock.unknown"),
      details: [],
    });
  });

  it("reads the Spanish words in Spanish", () => {
    setLocale("es");
    const quiet = boxStatusRows(quietHealth(), []).rows;
    expect(row(quiet, "sales")).toMatchObject({
      line: t("box_status.sales.ok"),
      details: [es["box_status.sales.last"].replace("{time}", "Hoy\u00a019:43")],
    });
    expect(row(quiet, "sales").line).toBe(es["box_status.sales.ok"]);
    expect(row(quiet, "tax").line).toBe(t("box_status.tax.ok"));
    expect(row(quiet, "clock").line).toBe(t("box_status.clock.ok"));
    expect(row(quiet, "disk").line).toBe(
      fill("box_status.disk.free", {
        free: "1,8\u00a0GB",
        total: "32\u00a0GB",
      }),
    );
    const unsent = boxStatusRows(
      quietHealth({ notices: [notice("fiscal.records_unsent", "warning", { count: 12 })] }),
      [],
    ).rows;
    expect(row(unsent, "tax").line).toBe(fill("box_status.tax.unsent", { count: "12" }));
    const held = notice("fiscal.records_unsent", "warning", { count: 12, held: 1 });
    expect(row(boxStatusRows(quietHealth({ notices: [held] }), []).rows, "tax").line).toBe(
      es["box_status.tax.unsent_held"].replace("{count}", "12"),
    );
    setLocale("en");
    expect(row(unsent, "tax").line).not.toBe(fill("box_status.tax.unsent", { count: "12" }));
  });

  it("says whether the clock keeps internet time only when the box can tell", () => {
    const withSync = (sync: BoxHealth["clock"]["sync"]) =>
      row(
        boxStatusRows(
          quietHealth({
            clock: {
              authority: { state: "ok", driftSeconds: 0, measuredAt: MEASURED },
              sync,
            },
          }),
          [],
        ).rows,
        "clock",
      ).details;
    expect(withSync({ source: "timedatectl", synced: true, warn: false })).toContain(
      t("box_status.clock.synced"),
    );
    expect(withSync({ source: "timedatectl", synced: false, warn: true })).toContain(
      t("box_status.clock.not_synced"),
    );
    const silent = withSync({ source: "unavailable", synced: false, warn: false });
    expect(silent).not.toContain(t("box_status.clock.synced"));
    expect(silent).not.toContain(t("box_status.clock.not_synced"));
    expect(silent).toHaveLength(1);
  });

  it("turns the Clock amber with the bell's drift sentence when its own read says the clock is off", () => {
    const { rows } = boxStatusRows(
      quietHealth({
        clock: {
          authority: { state: "warning", driftSeconds: -3600, measuredAt: MEASURED },
          sync: { synced: false, source: "unavailable", warn: false },
        },
      }),
      [],
    );
    expect(row(rows, "clock")).toMatchObject({
      state: "attention",
      line: alertMessage("fiscal.clock_drift", { seconds: 3600 }, "en"),
      details: [
        fill("box_status.clock.compared_behind", {
          time: "22\u00a0Oct\u00a02026\u00a012:03",
          seconds: "3600",
        }),
      ],
      alerts: [],
    });
    expect(row(rows, "clock").line).not.toBe(t("box_status.clock.ok"));
  });

  it("turns Card readers amber on a battery alert, with its sentence", () => {
    const battery = alert("reader.battery_low", "card_reader", {
      params: { reader: "Reader 1", percent: 12 },
    });
    const { rows, other } = boxStatusRows(quietHealth(), [battery]);
    expect(row(rows, "readers")).toMatchObject({
      state: "attention",
      line: alertMessage("reader.battery_low", { reader: "Reader 1", percent: 12 }, "en"),
      details: ["Reader 1"],
      alerts: [battery],
    });
    expect(other).toBe(0);
  });

  it("a reader.offline alert turns the card readers row amber with its sentence", () => {
    const offline = alert("reader.offline", "card_reader", { params: { reader: "Reader 1" } });
    const { rows } = boxStatusRows(quietHealth(), [offline]);
    expect(row(rows, "readers")).toMatchObject({
      state: "attention",
      line: alertMessage("reader.offline", { reader: "Reader 1" }, "en"),
    });
    expect(row(rows, "readers").line).toContain("Reader 1");
  });
});

describe("the Clock row's comparison with the tax agency", () => {
  function clockRow(health: Partial<BoxHealth>): PartRow {
    return row(boxStatusRows(quietHealth(health), []).rows, "clock");
  }

  const compared = () =>
    fill("box_status.clock.compared", {
      time: "22\u00a0Oct\u00a02026\u00a012:03",
      seconds: "2",
    });

  it("says which way the clock is off past a minute, and only how far apart within one", () => {
    const detail = (driftSeconds: number) =>
      clockRow({
        clock: {
          authority: { state: "warning", driftSeconds, measuredAt: MEASURED },
          sync: { synced: false, source: "unavailable", warn: false },
        },
      }).details[0];
    const time = "22\u00a0Oct\u00a02026\u00a012:03";
    expect(detail(90)).toBe(
      `Compared with the tax agency at ${time} · the box was 90\u00a0s ahead`,
    );
    expect(detail(-90)).toBe(
      `Compared with the tax agency at ${time} · the box was 90\u00a0s behind`,
    );
    expect(detail(61)).toBe(fill("box_status.clock.compared_ahead", { time, seconds: "61" }));
    expect(detail(-60)).toBe(fill("box_status.clock.compared", { time, seconds: "60" }));
    expect(detail(60)).toBe(fill("box_status.clock.compared", { time, seconds: "60" }));
    expect(detail(-61)).toBe(fill("box_status.clock.compared_behind", { time, seconds: "61" }));
    expect(detail(2)).toBe(fill("box_status.clock.compared", { time, seconds: "2" }));
    expect(detail(-2)).toBe(fill("box_status.clock.compared", { time, seconds: "2" }));
  });

  it("adds only the comparison to a quiet Clock row", () => {
    const { rows } = boxStatusRows(quietHealth(), []);
    expect(row(rows, "clock").state).toBe("ok");
    expect(row(rows, "clock").details).toEqual([compared()]);
  });
});

describe("spare copy row", () => {
  const spare = {
    peerNodeId: "spare",
    generation: "gen-1-main-20261114T120000Z",
    state: "following" as const,
    appliedTXID: "0000000000000002",
    uploadedTXID: "0000000000000002",
    lagMs: 0,
    lastAppliedAt: UPLOADED,
    clockAt: UPLOADED,
  };
  it("replaces the to-spare bucket with measured seconds, last applied without switch instructions", () => {
    const result = boxStatusRows(
      quietHealth({ stream: { state: "off", toSpare: true }, spare: { ...spare, lagMs: 2300 } }),
      [],
    );
    const copy = row(result.rows, "spare");
    expect(result.rows.some((r) => r.id === "bucket")).toBe(false);
    expect(copy.line).toBe("3\u00a0s behind");
    expect(copy.details).toContain("Last copy received · Today\u00a019:44");
    expect(copy.details).not.toContain("A switch first brings this spare's copy up to date.");
    expect(copy.screen).toBe("servers");
  });
  it("keeps rebuilding and unknown separate from a quiet caught-up copy", () => {
    expect(row(boxStatusRows(quietHealth({ spare }), []).rows, "spare").line).toBe("Up to date");
    expect(
      row(
        boxStatusRows(quietHealth({ spare: { ...spare, state: "rebuilding", lagMs: null } }), [])
          .rows,
        "spare",
      ).line,
    ).toBe("Rebuilding the copy");
    expect(
      row(
        boxStatusRows(quietHealth({ spare: { ...spare, state: "unknown", lagMs: null } }), []).rows,
        "spare",
      ).line,
    ).toBe("The box cannot tell how recent the copy is");
    expect(boxStatusRows(quietHealth({ spare: null }), []).rows.some((r) => r.id === "spare")).toBe(
      false,
    );
  });
  it("never calls a trailing applied position current even at zero observed delay, and moves to-spare alerts to its row", () => {
    const result = boxStatusRows(
      quietHealth({
        stream: { state: "off", toSpare: true },
        spare: { ...spare, appliedTXID: "0000000000000001" },
      }),
      [alert("backup.stream_behind", "backup")],
    );
    const copy = row(result.rows, "spare");
    expect(copy.line).not.toBe("Up to date");
    expect(copy.alerts).toHaveLength(1);
  });
  it("keeps an actual bucket copy row beside a paired spare", () => {
    const rows = boxStatusRows(quietHealth({ spare }), []).rows;
    expect(rows.some((r) => r.id === "bucket")).toBe(true);
    expect(rows.some((r) => r.id === "spare")).toBe(true);
  });
  it.each([
    [3000, "ok"],
    [60000, "ok"],
    [60001, "attention"],
  ] as const)("shows measured delay %d without an early amber warning", (lagMs, state) => {
    expect(
      row(boxStatusRows(quietHealth({ spare: { ...spare, lagMs } }), []).rows, "spare").state,
    ).toBe(state);
  });
  it("shows a newly observed pending copy without claiming zero seconds behind", () => {
    const copy = row(
      boxStatusRows(quietHealth({ spare: { ...spare, appliedTXID: "0000000000000001" } }), []).rows,
      "spare",
    );
    expect(copy.state).toBe("attention");
    expect(copy.line).toBe("Receiving the latest changes");
  });
});

describe("the Clock row while the start waits for its time", () => {
  const BOX_AT = "2026-10-22T19:45:00.000Z";
  const UNCONFIRMED = alert("clock.unconfirmed", "box", {
    severity: "error",
    params: { agreed: 1, hostSilent: false },
  });
  const waitingHealth = (
    hostAnswers: boolean,
    cause: "start" | "clock_jumped" | "future_date_refused" | "identity_change" = "start",
  ) =>
    quietHealth({
      clock: {
        ...quietHealth().clock,
        waiting: { boxAt: BOX_AT, agreed: 1, hostAnswers, cause },
      },
    });

  it("stops the row with what it waits for and the box's date and time, in place of the bell's sentence", () => {
    const { rows, other } = boxStatusRows(waitingHealth(true), [UNCONFIRMED]);
    expect(row(rows, "clock")).toMatchObject({
      state: "stopped",
      line: `Waiting for devices to connect and agree with the box's time (1 of 2 so far): no payments are taken. The box's clock says 22\u00a0Oct\u00a02026\u00a019:45.`,
      alerts: [],
    });
    expect(other).toBe(0);
  });

  it("says the clock jumped when that is why it waits, with its own silent-host sentence", () => {
    const line = `The box's clock jumped and it cannot check the time over the internet. Waiting for devices to connect and agree with the box's time (1 of 2 so far): no payments are taken. The box's clock says 22\u00a0Oct\u00a02026\u00a019:45.`;
    expect(row(boxStatusRows(waitingHealth(true, "clock_jumped"), []).rows, "clock")).toMatchObject(
      { state: "stopped", line },
    );
    expect(
      row(boxStatusRows(waitingHealth(false, "clock_jumped"), []).rows, "clock"),
    ).toMatchObject({
      state: "stopped",
      line: `${line} It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.`,
    });
  });

  it("says the tax agency refused a sale dated in the future, with no device count or every-start sentence", () => {
    const line = `The tax agency refused a sale as dated in the future: no payments are taken until the time is checked. The box's clock says 22\u00a0Oct\u00a02026\u00a019:45.`;
    expect(
      row(boxStatusRows(waitingHealth(true, "future_date_refused"), []).rows, "clock"),
    ).toMatchObject({ state: "stopped", line });
    expect(
      row(boxStatusRows(waitingHealth(false, "future_date_refused"), []).rows, "clock"),
    ).toMatchObject({
      state: "stopped",
      line: `${line} ${t("box_status.clock.waiting_host_silent_jumped")}`,
    });
  });

  it("says the tax agency refused a sale dated in the future in Spanish", () => {
    setLocale("es");
    expect(
      row(boxStatusRows(waitingHealth(false, "future_date_refused"), []).rows, "clock").line,
    ).toBe(
      `${es["box_status.clock.waiting_future_date"].replace("{boxAt}", "22\u00a0oct\u00a02026\u00a019:45")} ${es["box_status.clock.waiting_host_silent_jumped"]}`,
    );
  });

  it.each([
    [
      "en",
      `The new software producer needs a new fiscal installation, which opens once the box's time is confirmed: no payments are taken until then. The box's clock says 22\u00a0Oct\u00a02026\u00a019:45.`,
      "It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.",
    ],
    [
      "es",
      es["box_status.clock.waiting_identity_change"].replace(
        "{boxAt}",
        "22\u00a0oct\u00a02026\u00a019:45",
      ),
      es["box_status.clock.waiting_host_silent_jumped"],
    ],
  ])(
    "says a new fiscal installation opens once the time is confirmed, with no device count, in %s",
    (locale, line, silent) => {
      setLocale(locale);
      expect(
        row(boxStatusRows(waitingHealth(true, "identity_change"), [UNCONFIRMED]).rows, "clock"),
      ).toMatchObject({ state: "stopped", line, alerts: [] });
      expect(
        row(boxStatusRows(waitingHealth(false, "identity_change"), []).rows, "clock").line,
      ).toBe(`${line} ${silent}`);
    },
  );

  it.each([true, false])(
    "says what the bell says, not that the time is awaited, once the new fiscal installation is blocked (host answers: %s)",
    (hostAnswers) => {
      const blocked = alert("sif.identity_change_blocked", "box", { severity: "error" });
      const { rows, other } = boxStatusRows(waitingHealth(hostAnswers, "identity_change"), [
        alert("clock.sync_off", "box", { params: { reason: "off" } }),
        blocked,
      ]);
      expect(row(rows, "clock")).toMatchObject({
        state: "stopped",
        line: "The box could not open its new fiscal installation for the new software producer, so it is not taking payments. It keeps trying.",
      });
      expect(row(rows, "clock").alerts.map(({ code }) => code)).toEqual([
        "clock.sync_off",
        "sif.identity_change_blocked",
      ]);
      expect(row(rows, "disk")).toMatchObject({ state: "ok", alerts: [] });
      expect(other).toBe(0);
    },
  );

  it("tells the Sales row that payments wait, pointing at the Clock row", () => {
    expect(row(boxStatusRows(waitingHealth(true), []).rows, "sales")).toMatchObject({
      state: "stopped",
      line: "Payments wait until the box's time is confirmed: see the Clock row",
    });
  });

  it("says on the Sales row what the bell says while the new fiscal installation is blocked, to a person who can see the alert", () => {
    const blocked = alert("sif.identity_change_blocked", "box", { severity: "error" });
    const waiting = waitingHealth(true, "identity_change");
    const sales = (health: BoxHealth, alerts: AlertView[]) =>
      row(boxStatusRows(health, alerts).rows, "sales");
    expect(sales(waiting, [blocked])).toMatchObject({
      state: "stopped",
      line: "The box could not open its new fiscal installation for the new software producer, so it is not taking payments. It keeps trying.",
      alerts: [],
    });
    expect(sales(waiting, []).line).toBe(
      "Payments wait until the box's time is confirmed: see the Clock row",
    );
    expect(sales(quietHealth(), [blocked]).line).toBe(t("box_status.sales.ok"));
  });

  it("leaves the bell's sentence off the Clock row once the wait has ended", () => {
    const { rows, other } = boxStatusRows(quietHealth(), [UNCONFIRMED]);
    expect(row(rows, "clock")).toMatchObject({
      state: "ok",
      line: t("box_status.clock.ok"),
      alerts: [],
    });
    expect(other).toBe(0);
  });
});

// A running connection and a durable boot copy are independent outcomes.
it.each([
  ["running", "pending", "", "", "in progress", "waiting"],
  ["applied", "current", "", "", "running configuration", "up to date"],
  ["applied", "pending", "", "", "running configuration", "waiting"],
  ["applied", "failed", "", "io-failed", "running configuration", "could not be written"],
  ["applied", "absent", "", "", "running configuration", "password was unavailable"],
  ["refused", "current", "failed", "", "could not join", "up to date"],
  ["refused", "absent", "password-rejected", "", "may be wrong", "no Wi-Fi copy"],
] as const)(
  "distinguishes join %s and copy %s",
  (state, copy, reason, failure, connectionWords, copyWords) => {
    const result = networkOutcome({
      change: {
        kind: "join",
        ssidHex: "426172",
        state,
        reason: reason || null,
      },
      bootCopy: {
        state: copy,
        reason: copy === "absent" ? "password-unavailable" : null,
        failure: failure || null,
      },
    });
    expect(result).toContain("Bar");
    expect(result).toContain(connectionWords);
    expect(result).toContain(copyWords);
  },
);
it("does not call Forget durable until its boot copy is absent", () => {
  const result = networkOutcome({
    change: { kind: "forget", ssidHex: "426172", state: "applied", reason: null },
    bootCopy: { state: "current", reason: null, failure: null },
  });
  expect(result).toContain("removed from the running configuration");
  expect(result).toContain("up to date");
  expect(result).not.toContain("complete");
});

it.each([
  ["network-not-found", "absent", "cable-only", null, "not found", "cable-only"],
  ["timed-out", "absent", "enterprise", null, "timed out", "security cannot be copied"],
  [
    "failed",
    "failed",
    null,
    "publication-unverified",
    "could not join",
    "The written boot copy could not be verified.",
  ],
  ["failed", "failed", null, "path-unsafe", "could not join", "could not be verified for writing"],
] as const)(
  "names the refusal %s and boot-copy problem",
  (reason, state, copyReason, failure, actionWords, copyWords) => {
    const result = networkOutcome({
      change: { kind: "join", ssidHex: "426172", state: "refused", reason },
      bootCopy: { state, reason: copyReason, failure },
    });
    expect(result).toContain(actionWords);
    expect(result).toContain(copyWords);
  },
);
it("reports a refused Forget without claiming removal", () => {
  expect(
    networkOutcome({
      change: { kind: "forget", ssidHex: "426172", state: "refused", reason: "failed" },
      bootCopy: { state: "current", reason: null, failure: null },
    }),
  ).toContain("could not forget");
});
