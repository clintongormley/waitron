import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, incidents } from "@waitron/db";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { AppError } from "@waitron/shared";
import { CLOUD_ERROR_REPORTS_FILE, VENUE_FILE } from "@waitron/store";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type { CloudConnection } from "./cloud-client.js";
import { createStartReports } from "./start-reports.js";
import {
  cloudErrorReportsJob,
  createCloudErrorReports,
  errorReportExample,
} from "./cloud-error-reports.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
beforeEach(() => seedTaxpayer(suite.db));
const signal = () => new AbortController().signal;
const day = "2026-01-01";

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "waitron-error-reports-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, VENUE_FILE), "first file");
  let registration: string | undefined = "registration-one";
  const sendErrorReport = vi.fn<CloudConnection["sendErrorReport"]>(async () => {});
  return {
    dir,
    sendErrorReport,
    registration(next: string | undefined) {
      registration = next;
    },
    async replaceDatabaseFile() {
      const next = join(dir, "replacement");
      await writeFile(next, "replacement file");
      await rename(next, join(dir, VENUE_FILE));
    },
    reports: () =>
      createCloudErrorReports({
        db: suite.db,
        stateDir: dir,
        venueDir: dir,
        environment: "production",
        connection: { errorReportRegistration: async () => registration, sendErrorReport },
      }),
  };
}

async function copyIn(dir: string): Promise<unknown> {
  return JSON.parse(await readFile(join(dir, CLOUD_ERROR_REPORTS_FILE), "utf8")).enabled;
}

async function incident(minute: number, overrides: Partial<typeof incidents.$inferInsert> = {}) {
  const detectedAt = `${day}T00:${String(minute).padStart(2, "0")}:00.000Z`;
  await suite.db.insert(incidents).values({
    code: "storage.disk_full",
    source: "backup",
    releaseVersion: "1.10.0",
    detectedAt,
    acknowledgedAt: detectedAt,
    severity: "error",
    params: { guestName: "Private" },
    ...overrides,
  });
}

it("groups only eligible incidents after reporting is turned back on", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(false);
  await incident(0);
  expect(await sender.enabled()).toBe(false);
  await sender.run(signal());
  expect(f.sendErrorReport).not.toHaveBeenCalled();
  await sender.setEnabled(true);
  await incident(1);
  await incident(2);
  await incident(3, { releaseVersion: "1.11.0" });
  await incident(4, { severity: "warning" });
  await incident(5, { releaseVersion: null });
  await sender.run(signal());
  await sender.run(signal());
  await sender.run(signal());
  expect(f.sendErrorReport.mock.calls.map(([, , body]) => JSON.parse(body))).toEqual([
    {
      code: "storage.disk_full",
      source: "backup",
      version: "1.10.0",
      time: 1767225720000,
      count: 2,
      logs: [],
    },
    {
      code: "storage.disk_full",
      source: "backup",
      version: "1.11.0",
      time: 1767225780000,
      count: 1,
      logs: [],
    },
  ]);
});

it("keeps off before connection, after reconnect and on a replacement box", async () => {
  const f = await fixture();
  f.registration(undefined);
  const sender = f.reports();
  await incident(1);
  await sender.setEnabled(false);
  f.registration("first");
  await sender.run(signal());
  await incident(2);
  f.registration("second");
  await f.reports().run(signal());
  expect(f.sendErrorReport).not.toHaveBeenCalled();
  const replacement = await fixture();
  const restored = replacement.reports();
  expect(await restored.setEnabled(true, true)).toBe(false);
  await incident(3);
  await restored.run(signal());
  expect(replacement.sendErrorReport).not.toHaveBeenCalled();
});

it("does not resend errors from an off period when restored with reporting on", async () => {
  const sender = (await fixture()).reports();
  await sender.setEnabled(false);
  await incident(1);
  await sender.setEnabled(true);
  const replacement = await fixture();
  await replacement.reports().run(signal());
  expect(replacement.sendErrorReport).not.toHaveBeenCalled();
  await incident(2);
  await replacement.reports().run(signal());
  expect(replacement.sendErrorReport).toHaveBeenCalledOnce();
});

it("copies the choice when it changes and on the next pass where the copy differs", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.run(signal());
  expect(await copyIn(f.dir)).toBe(true);
  await sender.setEnabled(false);
  expect(await copyIn(f.dir)).toBe(false);
  await rm(join(f.dir, CLOUD_ERROR_REPORTS_FILE));
  await sender.run(signal());
  expect(await copyIn(f.dir)).toBe(false);
  await sender.setEnabled(true);
  expect(await copyIn(f.dir)).toBe(true);

  const file = join(f.dir, CLOUD_ERROR_REPORTS_FILE);
  const older = { ...JSON.parse(await readFile(file, "utf8")), enabled: undefined };
  await writeFile(file, JSON.stringify(older));
  await sender.run(signal());
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ ...older, enabled: true });
});

it("drops failed starts from before reports were turned off and on again", async () => {
  build("1.12.0");
  const { dir, reports } = await fixture();
  const now = () => new Date(Date.now() - 3_600_000);
  const starts = () => createStartReports({ stateDir: dir, baseEnv: {}, now });
  const running = starts();
  await running.noteFailure("storage.disk_full");
  await reports().setEnabled(true);
  expect(await running.sendWaiting()).toBe(true);
  await reports().setEnabled(false);
  await reports().setEnabled(true);
  expect([await running.sendWaiting(), await starts().sendWaiting()]).toEqual([false, false]);
  await running.noteFailure("storage.disk_full");
  expect(await running.sendWaiting()).toBe(true);
});

it("never copies a choice the database refused", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(false);
  await suite.db.execute(sql`
    create temp trigger refuse_choice before update on settings begin select raise(abort, 'no'); end
  `);
  onTestFinished(() => void suite.db.execute(sql`drop trigger refuse_choice`));
  await expect(sender.setEnabled(true)).rejects.toThrow();
  expect(await copyIn(f.dir)).toBe(false);
});

it("uses the restored choice over the box's own copy", async () => {
  const box = await fixture();
  await box.reports().setEnabled(true);
  expect(await copyIn(box.dir)).toBe(true);
  const other = (await fixture()).reports();
  await other.setEnabled(false);
  await box.replaceDatabaseFile();
  expect(await box.reports().enabled()).toBe(false);
  await incident(1);
  await box.reports().run(signal());
  expect(box.sendErrorReport).not.toHaveBeenCalled();
  expect(await copyIn(box.dir)).toBe(false);
  await other.setEnabled(true);
  await box.replaceDatabaseFile();
  expect(await box.reports().enabled()).toBe(true);
  await box.reports().run(signal());
  expect(box.sendErrorReport).not.toHaveBeenCalled();
});

it("carries excess occurrences into the next report", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  await suite.db.execute(sql`
    with recursive sequence(i) as (values (1) union all select i + 1 from sequence where i < 501)
    insert into incidents (id, source, code, severity, detected_at, acknowledged_at, release_version)
    select lower(hex(randomblob(16))), 'backup', 'storage.disk_full', 'error',
      '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '1.10.0'
    from sequence
  `);
  await sender.run(signal());
  await sender.run(signal());
  expect(f.sendErrorReport.mock.calls.map(([, , body]) => JSON.parse(body).count)).toEqual([
    500, 1,
  ]);
});

it("replays the exact report after a lost reply and restart", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  await incident(1);
  f.sendErrorReport.mockRejectedValueOnce(new AppError("cloud.unavailable", {}));
  await expect(sender.run(signal())).rejects.toMatchObject({ code: "cloud.unavailable" });
  await incident(2);
  const restarted = f.reports();
  await restarted.run(signal());
  await restarted.run(signal());
  expect(f.sendErrorReport.mock.calls).toHaveLength(3);
  expect(f.sendErrorReport.mock.calls[1]?.slice(0, 3)).toEqual(
    f.sendErrorReport.mock.calls[0]?.slice(0, 3),
  );
  expect(f.sendErrorReport.mock.calls[2]?.[1]).not.toBe(f.sendErrorReport.mock.calls[0]?.[1]);
  expect(JSON.parse(f.sendErrorReport.mock.calls[2]![2]).time).toBe(1767225720000);
});

it.each(["opt-out", "database replacement", "registration replacement", "revocation"])(
  "discards the old queue after %s",
  async (change) => {
    const f = await fixture();
    const sender = f.reports();
    await sender.setEnabled(true);
    await incident(1);
    f.sendErrorReport.mockRejectedValueOnce(new AppError("cloud.unavailable", {}));
    await expect(sender.run(signal())).rejects.toMatchObject({ code: "cloud.unavailable" });
    if (change === "opt-out") await sender.setEnabled(false);
    if (change === "database replacement") await f.replaceDatabaseFile();
    if (change === "registration replacement") f.registration("registration-two");
    if (change === "revocation") f.registration(undefined);
    await incident(2);
    const restarted = f.reports();
    await restarted.run(signal());
    if (change === "opt-out") {
      expect(await restarted.enabled()).toBe(false);
      await restarted.setEnabled(true);
    }
    if (change === "revocation") {
      f.registration("registration-two");
      await restarted.run(signal());
    }
    expect(await restarted.enabled()).toBe(true);
    expect(f.sendErrorReport).toHaveBeenCalledTimes(1);
    await incident(3);
    await restarted.run(signal());
    expect(f.sendErrorReport).toHaveBeenCalledTimes(2);
    expect(JSON.parse(f.sendErrorReport.mock.calls[1]![2]).time).toBe(1767225780000);
  },
);

it("turning reporting off cancels a send in progress", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  await incident(1);
  let reportStarted!: (request: AbortSignal) => void;
  const reached = new Promise<AbortSignal>((resolve) => {
    reportStarted = resolve;
  });
  let finishReply!: () => void;
  const reply = new Promise<void>((resolve) => {
    finishReply = resolve;
  });
  f.sendErrorReport.mockImplementationOnce(async (_registration, _id, _body, request) => {
    reportStarted(request!);
    await reply;
    request!.throwIfAborted();
  });
  const waiting = sender.run(signal());
  const request = await reached;
  try {
    await sender.setEnabled(false);
  } finally {
    finishReply();
  }
  expect(await waiting).toBe(false);
  expect(request.aborted).toBe(true);
});

it("holds incidents before the first registration by default", async () => {
  const f = await fixture();
  f.registration(undefined);
  const sender = f.reports();
  expect(await sender.enabled()).toBe(true);
  await incident(1);
  await sender.run(signal());
  expect(f.sendErrorReport).not.toHaveBeenCalled();
  f.registration("first-pairing");
  await sender.run(signal());
  expect(f.sendErrorReport.mock.calls[0]?.[0]).toBe("first-pairing");
  expect(JSON.parse(f.sendErrorReport.mock.calls[0]![2]).time).toBe(1767225660000);
});

it("moves past a permanent refusal", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  await incident(1);
  await incident(2, { code: "storage.disk_nearly_full" });
  f.sendErrorReport.mockRejectedValueOnce(new AppError("cloud.request_invalid", {}));
  await sender.run(signal());
  await sender.run(signal());
  expect(f.sendErrorReport.mock.calls.map(([, , body]) => JSON.parse(body).code)).toEqual([
    "storage.disk_full",
    "storage.disk_nearly_full",
  ]);
});

it("remembers the initial registration even before the first report", async () => {
  const f = await fixture();
  f.registration(undefined);
  const sender = f.reports();
  await sender.setEnabled(true);
  f.registration("first-pairing");
  await sender.run(signal());
  await incident(1);
  f.registration("replacement");
  await sender.run(signal());
  expect(f.sendErrorReport).not.toHaveBeenCalled();
});

it("skips an error it cannot report and sends the next one", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  await incident(1, { code: "Storage.Disk-Full" });
  await incident(2);
  expect(await sender.run(signal())).toBe(false);
  expect(await sender.run(signal())).toBe(true);
  expect(f.sendErrorReport.mock.calls.map(([, , body]) => JSON.parse(body).code)).toEqual([
    "storage.disk_full",
  ]);
});

it.each([
  ["not an object", "null"],
  ["not JSON", "{"],
])("treats a saved setting that is %s as switched off", async (_, contents) => {
  const f = await fixture();
  await mkdir(join(f.dir, "cloud"), { recursive: true });
  await writeFile(join(f.dir, CLOUD_ERROR_REPORTS_FILE), contents);
  const sender = f.reports();
  expect(await sender.enabled()).toBe(false);
  await incident(1);
  expect(await sender.run(signal())).toBe(false);
  expect(f.sendErrorReport).not.toHaveBeenCalled();
});

it("passes on a saved setting it cannot open as a file", async () => {
  const f = await fixture();
  await mkdir(join(f.dir, CLOUD_ERROR_REPORTS_FILE), { recursive: true });
  await expect(f.reports().enabled()).rejects.toMatchObject({ code: "EISDIR" });
});

it("keeps an earlier choice when asked only to set a starting value", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  expect(await sender.setEnabled(false, true)).toBe(true);
  expect(await sender.enabled()).toBe(true);
});

it("refuses to switch reporting on before the venue is set up", async () => {
  const f = await fixture();
  await suite.db.run(sql`delete from taxpayer`);
  await expect(f.reports().setEnabled(true)).rejects.toMatchObject({
    code: "cloud.not_configured",
  });
});

it("sends one report at a time and runs as a job that comes back sooner after a send", async () => {
  const f = await fixture();
  const sender = f.reports();
  const job = cloudErrorReportsJob(sender, () => true);
  expect(job.applies()).toBe(true);
  await sender.setEnabled(true);
  expect(await job.pass({ now: new Date(), signal: signal() })).toEqual({ nextDueAt: null });

  await incident(1);
  let finish!: () => void;
  f.sendErrorReport.mockImplementationOnce(
    () => new Promise<void>((resolve) => (finish = resolve)),
  );
  const before = Date.now();
  const passing = job.pass({ now: new Date(), signal: signal() });
  await vi.waitFor(() => expect(f.sendErrorReport).toHaveBeenCalledOnce());
  expect(await sender.run(signal())).toBe(false);
  finish();
  const { nextDueAt } = await passing;
  const after = Date.now();
  expect(nextDueAt!.getTime()).toBeGreaterThanOrEqual(before + 10_000);
  expect(nextDueAt!.getTime()).toBeLessThanOrEqual(after + 10_000);
  expect(f.sendErrorReport).toHaveBeenCalledOnce();
});

it("sends nothing and prepares no report when the pass is already cancelled", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  await incident(1);
  const aborted = new AbortController();
  aborted.abort();
  expect(await sender.run(aborted.signal)).toBe(false);
  expect(f.sendErrorReport).not.toHaveBeenCalled();
  const saved = JSON.parse(await readFile(join(f.dir, CLOUD_ERROR_REPORTS_FILE), "utf8"));
  expect(saved.pending).toBeUndefined();
  expect(await sender.run(signal())).toBe(true);
  expect(f.sendErrorReport).toHaveBeenCalledOnce();
});

it("shows an example with the same keys and value types as a report it sends", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  await incident(1);
  await sender.run(signal());
  const sent = JSON.parse(f.sendErrorReport.mock.calls[0]![2]) as Record<string, unknown>;
  const now = new Date("2026-03-04T05:06:07.000Z");
  const example = JSON.parse(errorReportExample(now, "1.10.0")!) as Record<string, unknown>;
  expect(Object.keys(example)).toEqual(Object.keys(sent));
  expect(Object.values(example).map((value) => typeof value)).toEqual(
    Object.values(sent).map((value) => typeof value),
  );
  expect(example).toEqual({
    code: "route.dish_not_sent",
    source: "device",
    version: "1.10.0",
    time: now.getTime(),
    count: 2,
    logs: [],
  });
});

it("shows no example on a build that is not a release", () => {
  expect(errorReportExample(new Date(), null)).toBeUndefined();
  expect(errorReportExample(new Date())).toBeUndefined();
  try {
    vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.12.0" });
    expect(JSON.parse(errorReportExample(new Date())!).version).toBe("1.12.0");
    vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.12.0-rc.1" });
    expect(errorReportExample(new Date())).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("credits the manager and keeps the cutoff if switching off fails", async () => {
  const f = await fixture();
  const sender = f.reports();
  const [actor] = await seedPersons(suite.db, {
    displayName: "Manager",
    role: "manager",
    pinHash: "hash",
  });
  await sender.setEnabled(true, false, actor.id);
  expect(
    suite.db.get(sql`select updated_by from settings where module='cloud_error_reports'`),
  ).toEqual({ updated_by: actor.id });
  await incident(1);
  await suite.db.run(
    sql`create trigger block_setting before update on settings begin select raise(abort,'boom'); end`,
  );
  onTestFinished(() => void suite.db.run(sql`drop trigger block_setting`));
  await expect(sender.setEnabled(false)).rejects.toThrow();
  await sender.run(signal());
  expect(f.sendErrorReport).toHaveBeenCalledOnce();
});

const code = "fiscal.unreadable_reply.submit.refexterna_is_required";
const build = (version: string) => vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version });
afterEach(() => void vi.unstubAllGlobals());

it("sends a waiting code once after a restart, with the example's fields", async () => {
  build("1.12.0");
  const f = await fixture();
  await f.reports().setEnabled(true);
  const before = Date.now();
  await f.reports().queue(code);
  await incident(1);
  const sender = f.reports();
  f.sendErrorReport.mockRejectedValueOnce(new AppError("cloud.unavailable", {}));
  await expect(sender.run(signal())).rejects.toMatchObject({ code: "cloud.unavailable" });
  while (await sender.run(signal()));
  const [lost, again, next, ...more] = f.sendErrorReport.mock.calls;
  expect(again!.slice(0, 3)).toEqual(lost!.slice(0, 3));
  const { time, ...sent } = JSON.parse(lost![2]) as Record<string, unknown>;
  expect(sent).toEqual({ code, source: "fiscal_filing", version: "1.12.0", count: 1, logs: [] });
  expect(time).toBeGreaterThanOrEqual(before);
  expect(time).toBeLessThanOrEqual(Date.now());
  expect(JSON.parse(next![2]).code).toBe("storage.disk_full");
  expect(more).toEqual([]);
});

it.each(["opt-out", "database", "registration", "not a release"])(
  "drops the codes found before a change, and keeps the next: %s",
  async (change) => {
    const f = await fixture();
    const sender = f.reports();
    build("1.12.0");
    await sender.setEnabled(false);
    await sender.queue(code);
    await sender.setEnabled(true);
    await incident(1);
    await sender.run(signal()); // binds the list to the registration
    if (change === "not a release") build("1.12.0-rc.1");
    await sender.queue(code);
    build("1.12.0");
    if (change === "opt-out") await sender.setEnabled(false);
    if (change === "database") await f.replaceDatabaseFile();
    if (change === "registration") f.registration("registration-two");
    await sender.setEnabled(true);
    await sender.queue("fiscal.unreadable_reply.list.html_page");
    while (await sender.run(signal()));
    expect(f.sendErrorReport.mock.calls.map(([, , body]) => JSON.parse(body).code)).toEqual([
      "storage.disk_full",
      "fiscal.unreadable_reply.list.html_page",
    ]);
  },
);

it.each([
  [["registration-one"]],
  [["registration-one", undefined]],
  [[undefined, "registration-one"]],
])(
  "never sends the next registration a code queued under %j, though nothing ran in between",
  async (earlier) => {
    const f = await fixture();
    build("1.12.0");
    f.registration(undefined);
    const sender = f.reports();
    await sender.setEnabled(true);
    for (const registration of earlier) {
      f.registration(registration);
      await sender.queue(code);
    }
    f.registration("registration-two");
    await sender.queue("fiscal.unreadable_reply.list.html_page");
    while (await sender.run(signal()));
    expect(f.sendErrorReport.mock.calls.map(([to, , body]) => [to, JSON.parse(body).code])).toEqual(
      [["registration-two", "fiscal.unreadable_reply.list.html_page"]],
    );
  },
);

it("sends the first registration a code queued before it", async () => {
  build("1.12.0");
  const f = await fixture();
  f.registration(undefined);
  const sender = f.reports();
  await sender.setEnabled(true);
  await sender.queue(code);
  expect(await sender.run(signal())).toBe(false);
  f.registration("registration-one");
  while (await sender.run(signal()));
  expect(f.sendErrorReport.mock.calls.map(([to, , body]) => [to, JSON.parse(body).code])).toEqual([
    ["registration-one", code],
  ]);
});

it.each(["no choice saved", "a restored choice"])(
  "sends a code found before the box has a list of its own: %s",
  async (choice) => {
    build("1.12.0");
    const f = await fixture();
    if (choice === "a restored choice") {
      await f.reports().setEnabled(true);
      await rm(join(f.dir, CLOUD_ERROR_REPORTS_FILE));
      await incident(1); // may be from before an opt-out
    }
    const sender = f.reports();
    await sender.queue(code);
    while (await sender.run(signal()));
    expect(f.sendErrorReport.mock.calls.map(([, , body]) => JSON.parse(body).code)).toEqual([code]);
  },
);

it("sends a code queued twice only once for each version", async () => {
  const f = await fixture();
  const sender = f.reports();
  await sender.setEnabled(true);
  for (const version of ["1.12.0", "1.12.0", "1.13.0"]) {
    build(version);
    await sender.queue(code);
  }
  while (await sender.run(signal()));
  const sent = f.sendErrorReport.mock.calls.map(([, , body]) => JSON.parse(body));
  expect(sent).toMatchObject(["1.12.0", "1.13.0"].map((version) => ({ code, version })));
});
