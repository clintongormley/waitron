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
import type { VenueHolder } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { bundle } from "../../../scripts/bundle-node.mjs";
import { applyUpgrade } from "../../../scripts/box/upgrades/transaction.mjs";
import { loadBoxEnv } from "./box-env.js";
import { createCloudConnection } from "./cloud-client.js";
import * as atomic from "./fs-atomic.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { runEntry } from "./node-entry.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { createStartReports } from "./start-reports.js";
import { PLANTED_SECRETS } from "./testing/planted-secrets.js";

const hour = 3_600_000;
/** For each `vi.waitFor` on what a start does in the background. */
const patiently = { timeout: 10_000 };
const realSetTimeout = setTimeout;
const build = (version: string) => vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version });
beforeEach(() => build("1.10.0"));
afterEach(() => vi.unstubAllGlobals());

type Box = Awaited<ReturnType<typeof box>>;
async function box() {
  const received: { id: unknown; body: string }[] = [];
  let arrived = () => {};
  const reply = { status: 200, body: '{"accepted":true}', before: async () => {} };
  const cloud = await installationFixture(undefined, {
    remoteAccess: () => ({ state: "ready", configuration: {} }),
    errorReport: async (claims, _saved, _request, response) => {
      received.push({ id: claims[4], body: String(claims[7]) });
      arrived();
      await reply.before();
      if (reply.status === 0) return void response.destroy();
      response.writeHead(reply.status).end(reply.body);
    },
  });
  onTestFinished(cloud.close);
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
    /**
     * Waits until Cloud has received `count` reports, or for a minute, after which the caller's
     * check shows what is missing.
     */
    reported: async (count: number) => {
      let waiting = true;
      const limit = realSetTimeout(() => ((waiting = false), arrived()), 60_000);
      while (waiting && received.length < count)
        await new Promise<void>((resolve) => (arrived = resolve));
      clearTimeout(limit);
    },
    bodies: () => received.map(({ body }) => JSON.parse(body)),
    connection: async () => JSON.parse(await readFile(at(CLOUD_CONNECTION_FILE), "utf8")),
  };
}
const send = (reports: Box["reports"]) => reports.sendWaiting();
const full = "storage.disk_full";
const hung = "server.boot_incomplete";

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
  const unreadable = { get: () => JSON.parse("{") };
  await b.reports.noteFailure("unknown", Object.defineProperty(new Error(), "stack", unreadable));
  expect(await b.reports.acceptedFor("unknown")).toBe(true);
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
  expect([await send(b.reports), b.received.length]).toEqual([true, 1]);
  b.clock.now = start + 24 * hour;
  expect(await send(b.reports)).toBe(false);
  expect(b.bodies()).toMatchObject([{ count: 1 }, { count: 47, time: start + (47 * hour) / 12 }]);
  build("1.11.0");
  await b.reports.noteFailure(full);
  await send(b.reports);
  expect(b.bodies()[2]).toMatchObject({ version: "1.11.0", count: 1 });
  b.clock.now += 24 * hour;
  await b.reports.ranProperly();
  expect(JSON.parse(await readFile(b.at(START_REPORTS_FILE), "utf8"))).toEqual({ faults: [] });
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

it("notes nothing for a build not released, and deletes what waits once the choice is off", async () => {
  const b = await box();
  await b.reports.noteFailure(full);
  build("1.10.0-rc.1");
  await b.reports.noteFailure("setup.environment_move_unfinished");
  build("1.10.0");
  expect(await readFile(b.at(START_REPORTS_FILE), "utf8")).not.toContain("setup");
  await b.choose({ enabled: false });
  expect(await send(b.reports)).toBe(false);
  await b.reports.noteFailure(full);
  await expect(readFile(b.at(START_REPORTS_FILE))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await b.reports.detailsFor(full)).toEqual({ code: full, unsent: true });
  await b.choose({ enabled: true });
  expect(await send(b.reports)).toBe(false);
  expect(b.received).toEqual([]);
});

it("counts hung starts once each, apart from the starts that failed", async () => {
  const b = await box();
  await b.restart().noteStarting();
  const failed = b.restart();
  await failed.noteStarting();
  for (let failure = 0; failure < 2; failure++) await failed.noteFailure(full);
  await b.restart().noteStarting();
  build("1.11.0");
  await b.reports.noteStarting();
  await send(b.reports);
  const hangs = { code: hung, version: "1.10.0", count: 2 };
  expect(b.bodies()).toMatchObject([{ code: full, count: 2 }, hangs]);
});

const wrong = '{"faults":[null,{"code":7},{"sending":{}}],"starting":{"version":"1","count":"2"}}';
it.each(["", "{", "null", "[]", '{"faults":7}', wrong])(
  "starts again from a damaged file: %s",
  async (text) => {
    const b = await box();
    await writeFile(b.at(START_REPORTS_FILE), text);
    expect(await b.reports.acceptedFor(full)).toBe(false);
    await b.reports.noteStarting();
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
  Object.assign(b.reply, { status: 400, body: '{"error":"invalid_input"}' });
  await b.reports.noteFailure(full);
  expect(await b.reports.detailsFor(full)).toEqual({ code: full, unsent: true });
  expect([await send(b.reports), await b.reports.acceptedFor(full)]).toEqual([false, false]);
  expect(await b.reports.detailsFor(full)).toEqual({ code: full, unsent: false });
  b.reply.body = '{"accepted":true}';
  await b.reports.noteFailure("unknown", new Error("x"));
  b.reply.status = 503;
  await send(b.reports);
  expect(await b.reports.acceptedFor("unknown")).toBe(false);
  expect(await b.reports.detailsFor("unknown")).toEqual({
    code: "server.start_failed",
    unsent: false,
  });
  expect(await b.reports.detailsFor(full)).toBeUndefined();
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

describe("while the box's Cloud lease has run out", () => {
  async function expired(more: object = {}) {
    const b = await box();
    await b.cloud.client.refresh();
    const saved = { ...(await b.connection()), ...more };
    delete saved.lifecycle.lease;
    await writeFile(b.at(CLOUD_CONNECTION_FILE), JSON.stringify(saved));
    return b;
  }

  it("renews it to send the report", async () => {
    const b = await expired();
    await b.reports.noteFailure(full);
    expect(await send(b.reports)).toBe(false);
    expect(b.received).toHaveLength(1);
  });

  it("leaves Cloud's takeover message for the next start", async () => {
    const b = await expired();
    b.cloud.revoke("signed-chart");
    await b.reports.noteFailure(full);
    expect(await send(b.reports)).toBe(true);
    const heard: unknown[] = [];
    const onEmergencyChart = async (chart: unknown) => heard.push(chart) > 0;
    await createCloudConnection({ ...b.cloud.options, onEmergencyChart }).refresh();
    expect(heard).toEqual(["signed-chart"]);
  });

  it("neither withdraws nor renews the spare's permission to take over", async () => {
    const der = { format: "der", type: "spki" } as const;
    const key = () => generateKeyPairSync("ed25519").publicKey.export(der);
    const emergencySpare = {
      ...{ sourceNodeId: randomUUID(), nodeId: randomUUID() },
      localPublicKey: key().toString("base64"),
      cloudPublicKey: key().toString("base64url"),
      tunnelPublicKey: randomBytes(32).toString("base64"),
    };
    const b = await expired({ remoteAccessEnabled: true, emergencySpare });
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
  const names = [outfile, "anaGarcia", "ana"];
  const { stdout } = await promisify(execFile)(process.execPath, names);
  const named =
    "open_the_till connect_http_reader read_floor_plan call_guest call_guest open_drawer " +
    "take_payment read_tip open_the_till";
  const codes = named.split(" ").map((name) => `server.start_failed.${name}`);
  expect(JSON.parse(stdout)).toEqual([...codes, "server.start_failed"]);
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
    const waiting = async () => JSON.parse(await readFile(b.at(START_REPORTS_FILE), "utf8")).faults;
    return { ...b, stateDir, venueDir, start, stayedUp, waiting };
  }
  const serves = async () => ({ close: async () => {} });

  it("reports an unreadable database before the box restarts", async () => {
    const b = await entryBox();
    await writeFile(join(b.venueDir, "venue.db"), "not a database".repeat(400));
    await expect(b.start(serves)).rejects.toThrow();
    expect(b.bodies()).toMatchObject([{ code: "provisioning.database_unreachable", count: 1 }]);
    for (let i = 0; i < 2; i++) await expect(b.start(serves)).rejects.toThrow();
    const page = await openPage(b, {
      baseEnv: { ...b.baseEnv, WAITRON_CREDENTIALS_KEY: PLANTED_SECRETS.credentialsKey },
    });
    for (const url of ["/?report", "/recovery-api/report"]) {
      const output = await page("en", url);
      expect(output).toContain("provisioning.database_unreachable");
      expect(output).toContain("server.boot_failed");
    }
  });

  it("sends three failures as one report from the page, once there is internet", async () => {
    const b = await entryBox();
    const online = offline();
    for (let failure = 0; failure < 3; failure++) await expect(b.start(boom)).rejects.toThrow();
    expect(await (await openPage(b))()).toContain("Waitron did not start");
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1), patiently);
    online();
    await vi.advanceTimersByTimeAsync(minute);
    await b.reported(1);
    expect(b.bodies()).toMatchObject([{ count: 3 }]);
  });

  async function hangs(b: Awaited<ReturnType<typeof entryBox>>, times: number) {
    for (let failure = 1; failure <= times; failure++) {
      await new Promise<void>((reached, failed) => {
        void b.start(() => (reached(), hang())).catch(failed);
      });
      expect((await readRecoveryState(b.stateDir)).failures).toBe(failure);
    }
  }

  it("reports starts that hung only when the page comes up", async () => {
    const b = await entryBox();
    await hangs(b, 3);
    expect([await b.waiting(), b.received]).toEqual([[], []]);
    await b.start(hang);
    const page = b.restart();
    await vi.waitFor(async () => expect(await page.acceptedFor(hung)).toBe(true), patiently);
    b.clock.now += 25 * hour;
    await page.noteFailure(hung);
    expect([await send(page), await page.acceptedFor(hung)]).toEqual([false, true]);
    expect(b.bodies()).toMatchObject([{ code: hung, count: 3 }]);
  });

  it("reports hung starts from the page of a start that failed with an error", async () => {
    const b = await entryBox();
    await hangs(b, 2);
    await expect(b.start(boom)).rejects.toThrow();
    const page = await openPage(b);
    const crash = { code: "server.start_failed", count: 1 };
    await b.reported(2);
    expect(b.bodies()).toMatchObject([crash, { code: hung, count: 2 }]);
    expect(await page()).toMatch(sentence);
    expect((await page("en", "/?report")).replaceAll("<wbr>", "")).toContain("server.start_failed");
    expect(await page("en", "/recovery-api/report")).toContain(
      "Last error: server.start_failed at",
    );
  });

  const noSpace = async () => ({ bavail: 0, frsize: 4096 });
  const unwritable = () => Promise.reject(Object.assign(new Error("x"), { code: "ENOSPC" }));
  const diskFull = { statfs: noSpace, writeRecoveryState: unwritable };
  const sentence =
    /<p class="line">(This box cannot be used\. )?A report has been sent to Waitron\.<\/p>/;
  async function openPage(b: Awaited<ReturnType<typeof entryBox>>, over: Partial<EntryDeps> = {}) {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    let app!: Hono;
    await b.start(boom, { ...over, serveRecovery: async (served) => void (app = served) });
    return async (language = "en", url = "/") =>
      (await app.request(url, { headers: { "accept-language": language } })).text();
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
    const timers = vi.spyOn(globalThis, "setTimeout");
    await b.reported(failures + 1);
    expect(b.received).toHaveLength(failures + 1);
    const retry = [expect.any(Function), minute];
    await vi.waitFor(() => expect(timers).toHaveBeenCalledWith(...retry), patiently);
    expect(await page()).not.toContain("A report has been sent");
    b.reply.status = 200;
    await vi.advanceTimersByTimeAsync(minute);
    await vi.waitFor(async () => expect(await page()).toMatch(sentence), patiently);
    expect(await page("es")).toContain("Se ha enviado un informe a Waitron.</p>");
    await b.choose({ enabled: false });
    expect(await page()).not.toContain("A report has been sent");
  });

  it("does not say so for another failure, nor keep its page waiting for Cloud", async () => {
    const b = await entryBox();
    const accepted = await openPage(b, diskFull);
    await vi.waitFor(async () => expect(await accepted()).toMatch(sentence), patiently);
    b.reply.before = hang;
    await writeFile(b.at(ENVIRONMENT_RECOVERY_MOVE_FILE), "{");
    const page = await openPage(b);
    await b.reported(2);
    expect(b.received).toHaveLength(2);
    const began = performance.now();
    expect(await page()).not.toContain("A report has been sent");
    expect(performance.now() - began).toBeLessThan(2_000);
  });

  const holder = (age: number): VenueHolder => {
    const heartbeatAt = new Date(Date.now() - age).toISOString();
    return { kind: "server", pid: 1, host: "box", lockedAt: heartbeatAt, heartbeatAt };
  };
  const held = () =>
    Promise.reject(new AppError("provisioning.database_in_use", { database: "venue" }));

  it("reports a data folder that something stuck holds", async () => {
    const b = await entryBox();
    const stuck = { readVenueHolder: () => holder(hour) };
    for (let n = 0; n < 3; n++) await expect(b.start(held, stuck)).rejects.toThrow();
    const page = await openPage(b);
    await vi.waitFor(async () => expect(await page()).toMatch(sentence), patiently);
    expect(b.bodies()).toMatchObject([{ code: "provisioning.database_holder_stalled", count: 1 }]);
  });

  it.each(["slow", "failed"])(
    "finishes a requested restart after a %s local report write",
    async (write) => {
      const b = await entryBox();
      let restart!: () => Promise<void>;
      await b.start(serves, { installShutdownHandlers: (o) => void (restart = o.beforeRestart!) });
      const file = b.at(START_REPORTS_FILE);
      const save = atomic.writeFileDurable;
      const spy = vi.spyOn(atomic, "writeFileDurable").mockImplementation(async (...args) => {
        if (args[0] === file) {
          await new Promise((resolve) => realSetTimeout(resolve, 100));
          if (write === "failed") throw new Error("ENOSPC");
        }
        await save(...args);
      });
      onTestFinished(() => spy.mockRestore());
      await restart();
      expect((await readRecoveryState(b.stateDir)).failures).toBe(0);
      expect(JSON.parse(await readFile(file, "utf8")).starting?.count ?? 0).toBe(
        write === "slow" ? 0 : 1,
      );
    },
  );

  it("counts no wait for the clock, no restart it asks for and no folder in use", async () => {
    const b = await entryBox();
    await b.reports.noteFailure(full);
    await expect(b.start(held, { readVenueHolder: () => holder(0) })).rejects.toThrow();
    expect((await readRecoveryState(b.stateDir)).failures).toBe(0);
    let restart: (() => Promise<void>) | undefined;
    await b.start(serves, { installShutdownHandlers: (o) => void (restart = o.beforeRestart) });
    await restart!();
    const log = vi.fn();
    void b.start(serves, {
      log,
      runStagedRestore: () =>
        Promise.reject(new AppError("sif.allocation_invalid", { reason: "second_clock_missing" })),
      timeServiceSynchronised: async () => false,
    });
    await vi.waitFor(async () => {
      expect(log.mock.calls.map(([, line]) => line)).toContain("server.start_waiting_for_clock");
      expect(await readFile(b.at(START_REPORTS_FILE), "utf8")).not.toContain("starting");
    }, patiently);
    build("1.11.0");
    await b.start(serves);
    expect([await b.waiting(), b.received]).toMatchObject([[{ code: full, count: 1 }], []]);
    b.reply.before = hang;
    b.stayedUp[0]!();
    await b.reported(1);
    expect(b.received).toHaveLength(1);
    const began = performance.now();
    await restart!();
    expect(performance.now() - began).toBeLessThan(2_000);
  });

  it.each(["does not answer", "calls the box removed, then does not answer"])(
    "restarts after five seconds when Cloud %s",
    async (cloud) => {
      const b = await entryBox();
      await b.cloud.client.refresh();
      let release = () => {};
      const stall = () => new Promise<void>((resolve) => (release = resolve));
      if (cloud === "does not answer") b.reply.before = stall;
      else b.cloud.delay(stall);
      Object.assign(b.reply, { status: 403, body: '{"error":"revoked"}' });
      let began = 0;
      await expect(b.start(() => ((began = performance.now()), boom()))).rejects.toThrow(
        "Ana Smith",
      );
      expect(performance.now() - began).toBeLessThan(7_000);
      if (cloud === "does not answer") expect(await send(b.restart())).toBe(true);
      expect(performance.now() - began).toBeLessThan(12_000);
      release();
    },
  );

  it.each([
    ["stops with an error", boom, "server.start_failed"],
    ["hangs", hang, hung],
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
    const images = { old: { app: "old" }, candidate: { app: "new" }, unhealthyBefore: [] };
    const result = await applyUpgrade({
      directory: join(root, "attempt"),
      paths: [b.stateDir],
      mode: "automatic",
      host: {
        ...{ stop: nothing, halt: nothing, installCandidate: nothing, cleanup: nothing },
        prepareImages: async () => images,
        checkCandidate: async () => [{ name: "sale", ok: true }],
        open: async () => {
          build("1.11.0");
          if (failing === boom) {
            await expect(b.start(failing)).rejects.toThrow("Ana Smith");
            expect(await b.waiting()).toHaveLength(1);
          } else {
            await hangs(b, 1);
            expect(await b.waiting()).toHaveLength(0);
          }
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
    expect(b.received).toEqual([]);
    b.stayedUp[0]!();
    await b.reported(1);
    expect(b.bodies()).toMatchObject([{ code, version: "1.11.0" }]);
    expect(await readFile(b.at(START_REPORTS_FILE), "utf8")).not.toContain("starting");
  });
});
