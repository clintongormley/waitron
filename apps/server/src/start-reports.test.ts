import { execFile } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import type { Hono } from "hono";
import {
  CLOUD_CONNECTION_FILE,
  CLOUD_ERROR_REPORTS_FILE,
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  START_REPORTS_FILE,
} from "@waitron/store";
import { AppError } from "@waitron/shared";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { bundle } from "../../../scripts/bundle-node.mjs";
import { applyUpgrade } from "../../../scripts/box/upgrades/transaction.mjs";
import { loadBoxEnv } from "./box-env.js";
import { createCloudConnection } from "./cloud-client.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { runEntry } from "./node-entry.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { createStartReports } from "./start-reports.js";

const hour = 3_600_000;
const build = (version: string) => vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version });
beforeEach(() => build("1.10.0"));
afterEach(() => vi.unstubAllGlobals());

type Box = Awaited<ReturnType<typeof box>>;
async function box() {
  const received: { id: unknown; body: string }[] = [];
  const reply = { status: 200, body: '{"accepted":true}', before: async () => {} };
  const cloud = await installationFixture(undefined, {
    remoteAccess: () => ({ state: "ready", configuration: {} }),
    errorReport: async (claims, _saved, _request, response) => {
      received.push({ id: claims[4], body: String(claims[7]) });
      await reply.before();
      if (reply.status === 0) return void response.destroy();
      response.writeHead(reply.status).end(reply.body);
    },
  });
  onTestFinished(() => cloud.close());
  const { stateDir, origin } = cloud.options;
  const clock = { now: Date.now() };
  const at = (name: string) => join(stateDir, name);
  const choose = (choice: object) =>
    writeFile(at(CLOUD_ERROR_REPORTS_FILE), JSON.stringify(choice));
  await choose({ enabled: true });
  const baseEnv = { WAITRON_ENV: "dev", WAITRON_CLOUD_ORIGIN: origin };
  const restart = () => createStartReports({ stateDir, baseEnv, now: () => new Date(clock.now) });
  return {
    ...{ cloud, baseEnv, received, reply, clock, at, choose, restart, reports: restart() },
    bodies: () => received.map(({ body }) => JSON.parse(body)),
    connection: async () => JSON.parse(await readFile(at(CLOUD_CONNECTION_FILE), "utf8")),
  };
}
const send = (reports: Box["reports"]) => reports.sendWaiting({ timeoutMs: 5_000 });
const full = "storage.disk_full";

it("reports a failed start with six fields and none of the error's text", async () => {
  const b = await box();
  await b.reports.noteFailure("unknown", new Error("Ana Smith <ana@example.com> at table 4"));
  expect(await send(b.reports)).toBe(false);
  const report = { source: "start", version: "1.10.0", time: b.clock.now, count: 1, logs: [] };
  expect(b.bodies()).toEqual([{ code: "server.start_failed", ...report }]);
  await b.reports.noteFailure("storage.disk_full", new AppError("storage.disk_full", {}));
  await send(b.reports);
  expect(b.bodies()[1]).toEqual({ code: "storage.disk_full", ...report });
  const kept = await readFile(b.at(START_REPORTS_FILE), "utf8");
  expect(kept + JSON.stringify(b.received)).not.toMatch(/ana|smith/i);
});

it("adds failures together while there is no internet", async () => {
  const b = await box();
  const offline = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
  for (let failure = 0; failure < 3; failure++) {
    b.clock.now += 1000;
    const reports = b.restart();
    await reports.noteFailure(full);
    expect(await send(reports)).toBe(true);
  }
  offline.mockRestore();
  expect(await send(b.restart())).toBe(false);
  expect(b.bodies()).toMatchObject([{ count: 3, time: b.clock.now }]);
});

it("reports one fault at most once in 24 hours, and another version at once", async () => {
  const b = await box();
  const start = b.clock.now;
  for (let failure = 0; failure < 48; failure++) {
    b.clock.now = start + (failure * hour) / 12;
    const reports = b.restart();
    await reports.noteFailure(full);
    await send(reports);
  }
  expect(b.bodies().map(({ count }) => count)).toEqual([1]);
  b.clock.now = start + 24 * hour - 1;
  expect(await send(b.reports)).toBe(true);
  expect(b.received).toHaveLength(1);
  b.clock.now = start + 24 * hour;
  expect(await send(b.reports)).toBe(false);
  expect(b.bodies().map(({ count }) => count)).toEqual([1, 47]);
  build("1.11.0");
  await b.reports.noteFailure(full);
  await send(b.reports);
  expect(b.bodies()[2]).toMatchObject({ version: "1.11.0", count: 1 });
});

it("repeats the same number and text until Cloud answers", async () => {
  const b = await box();
  b.reply.status = 0;
  await b.reports.noteFailure(full);
  expect(await send(b.reports)).toBe(true);
  b.reply.status = 200;
  b.clock.now += hour;
  const next = b.restart();
  await next.noteFailure(full);
  expect(await send(next)).toBe(true);
  expect(b.received).toHaveLength(2);
  expect(b.received[1]).toEqual(b.received[0]);
  b.clock.now += 24 * hour;
  await send(next);
  expect(b.bodies()[2]).toMatchObject({ count: 1 });
  expect(b.received[2]!.id).not.toBe(b.received[0]!.id);
});

it.each<[string, (b: Box) => Promise<unknown>]>([
  ["is not known", (b) => b.choose({ cursor: null })],
  ["was never written", (b) => rm(b.at(CLOUD_ERROR_REPORTS_FILE))],
  ["cannot be read", (b) => writeFile(b.at(CLOUD_ERROR_REPORTS_FILE), "{")],
  ["is on, but the box is not connected", (b) => rm(b.at(CLOUD_CONNECTION_FILE))],
])("sends nothing and keeps the failure while the choice %s", async (_name, arrange) => {
  const b = await box();
  const connection = await readFile(b.at(CLOUD_CONNECTION_FILE));
  await arrange(b);
  await b.reports.noteFailure(full);
  expect(await send(b.reports)).toBe(true);
  expect(await b.reports.acceptedFor(full)).toBe(false);
  expect(b.received).toEqual([]);
  await b.choose({ enabled: true });
  await writeFile(b.at(CLOUD_CONNECTION_FILE), connection, { mode: 0o600 });
  await send(b.reports);
  expect(b.received).toHaveLength(1);
});

it("deletes what waits once the choice is off, and notes nothing", async () => {
  const b = await box();
  await b.reports.noteFailure(full);
  await b.choose({ enabled: false });
  expect(await send(b.reports)).toBe(false);
  await b.reports.noteFailure(full);
  await expect(readFile(b.at(START_REPORTS_FILE))).rejects.toMatchObject({ code: "ENOENT" });
  await b.choose({ enabled: true });
  expect(await send(b.reports)).toBe(false);
  expect(b.received).toEqual([]);
});

it("notes nothing for a version that is not a released one", async () => {
  const b = await box();
  build("1.10.0-rc.1");
  await b.reports.noteFailure(full);
  expect(await send(b.reports)).toBe(false);
  expect(b.received).toEqual([]);
});

it.each(["", "{", "null", "[]", '{"faults":7}', '{"faults":[null,{"code":7},{"sending":{}}]}'])(
  "starts again from a damaged file: %s",
  async (text) => {
    const b = await box();
    await writeFile(b.at(START_REPORTS_FILE), text);
    expect(await b.reports.acceptedFor(full)).toBe(false);
    await b.reports.noteFailure(full);
    expect(await send(b.reports)).toBe(false);
    expect(b.bodies()).toMatchObject([{ code: full, count: 1 }]);
  },
);

it("reports from memory when the file cannot be written", async () => {
  const b = await box();
  await mkdir(b.at(START_REPORTS_FILE));
  await b.reports.noteFailure(full);
  expect(await send(b.reports)).toBe(false);
  expect(b.received).toHaveLength(1);
  expect(await b.reports.acceptedFor(full)).toBe(true);
});

it("says a report was accepted only for the latest failure since the box ran properly", async () => {
  const b = await box();
  await b.reports.noteFailure("unknown", new Error("x"));
  b.reply.status = 503;
  await send(b.reports);
  expect(await b.reports.acceptedFor("unknown")).toBe(false);
  b.reply.status = 200;
  await send(b.reports);
  expect(await b.restart().acceptedFor("unknown")).toBe(true);
  expect(await b.reports.acceptedFor(full)).toBe(false);
  await b.reports.noteFailure("unknown", new Error("x"));
  expect(await b.reports.acceptedFor("unknown")).toBe(true);
  await b.reports.ranProperly();
  expect(await b.restart().acceptedFor("unknown")).toBe(false);
  await b.reports.noteFailure("unknown", new Error("x"));
  expect(await b.reports.acceptedFor("unknown")).toBe(false);
});

it("drops a report Cloud calls invalid without saying it was accepted", async () => {
  const b = await box();
  Object.assign(b.reply, { status: 400, body: '{"error":"invalid_input"}' });
  await b.reports.noteFailure(full);
  expect(await send(b.reports)).toBe(false);
  expect(await b.reports.acceptedFor(full)).toBe(false);
});

it("gives up at its time limit", async () => {
  const b = await box();
  let release = () => {};
  b.reply.before = () => new Promise<void>((resolve) => (release = resolve));
  await b.reports.noteFailure(full);
  const began = performance.now();
  expect(await b.reports.sendWaiting({ timeoutMs: 200 })).toBe(true);
  expect(performance.now() - began).toBeLessThan(3_000);
  release();
});

describe("while the box's Cloud lease has run out", () => {
  async function expired() {
    const b = await box();
    await b.cloud.client.refresh();
    const saved = await b.connection();
    delete saved.lifecycle.lease;
    return {
      ...b,
      save: (more: object) =>
        writeFile(b.at(CLOUD_CONNECTION_FILE), JSON.stringify({ ...saved, ...more })),
    };
  }

  it("renews it to send the report", async () => {
    const b = await expired();
    await b.save({});
    await b.reports.noteFailure(full);
    expect(await send(b.reports)).toBe(false);
    expect(b.received).toHaveLength(1);
  });

  it("leaves Cloud's takeover message for the next start", async () => {
    const b = await expired();
    await b.save({});
    b.cloud.revoke("signed-chart");
    await b.reports.noteFailure(full);
    expect(await send(b.reports)).toBe(true);
    const heard: unknown[] = [];
    const started = createCloudConnection({
      ...b.cloud.options,
      onEmergencyChart: async (chart) => heard.push(chart) > 0,
    });
    await started.refresh();
    expect(heard).toEqual(["signed-chart"]);
  });

  it("neither withdraws nor renews the spare's permission to take over", async () => {
    const b = await expired();
    const key = (format: "base64" | "base64url") =>
      generateKeyPairSync("ed25519")
        .publicKey.export({ format: "der", type: "spki" })
        .toString(format);
    const emergencySpare = {
      ...{ sourceNodeId: randomUUID(), nodeId: randomUUID() },
      ...{ localPublicKey: key("base64"), cloudPublicKey: key("base64url") },
      tunnelPublicKey: randomBytes(32).toString("base64"),
    };
    await b.save({ remoteAccessEnabled: true, emergencySpare });
    const before = b.cloud.requests.length;
    await b.reports.noteFailure(full);
    expect(await send(b.reports)).toBe(true);
    expect(b.cloud.requests).toHaveLength(before);
    expect((await b.connection()).emergencySpare).toEqual(emergencySpare);
  });
});

it("names only our own function from a built bundle", async () => {
  const dir = await mkdtemp(join(tmpdir(), "waitron-start-reports-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const outfile = join(await realpath(dir), "bundle.mjs");
  bundle([{ entry: "test/start-reports-bundle-entry.ts", outfile }], { writeNotices: () => {} });
  const { stdout } = await promisify(execFile)(process.execPath, [outfile, "anaGarcia"]);
  expect(JSON.parse(stdout)).toEqual([
    "server.start_failed.open_the_till",
    "server.start_failed.connect_http_reader",
    "server.start_failed.read_floor_plan",
    "server.start_failed.call_guest",
    "server.start_failed.open_the_till",
    "server.start_failed",
  ]);
});

describe("the program that starts Waitron", () => {
  const minute = 60_000;
  const boom = () => Promise.reject(new Error("Ana Smith"));
  const hang = () => new Promise<never>(() => {});
  const offline = () => {
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    onTestFinished(() => spy.mockRestore());
    return () => spy.mockRestore();
  };
  async function entryBox() {
    const b = await box();
    const { stateDir } = b.cloud.options;
    const venueDir = join(stateDir, "venue");
    await mkdir(venueDir);
    const stayedUp: (() => void)[] = [];
    const start = (startServer: EntryDeps["startServer"], over: Partial<EntryDeps> = {}) =>
      runEntry({
        args: [],
        baseEnv: b.baseEnv,
        ...{ stateDir, venueDir, loadBoxEnv, readRecoveryState, writeRecoveryState, startServer },
        serveRecovery: async () => {},
        serveStartClockWaiting: async () => ({ close: async () => {} }),
        installShutdownHandlers: () => {},
        scheduleStayedUp: (_ms, onStayedUp) => stayedUp.push(onStayedUp),
        log: () => {},
        exit: () => {},
        spareBytes: 0,
        ...over,
      });
    const waiting = () =>
      readFile(b.at(START_REPORTS_FILE), "utf8").then(
        (text) => JSON.parse(text).faults,
        () => [],
      );
    return { ...b, stateDir, venueDir, start, stayedUp, waiting };
  }
  const serves = async () => ({ close: async () => {} });

  it("reports an unreadable database before the box restarts", async () => {
    const b = await entryBox();
    await writeFile(join(b.venueDir, "venue.db"), "not a database".repeat(400));
    const time = Date.now();
    await expect(b.start(serves)).rejects.toThrow();
    expect(b.bodies()).toEqual([
      {
        ...{ source: "start", code: "server.start_failed", version: "1.10.0" },
        ...{ time: expect.any(Number), count: 1, logs: [] },
      },
    ]);
    expect(b.bodies()[0].time).toBeGreaterThanOrEqual(time);
  });

  it("sends three failures as one report from the page, once there is internet", async () => {
    const b = await entryBox();
    const online = offline();
    for (let failure = 0; failure < 3; failure++) await expect(b.start(boom)).rejects.toThrow();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const page = vi.fn(async () => {});
    await b.start(boom, { serveRecovery: page });
    expect(page).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
    online();
    await vi.advanceTimersByTimeAsync(minute);
    await vi.waitFor(() => expect(b.bodies()).toMatchObject([{ count: 3 }]));
  });

  it("sends what waits after a start that stays up", async () => {
    const b = await entryBox();
    const online = offline();
    await expect(b.start(boom)).rejects.toThrow();
    online();
    await b.start(serves);
    expect(b.received).toEqual([]);
    b.stayedUp[0]!();
    await vi.waitFor(() => expect(b.bodies()).toMatchObject([{ count: 1 }]));
    expect(await b.restart().acceptedFor("unknown")).toBe(false);
  });

  it("reports starts that hung only when the page comes up", async () => {
    const b = await entryBox();
    for (let failure = 1; failure <= 3; failure++) {
      void b.start(hang);
      await vi.waitFor(async () =>
        expect((await readRecoveryState(b.stateDir)).failures).toBe(failure),
      );
    }
    expect([await b.waiting(), b.received]).toEqual([[], []]);
    await b.start(hang);
    await vi.waitFor(() => expect(b.bodies()).toMatchObject([{ code: "server.boot_incomplete" }]));
  });

  it("reports a refused start and a full disk while their page is up", async () => {
    const b = await entryBox();
    await b.start(serves, {
      statfs: async () => ({ bavail: 0, frsize: 4096 }),
      writeRecoveryState: () => Promise.reject(Object.assign(new Error("x"), { code: "ENOSPC" })),
    });
    await vi.waitFor(() => expect(b.bodies()).toMatchObject([{ code: full }]));
    await writeFile(b.at(ENVIRONMENT_RECOVERY_MOVE_FILE), "{");
    await b.start(serves);
    const refused = { code: "setup.environment_move_unfinished" };
    await vi.waitFor(() => expect(b.bodies()).toMatchObject([{ code: full }, refused]));
  });

  const noSpace = async () => ({ bavail: 0, frsize: 4096 });
  const unwritable = () => Promise.reject(Object.assign(new Error("x"), { code: "ENOSPC" }));
  const diskFull = { statfs: noSpace, writeRecoveryState: unwritable };
  const sentence = /<p>[^<]+<\/p>\n<p>A report has been sent to Waitron\.<\/p>\n<p>/;
  async function openPage(b: Awaited<ReturnType<typeof entryBox>>, over: Partial<EntryDeps> = {}) {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    let app!: Hono;
    await b.start(boom, { ...over, serveRecovery: async (served) => void (app = served) });
    return async (language = "en") =>
      (await app.request("/", { headers: { "accept-language": language } })).text();
  }

  it.each([
    ["failed starts", 3, {}, false],
    ["a full disk", 0, diskFull, false],
    ["a refused start", 0, {}, true],
  ])("says on the page for %s that a report was sent", async (_name, failures, over, refused) => {
    const b = await entryBox();
    b.reply.status = 503;
    for (let n = 0; n < failures; n++) await expect(b.start(boom)).rejects.toThrow();
    if (refused) await writeFile(b.at(ENVIRONMENT_RECOVERY_MOVE_FILE), "{");
    const page = await openPage(b, over);
    await vi.waitFor(() => expect(b.received).toHaveLength(failures + 1));
    expect(await page()).not.toContain("A report has been sent");
    b.reply.status = 200;
    await vi.advanceTimersByTimeAsync(minute);
    await vi.waitFor(async () => expect(await page()).toMatch(sentence));
    expect(await page("es")).toContain("<p>Se ha enviado un informe a Waitron.</p>");
    await b.choose({ enabled: false });
    expect(await page()).not.toContain("A report has been sent");
  });

  it("does not say so for another failure, nor keep its page waiting for Cloud", async () => {
    const b = await entryBox();
    const accepted = await openPage(b, diskFull);
    await vi.waitFor(async () => expect(await accepted()).toMatch(sentence));
    let release = () => {};
    b.reply.before = () => new Promise<void>((resolve) => (release = resolve));
    await writeFile(b.at(ENVIRONMENT_RECOVERY_MOVE_FILE), "{");
    const page = await openPage(b);
    await vi.waitFor(() => expect(b.received).toHaveLength(2));
    const began = performance.now();
    expect(await page()).not.toContain("A report has been sent");
    expect(performance.now() - began).toBeLessThan(2_000);
    release();
  });

  it("counts neither a wait for the clock nor a folder in use", async () => {
    const b = await entryBox();
    await expect(
      b.start(() => Promise.reject(new AppError("provisioning.database_in_use", { database: "" }))),
    ).rejects.toThrow();
    const page = vi.fn(async () => ({ close: async () => {} }));
    void b.start(serves, {
      runStagedRestore: () =>
        Promise.reject(new AppError("sif.allocation_invalid", { reason: "second_clock_missing" })),
      serveStartClockWaiting: page,
      timeServiceSynchronised: async () => false,
    });
    await vi.waitFor(() => expect(page).toHaveBeenCalled());
    expect([await b.waiting(), b.received]).toEqual([[], []]);
  });

  it("restarts after five seconds when Cloud does not answer", async () => {
    const b = await entryBox();
    let release = () => {};
    b.reply.before = () => new Promise<void>((resolve) => (release = resolve));
    const began = performance.now();
    await expect(b.start(boom)).rejects.toThrow("Ana Smith");
    expect(performance.now() - began).toBeLessThan(7_000);
    release();
  }, 20_000);

  it.each([
    ["stops with an error", boom, "server.start_failed"],
    ["hangs", hang, "server.boot_incomplete"],
  ])("reports a new version that %s after the box goes back", async (_name, failing, code) => {
    const b = await entryBox();
    for (const file of ["venue.db", "node.db"]) {
      const db = new DatabaseSync(join(b.venueDir, file));
      db.exec("create table t (a)");
      db.close();
    }
    const root = await mkdtemp(join(tmpdir(), "waitron-start-reports-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const online = offline();
    const nothing = async () => {};
    const result = await applyUpgrade({
      directory: join(root, "attempt"),
      paths: [b.stateDir],
      mode: "automatic",
      versions: undefined,
      resultPath: undefined,
      host: {
        ...{ stop: nothing, halt: nothing, installCandidate: nothing, cleanup: nothing },
        prepareImages: async () => ({
          ...{ old: { app: "old" }, candidate: { app: "new" }, unhealthyBefore: [] },
        }),
        checkCandidate: async () => [{ name: "sale", ok: true }],
        open: async () => {
          build("1.11.0");
          void b.start(failing).catch(() => {});
          await vi.waitFor(async () =>
            expect(await readFile(b.at(START_REPORTS_FILE), "utf8")).toContain("1.11.0"),
          );
          return ["stopped"];
        },
        start: async () => {
          online();
          build("1.10.0");
          await b.start(serves);
        },
      },
    });
    expect(result).toMatchObject({ target: "old", restored: true });
    b.stayedUp[0]!();
    await vi.waitFor(() => expect(b.bodies()).toMatchObject([{ code, version: "1.11.0" }]));
  });
});
