import { describe, expect, it, onTestFinished, vi } from "vitest";
import { URL } from "node:url";
import { Buffer } from "node:buffer";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { DatabaseSync } from "node:sqlite";
import {
  lstat,
  mkdtemp,
  mkdir,
  open,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { createServer as createHttpsServer } from "node:https";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { clearInterval, setInterval } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual, promisify } from "node:util";
import {
  HANDOVER_CLOSED_STATES,
  checkInstalledUpgradeQuiet,
  installedVenueTimeZone,
  showsFailurePage,
  stopUpgradeWriters,
} from "./host.mjs";
import { VENUE_LOCK_FILE } from "../../../packages/store/src/venue-lock.js";
import {
  GO_LIVE_SWAP_FILE,
  RECOVERY_LOCK_FILE,
  VENUE_DIR_NAME,
} from "../../../packages/store/src/state-layout.js";
import { useVenueDb } from "../../../packages/db/src/testing/venue-db.js";
import { seedNode, seedPerson } from "../../../packages/db/src/testing/seed.js";
import {
  BUSINESS_DAY_SETTINGS,
  CORE_MIGRATIONS,
  billPayments,
  refunds,
  saveSettings,
  settings,
  workingOrders,
  withNodeTransaction,
  withTransaction,
} from "../../../packages/db/src/index.js";
import {
  HANDOVER_CLOSED_STATES as REAL_CLOSED_STATES,
  NODE_MIGRATIONS,
  setNodeModeTx,
} from "../../../packages/node-db/src/index.js";
import { PAYMENTS_MIGRATIONS } from "../../../packages/payments/src/migrations.js";
import { payments } from "../../../packages/payments/src/schema/payments.js";
import { runUpgradeCli, runUpgradeCliMain } from "./cli.mjs";
import { offerTrustFixture } from "./offers.test-support.mjs";
import { isNumberedVersion } from "../release-list.mjs";
import {
  IDENTITY_CHANGE_FILE,
  UPGRADE_STOP_FILE,
} from "../../../packages/store/src/state-layout.js";
import { HOLDER_STALLED } from "../../../apps/server/src/i18n/recovery-page.js";
import { mintSelfSignedServerCert } from "../../../apps/server/src/self-signed-cert.js";
import { boxHostClient } from "../../../apps/server/src/box-host-client.js";
import { readIdentityChangeNote } from "../../../apps/server/src/identity-change-note.js";

const otherProducer = "A version from another software producer cannot be installed on two boxes.";
const longWait = vi.hoisted(() => vi.fn());
vi.mock("node:timers/promises", async (original) => {
  const timers = await original();
  const setTimeout = (ms, ...rest) => (ms < 60_000 ? timers.setTimeout(ms, ...rest) : longWait(ms));
  return { ...timers, setTimeout };
});

async function mountVenue(suite, boxDirectory) {
  const path = join(boxDirectory, "state", "venue", "venue.db");
  await mkdir(dirname(path));
  await suite.db.archiveTo(path);
  return path;
}

describe("quiet before an offered upgrade", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });
  const now = Date.parse("2026-11-21T03:45:00.000Z");

  async function clockAndZone() {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => vi.useRealTimers());
    vi.setSystemTime(now);
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, BUSINESS_DAY_SETTINGS, {
        doc: { timeZone: "UTC" },
        expectedRevision: 0,
        personId: null,
      }),
    );
  }

  it.each([
    ["open", "2026-11-20T19:00:00.000Z", false],
    ["placed", "2026-11-20T19:00:00.000Z", false],
    ["abandoned", "2026-11-21T03:36:00.000Z", false],
    ["abandoned", "2026-11-21T03:46:00.000Z", false],
    ["abandoned", "2026-11-21T03:35:00.000Z", true],
  ])("checks %s orders opened at %s", async (status, openedAt, quiet) => {
    const box = await imageFixture({ onlineTrial: "pass", prepare: false });
    await clockAndZone();
    await suite.db.insert(workingOrders).values({
      source: "dashboard",
      orderNumber: 1,
      status,
      openedAt,
      dining: "eat_in",
    });
    await mountVenue(suite, box.root);
    if (quiet) await expect(checkInstalledUpgradeQuiet(box.root, box.run)).resolves.toBeUndefined();
    else
      expect(await runUpgradeCli(["check-offered-upgrade", box.root], { run: box.run })).toEqual({
        status: "deferred",
        reason: "venue has recent or unresolved trading activity",
      });
  });

  it.each([
    [
      "settled order during shutdown",
      "deferred-at-stop",
      "venue has recent or unresolved trading activity",
    ],
    ["pause during preparation", "deferred", "offer-changed"],
    ["stopped app", "deferred-at-stop", "app already stopped; no upgrade copy permitted"],
    ["missing app", "deferred-at-stop", "app already stopped; no upgrade copy permitted"],
  ])("the installed Apply command defers for a %s", async (scenario, status, reason) => {
    const paused = scenario === "pause during preparation";
    const box = await imageFixture({ prepare: false, beforeAutomaticStop: async () => {} });
    await clockAndZone();
    const dbPath = await mountVenue(suite, box.root);
    await writeFile(join(box.root, "state", "trading.env"), "WAITRON_NODE_ID=one\n");

    const { link, offer } = await offerTrustFixture(box.root, "one");
    let offerRead = false;
    const run = async (file, args, ...rest) => {
      if (file === "prepare-fixture")
        return { stdout: JSON.stringify({ compose: JSON.stringify(box.candidate) }) };
      if (file === "curl") {
        expect(box.calls.some((call) => call.includes("trial"))).toBe(true);
        offerRead = true;
        return { stdout: offer(1, paused ? "none" : "1.2.3") };
      }
      if (scenario === "stopped app" && args[0] === "inspect" && args.length === 2)
        return { stdout: '[{"State":{"Running":false}}]' };
      if (
        offerRead &&
        scenario === "missing app" &&
        args.includes("ps") &&
        args.includes("-a") &&
        args.at(-1) === "app"
      )
        return { stdout: "" };
      if (scenario === "settled order during shutdown" && args[0] === "stop") {
        await suite.db.insert(workingOrders).values({
          source: "dashboard",
          orderNumber: 1,
          status: "settled",
          dining: "eat_in",
          openedAt: "2026-11-20T19:00:00.000Z",
          settledAt: "2026-11-21T03:44:59.000Z",
        });
        await rm(dbPath);
        await suite.db.archiveTo(dbPath);
      }
      return box.run(file, args, ...rest);
    };
    const result = await runUpgradeCli(
      ["apply-offered-upgrade", box.root, "1.2.2", "1.2.3", link, "prepare-fixture"],
      { run },
    );
    expect(result).toEqual({ status, reason });
    expect(await readdir(box.root + ".upgrades")).toEqual([]);
  });

  it("reports a partial offered copy as a rollback with both installed and offered versions", async () => {
    const box = await imageFixture({ prepare: false, beforeAutomaticStop: async () => {} });
    await clockAndZone();
    await mountVenue(suite, box.root);
    await writeFile(join(box.root, "state", "trading.env"), "WAITRON_NODE_ID=one\n");
    const { link, offer } = await offerTrustFixture(box.root, "one");
    const resultPath = box.root + ".upgrade-result.json";
    onTestFinished(() => rm(resultPath, { force: true }));

    let stopped = false;
    const run = async (file, args, ...rest) => {
      if (file === "prepare-fixture")
        return { stdout: JSON.stringify({ compose: JSON.stringify(box.candidate) }) };
      if (file === "curl") return { stdout: offer(1, "1.2.3") };
      if (args[0] === "stop" && !stopped) {
        stopped = true;
        await box.fs.rmdir(join(box.root, "print_agent"));
      }
      return box.run(file, args, ...rest);
    };

    const result = await runUpgradeCli(
      ["apply-offered-upgrade", box.root, "1.2.2", "1.2.3", link, "prepare-fixture"],
      { run },
    );

    expect(result.status).toBe("rolled-back");
    expect(JSON.parse(await box.fs.readFile(resultPath, "utf8"))).toMatchObject({
      status: result.status,
      fromVersion: "1.2.2",
      toVersion: "1.2.3",
    });
  });

  it.each([
    ["shutdown reported as failed", "rolled-back"],
    ["shutdown log replaced", "rolled-back"],
    ["docker stop lost its connection", "rolled-back"],
    ["stopped app unreadable", "rolled-back"],
    ["shutdown log unreadable", "rolled-back"],
    ["other services still running", "rolled-back"],
    ["busy venue", "deferred-at-stop"],
    ["stopped app", "deferred-at-stop"],
  ])(
    "a failed shutdown is remembered, a busy venue or a stopped app is not (%s)",
    async (scenario, status) => {
      const box = await imageFixture({ prepare: false, beforeAutomaticStop: async () => {} });
      await clockAndZone();
      const openBill = () =>
        suite.db
          .insert(workingOrders)
          .values({ source: "dashboard", orderNumber: 1, dining: "eat_in" });
      const dbPath = await mountVenue(suite, box.root);
      await writeFile(join(box.root, "state", "trading.env"), "WAITRON_NODE_ID=one\n");
      const { link, offer } = await offerTrustFixture(box.root, "one");
      const resultPath = box.root + ".upgrade-result.json";
      onTestFinished(() => rm(resultPath, { force: true }));
      let previous, lost;
      const run = async (file, args, ...rest) => {
        if (scenario === "busy venue" && args[0] === "stop") {
          await openBill();
          await rm(dbPath);
          await suite.db.archiveTo(dbPath);
        }
        const failing = {
          "docker stop lost its connection": args[0] === "stop",
          "stopped app unreadable": previous === "stop" && args[0] === "inspect",
          "shutdown log unreadable": args[0] === "logs" && args.includes("256"),
          "other services still running": args.includes("--profile") && args.includes("stop"),
        }[scenario];
        previous = args[0];
        if (failing) throw (lost = new Error(scenario));
        if (file === "prepare-fixture")
          return { stdout: JSON.stringify({ compose: JSON.stringify(box.candidate) }) };
        if (file === "curl") return { stdout: offer(1, "1.2.3") };
        if (scenario === "stopped app" && args[0] === "inspect" && args.length === 2)
          return { stdout: '[{"State":{"Running":false}}]' };
        const answer = await box.run(file, args, ...rest);
        if (args[0] !== "logs" || !args.includes("256")) return answer;
        if (scenario === "shutdown log replaced") return { stdout: "" };
        if (scenario === "shutdown reported as failed")
          return { stdout: answer.stdout.replace("shutdown_complete", "shutdown_failed") };
        return answer;
      };
      const result = await runUpgradeCli(
        ["apply-offered-upgrade", box.root, "1.2.2", "1.2.3", link, "prepare-fixture"],
        { run },
      );
      expect(result.status).toBe(status);
      if (lost) expect(result.reason).toBe(scenario);
      const saved = await readFile(resultPath, "utf8").catch((error) => error.code);
      if (status === "rolled-back")
        expect(JSON.parse(saved)).toMatchObject({ status, toVersion: "1.2.3" });
      else expect(saved).toBe("ENOENT");
    },
  );

  async function offeredApply(box, answer) {
    await clockAndZone();
    await mountVenue(suite, box.root);
    await writeFile(join(box.root, "state", "trading.env"), "WAITRON_NODE_ID=one\n");
    const { link, offer } = await offerTrustFixture(box.root, "one");
    const waitingPath = box.root + ".upgrade-waiting.json";
    onTestFinished(() => rm(waitingPath, { force: true }));
    const run = async (file, args, ...rest) => {
      const special = await answer(file, args, offer);
      if (special) return special;
      if (file === "prepare-fixture")
        return { stdout: JSON.stringify({ compose: JSON.stringify(box.candidate) }) };
      if (file === "curl") return { stdout: offer(1, "1.2.3") };
      return box.run(file, args, ...rest);
    };
    return {
      check: async () => {
        await writeFile(join(box.root, "offer"), offer(1, "1.2.3"));
        const args = ["check-offered-upgrade", box.root, "1.2.2", link, join(box.root, "offer")];
        return runUpgradeCli(args, { run });
      },
      apply: () =>
        runUpgradeCli(
          ["apply-offered-upgrade", box.root, "1.2.2", "1.2.3", link, "prepare-fixture"],
          { run },
        ),
      applyByHand: () => runUpgradeCli(["apply", box.root, "prepare-fixture"], { run }),
      waiting: async () => JSON.parse(await readFile(waitingPath, "utf8").catch(() => "null")),
    };
  }
  const waits = (reason) => ({
    installed: "1.2.2",
    version: "1.2.3",
    since: new Date(now).toISOString(),
    reason,
  });

  it.each([
    ["not enough room for the copy", "space"],
    ["disk full during the download", "space"],
    ["Disk full in a Linux tool's words", "space"],
    ["failed trial", "checks"],
    ["failed capture", "other"],
    ["not enough room for the copy", "space", true],
    ["failed trial", "checks", true],
  ])("records the reason (%s, %s, prior warning %s)", async (scenario, reason, prior) => {
    const box = await imageFixture({
      prepare: false,
      beforeAutomaticStop: async () => {},
      onlineTrial: scenario === "failed trial" ? "failed" : "pass",
    });
    const night = await offeredApply(box, (file, args) => {
      if (scenario === "not enough room for the copy" && file === "du")
        return { stdout: "9000000000000 /fixture\n" };
      if (scenario === "disk full during the download" && args[0] === "pull")
        throw new Error("Command failed: docker pull\nwrite /layer: no space left on device");
      if (scenario === "Disk full in a Linux tool's words" && args[0] === "pull")
        throw new Error("Command failed: cp\ncp: write error: No space left on device");
      if (scenario === "failed capture" && args.includes("capture"))
        throw new Error("capture refused");
    });
    const warning = { ...waits("backup"), failedAt: new Date(now).toISOString() };
    if (prior) await writeFile(box.root + ".upgrade-waiting.json", JSON.stringify(warning));
    vi.setSystemTime(prior ? now + 86_400_000 : now);
    await expect(night.apply()).rejects.toThrow();
    expect(await night.waiting()).toEqual(waits(reason));
  });

  it.each([
    ["nothing offered", "none", "offer-changed", null],
    ["the release paused", "1.2.3", "release-unavailable", null],
    ["another version offered", "1.2.4", "offer-changed", "1.2.4"],
    ["the download failing", null, "offer-download-failed", "1.2.3"],
    ["an invalid offer", "invalid", "invalid-offer", "1.2.3"],
  ])("the last check before closing finds %s", async (scenario, target, reason, version) => {
    const box = await imageFixture({ prepare: false, beforeAutomaticStop: async () => {} });
    let closing = false;
    const night = await offeredApply(box, (file, args, offer) => {
      if (closing && scenario === "the release paused" && args.includes("release-held"))
        return { stdout: JSON.stringify([{ name: "release-held", ok: true, details: true }]) };
      if (file !== "curl") return;
      closing = true;
      if (target === null) throw new Error("no network");
      return { stdout: target === "invalid" ? "{}" : offer(2, target) };
    });
    await night.check();
    expect(await night.waiting()).toEqual(waits("other"));
    expect(await night.apply()).toEqual({ status: "deferred", reason });
    expect(await night.waiting()).toEqual(version && { ...waits("other"), version });
  });

  it("a bill opened while Waitron closes records the reason busy", async () => {
    const box = await imageFixture({ prepare: false, beforeAutomaticStop: async () => {} });
    const night = await offeredApply(box, async (_, args) => {
      if (args[0] !== "stop") return;
      await suite.db
        .insert(workingOrders)
        .values({ source: "dashboard", orderNumber: 1, dining: "eat_in" });
      const dbPath = join(box.root, "state", "venue", "venue.db");
      await rm(dbPath);
      await suite.db.archiveTo(dbPath);
    });
    expect(await night.apply()).toMatchObject({ status: "deferred-at-stop" });
    expect(await night.waiting()).toEqual(waits("busy"));
  });

  it("a run cut off during the download leaves the record", async () => {
    const box = await imageFixture({ prepare: false, beforeAutomaticStop: async () => {} });
    let duringDownload;
    const night = await offeredApply(box, async (file) => {
      if (file !== "prepare-fixture") return;
      duringDownload = await night.waiting();
      throw new Error("download cut off");
    });
    expect(await night.check()).toEqual({ status: "offered", version: "1.2.3" });
    await expect(night.apply()).rejects.toThrow("download cut off");
    expect(duringDownload).toEqual(waits("other"));
    expect(await night.waiting()).toEqual(waits("other"));
    await expect(night.applyByHand()).rejects.toThrow("download cut off");
    expect(await night.waiting()).toEqual(waits("other"));
  });

  it("defers for a card payment without an open order", async () => {
    const box = await imageFixture({ onlineTrial: "pass", prepare: false });
    const old = "2026-11-20T19:00:00.000Z";
    const [order] = await suite.db
      .insert(workingOrders)
      .values({
        source: "dashboard",
        orderNumber: 1,
        status: "settled",
        openedAt: old,
        settledAt: old,
        dining: "eat_in",
      })
      .returning({ id: workingOrders.id });
    await suite.db.insert(payments).values({
      workingOrderId: order.id,
      source: "operator_script",
      provider: "sumup",
      paymentRef: "held-checkout",
      amount: 100,
      state: "initiated",
      createdAt: old,
      updatedAt: old,
    });
    await mountVenue(suite, box.root);
    await expect(checkInstalledUpgradeQuiet(box.root, box.run, now)).rejects.toThrow(
      "venue has recent or unresolved trading activity",
    );
  });

  it.each([
    ["pending", null, false],
    ["completed", "2026-11-21T03:40:00.000Z", false],
    ["completed", "2026-11-20T19:05:00.000Z", true],
  ])("checks a %s refund with completion time %s", async (state, completedAt, quiet) => {
    const box = await imageFixture({ onlineTrial: "pass", prepare: false });
    const db = suite.db;
    const old = "2026-11-20T19:00:00.000Z";
    const person = await seedPerson(db);
    const nodeId = await seedNode(db);
    const [order] = await db
      .insert(workingOrders)
      .values({
        source: "dashboard",
        orderNumber: 1,
        status: "settled",
        dining: "eat_in",
        openedAt: old,
        settledAt: old,
      })
      .returning({ id: workingOrders.id });
    const [payment] = await db
      .insert(billPayments)
      .values({
        workingOrderId: order.id,
        submissionId: "payment",
        fingerprint: "payment",
        kind: "contribution",
        method: "cash",
        applied: 500,
        tendered: 500,
        state: "received",
        source: "operator_script",
        requestedBy: person,
        createdAt: old,
        receivedAt: old,
      })
      .returning({ id: billPayments.id });
    await db.insert(refunds).values({
      billPaymentId: payment.id,
      submissionId: "refund",
      fingerprint: "refund",
      nodeId,
      method: "cash",
      appliedAmount: 500,
      reason: "Returned",
      source: "operator_script",
      requestedBy: person,
      authorizedBy: person,
      state,
      createdAt: old,
      completedAt,
    });
    await mountVenue(suite, box.root);
    const check = checkInstalledUpgradeQuiet(box.root, box.run, now);
    if (quiet) await expect(check).resolves.toBeUndefined();
    else await expect(check).rejects.toThrow("venue has recent or unresolved trading activity");
  });

  it("allows a rollback stop even if trading changed after the first stop", async () => {
    const box = await imageFixture({ prepare: false, beforeAutomaticStop: async () => {} });
    const path = await mountVenue(suite, box.root);
    await mkdir(box.directory);
    const images = await box.f.host.prepareImages();
    try {
      await box.f.host.stop();
      await suite.db.insert(workingOrders).values({
        source: "dashboard",
        orderNumber: 1,
        dining: "eat_in",
      });
      await rm(path);
      await suite.db.archiveTo(path);
      await expect(box.f.host.stop()).resolves.toBeUndefined();
    } finally {
      await box.f.host.resume(images.old);
    }
  });
});

describe("an offered upgrade on a venue without the payments tables", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  it.each([false, true])("checks the saved Payments setting (%s)", async (payments) => {
    const box = await imageFixture({ onlineTrial: "pass", prepare: false });
    await suite.db.insert(settings).values({
      module: "modules",
      version: 1,
      revision: 1,
      doc: { modules: { payments } },
      updatedAt: "2026-11-20T18:00:00.000Z",
    });
    await mountVenue(suite, box.root);
    const check = checkInstalledUpgradeQuiet(box.root, box.run);
    if (payments) await expect(check).rejects.toThrow("payment data is unavailable");
    else await expect(check).resolves.toBeUndefined();
  });
});

describe("upgrade admission against the current node schema", () => {
  const suite = useVenueDb({ migrations: [NODE_MIGRATIONS] });

  it("refuses the role written by the product and accepts its sole-primary and empty-role forms", async () => {
    const fs = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { DatabaseSync } = await import("node:sqlite");
    const { onTestFinished } = await import("vitest");
    const { holdUpgradeState } = await import("./host.mjs");
    const root = await fs.mkdtemp(join(tmpdir(), "upgrade-current-role-"));
    onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
    await fs.mkdir(join(root, "venue"));
    await fs.writeFile(join(root, "trading.env"), "WAITRON_NODE_ID=one\n");
    await withNodeTransaction(suite.node, (tx) => setNodeModeTx(tx, "one", "mirror", "adopt"));
    const path = join(root, "venue", "node.db");
    await suite.node.archiveTo(path);
    await expect(holdUpgradeState(root)).rejects.toThrow("the upgrade with the other box");
    const copy = new DatabaseSync(path);
    try {
      copy.exec("update box set mode='primary', singleton_role='primary'");
      (await holdUpgradeState(root))();
      copy.exec("update box set mode=null, singleton_role=null, role_changed_at=null");
      (await holdUpgradeState(root))();
    } finally {
      copy.close();
    }
  });
});

function dockerFixture({
  event = "server.shutdown_complete",
  exitCode = 0,
  running = true,
  stale = false,
} = {}) {
  const calls = [];
  let stopped = false;
  const run = async (command, args) => {
    calls.push([command, ...args]);
    if (args.includes("ps")) return { stdout: "app-id\n" };
    if (args[0] === "inspect")
      return {
        stdout: JSON.stringify([
          {
            State: {
              Running: running && !stopped,
              Status: stopped ? "exited" : "running",
              ExitCode: exitCode,
            },
          },
        ]),
      };
    if (args[0] === "stop") {
      stopped = true;
      return { stdout: "app-id\n" };
    }
    if (args[0] === "logs") {
      const prefix = args.includes("--timestamps") ? "2026-11-12T05:00:00.000000000Z " : "";
      const prior =
        prefix +
        JSON.stringify({ event: stale ? "server.shutdown_complete" : "server.started" }) +
        "\n";
      return {
        stdout: prior + (stopped && !stale ? prefix + JSON.stringify({ event }) + "\n" : ""),
      };
    }
    if (args.includes("stop")) return { stdout: "" };
    throw new Error(`unexpected command: ${command} ${args.join(" ")}`);
  };
  return { run, calls };
}

async function stateFolder() {
  const folder = await mkdtemp(join(tmpdir(), "upgrade-state-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

it("requires a completed app shutdown before stopping every remaining writer including the tunnel", async () => {
  const f = dockerFixture();
  await stopUpgradeWriters({
    run: f.run,
    compose: ["compose", "-f", "/box/compose.yml"],
    stateDirectory: await stateFolder(),
  });
  const stop = f.calls.findIndex((args) => args[1] === "stop");
  const receipt = f.calls.findLastIndex((args) => args[1] === "logs");
  const all = f.calls.findIndex((args) => args.includes("--profile"));
  expect(stop).toBeGreaterThan(-1);
  expect(receipt).toBeGreaterThan(stop);
  expect(all).toBeGreaterThan(receipt);
  expect(f.calls[all]).toEqual([
    "docker",
    "compose",
    "-f",
    "/box/compose.yml",
    "--profile",
    "staff-tunnel",
    "--profile",
    "practice-inbox",
    "stop",
    "--timeout",
    "10",
  ]);
  expect(f.calls[receipt]).toContain("--timestamps");
});

it.each([
  { event: "server.shutdown_timeout", exitCode: 0 },
  { event: "server.stopped", exitCode: 0 },
  { event: "server.shutdown_complete", exitCode: 1 },
  { event: "server.shutdown_complete", exitCode: 137 },
])("refuses copying for shutdown evidence %j", async (outcome) => {
  const f = dockerFixture(outcome);
  await expect(
    stopUpgradeWriters({ run: f.run, compose: ["compose"], stateDirectory: await stateFolder() }),
  ).rejects.toThrow("app shutdown incomplete");
  expect(f.calls.some((args) => args.includes("--profile"))).toBe(false);
});

let imageNumber = 0;

async function imageFixture({
  activeTunnel = false,
  activeInbox,
  stoppedTunnel = false,
  noEnv = false,
  realCompose = false,
  stage = true,
  prepare = true,
  pullFailure = false,
  cleanupFailure = false,
  inUse = false,
  reopenFailure = false,
  serviceChange = false,
  prepareCandidate,
  beforeAutomaticStop,
  writers = false,
  onlineTrial,
  imageConfigs = {},
  onOnlineRun,
  stoppable = Boolean(beforeAutomaticStop),
  onStop,
} = {}) {
  const fs = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { onTestFinished } = await import("vitest");
  const { createUpgradeHost } = await import("./host.mjs");
  // Leave room for the attempt id and clock socket inside the run’s temporary folder.
  const root = join(tmpdir(), `h${(++imageNumber).toString(36)}`);
  await fs.mkdir(root, { mode: 0o700 });
  onTestFinished(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(`${root}.upgrades`, { recursive: true, force: true });
    await fs.rm(`${root}.upgrade-trial`, { recursive: true, force: true });
  });
  const directory = join(`${root}.upgrades`, "attempt");
  await fs.mkdir(prepare ? directory : `${root}.upgrades`, { recursive: true });
  const calls = [];
  const config = {
    name: "waitron",
    services: {
      app: {
        image: "app:old",
        environment: { UPGRADE_SETTING: "old", WAITRON_CLOUD_ORIGIN: "https://cloud.test" },
      },
      "print-agent": { image: "agent:old" },
      mailpit: { image: "mail:old" },
      tunnel: { image: "tunnel:dev", profiles: ["staff-tunnel"] },
    },
    volumes: {},
  };
  if (activeInbox !== undefined) config.services.mailpit.profiles = ["practice-inbox"];
  for (const key of ["state", "print_agent", "mailpit", "tunnel_control", "tunnel_keys"]) {
    config.volumes[key] = { name: `waitron_${key}` };
    await fs.mkdir(join(root, key));
  }
  const shipped = await fs.readFile(
    new URL("../../../deploy/compose.yml", import.meta.url),
    "utf8",
  );
  await fs.writeFile(join(root, "compose.yml"), realCompose ? shipped : JSON.stringify(config));
  if (!noEnv) await fs.writeFile(join(root, ".env"), "WAITRON_BOX_SOCKET_DIR=/run/first\n");
  const created = new Set();
  const resolved = new Map();
  const shutdown = stoppable ? dockerFixture() : null;
  let opened = false;
  const run = async (file, args, input, options) => {
    calls.push([file, ...args]);
    if (shutdown && args.includes("exec") && args.includes("node")) return { stdout: "current" };
    if (args.includes("stop")) await onStop?.(args);
    if (
      shutdown &&
      (["logs", "stop"].includes(args[0]) ||
        (args[0] === "inspect" && args.length === 2) ||
        (args.includes("ps") && args.at(-1) === "app"))
    )
      return shutdown.run(file, args);
    if (args[0] === "run" && ["capture", "trial"].some((mode) => args.includes(mode))) {
      expect(options.timeout).toBe(180_000);
      const mode = args.includes("capture") ? "capture" : "trial";
      await onOnlineRun?.(mode, args);
      if (onlineTrial === "maxbuffer")
        throw Object.assign(new Error("output limit"), {
          killed: true,
          code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
          stderr: "too much output",
        });
      if (onlineTrial === "timeout")
        throw Object.assign(new Error("Command failed"), {
          killed: true,
          stderr: "partial diagnostic",
        });
      if (mode === "trial" && onlineTrial === "failed")
        throw new Error("append_only.triggers_changed");
      return {
        stdout:
          onlineTrial === "malformed"
            ? "not-json"
            : JSON.stringify([{ name: mode, ok: onlineTrial !== "refused" }]),
      };
    }
    if (args[0] === "rm") {
      if (onlineTrial === "cleanup") throw new Error("container cleanup refused");
      return { stdout: "" };
    }
    if (args.includes("release-held"))
      return { stdout: '[{"name":"release-held","ok":true,"details":false}]' };
    if (args.includes("up")) opened = true;
    if (pullFailure && args[0] === "pull" && resolved.get(args[1]) === "agent:old")
      throw new Error("registry offline");
    if (cleanupFailure && args[0] === "image" && args[1] === "rm")
      throw new Error("cleanup failed");
    if (reopenFailure && args.includes("up") && args.includes("--wait"))
      throw new Error("app exited before healthy");
    if (inUse && args[0] === "image" && args[1] === "rm" && args[2].includes("old-app"))
      throw Object.assign(new Error("image in use"), {
        code: 1,
        stderr: "container selected is using its referenced image",
      });
    if (args[0] === "manifest") {
      const digest =
        "sha256:" + Buffer.from(args.at(-1)).toString("hex").padEnd(64, "0").slice(0, 64);
      resolved.set(args.at(-1).replace(/:[^/:]+$/, "") + "@" + digest, args.at(-1));
      return {
        stdout: JSON.stringify({
          Descriptor: {
            digest,
            platform: { os: "linux", architecture: process.arch === "x64" ? "amd64" : "arm64" },
          },
        }),
      };
    }
    if (args[0] === "volume" && args[1] === "create") {
      created.add(args.at(-1));
      return { stdout: args.at(-1) + "\n" };
    }
    if (
      args[0] === "volume" &&
      args[1] === "inspect" &&
      args[2] === "waitron_tunnel_keys" &&
      !created.has(args[2])
    ) {
      throw new Error("no such volume");
    }
    if (file === "du") return { stdout: "4 /fixture\n" };
    if (args.includes("--format") && args.includes("json")) {
      if (realCompose) {
        const { execFile } = await import("node:child_process");
        const { promisify } = await import("node:util");
        const result = promisify(execFile)(file, args, { maxBuffer: 1024 * 1024 });
        if (input !== undefined) result.child.stdin.end(input);
        return result;
      }
      return { stdout: input ?? (await fs.readFile(join(root, "compose.yml"), "utf8")) };
    }
    if (args[0] === "volume" && args[1] === "inspect")
      return { stdout: JSON.stringify([{ Mountpoint: join(root, args[2].slice(8)) }]) };
    if (args.includes("ps"))
      return {
        stdout:
          onlineTrial !== undefined && args.at(-1) === "app"
            ? "app-id\n"
            : activeInbox && args.at(-1) === "mailpit"
              ? "inbox-id\n"
              : (activeTunnel || stoppedTunnel) && args.at(-1) === "tunnel"
                ? "tunnel-id\n"
                : writers && args.at(-1) === "-q"
                  ? "app-id\nagent-id\n"
                  : writers && opened && ["app", "print-agent"].includes(args.at(-1))
                    ? args.at(-1) === "app"
                      ? "app-id\n"
                      : "agent-id\n"
                    : "",
      };
    if (args[0] === "inspect" && args[1] === "app-id" && args.length === 2)
      return { stdout: '[{"State":{"Running":true,"Health":{"Status":"healthy"}}}]' };
    if (args[0] === "inspect")
      return {
        stdout:
          args.at(-1) === "{{.State.Running}}"
            ? String(!stoppedTunnel)
            : args.at(-1) === "{{.Image}}"
              ? "sha256:running-tunnel\n"
              : join(root, "compose.yml") + "\n",
      };
    if (args[0] === "image" && args[1] === "inspect") {
      if (args[2] === "tunnel:dev") throw new Error("tunnel is not installed");
      if (args.at(-1) === "{{json .Config}}")
        return { stdout: imageConfigs[args[2]]?.() ?? '{"Env":["PATH=/usr/bin"],"Labels":null}' };
      return {
        stdout: realCompose
          ? `sha256:${"1".repeat(64)}\n`
          : `sha256:${resolved.get(args[2]) ?? args[2]}\n`,
      };
    }
    if (
      args[0] === "update" ||
      args[0] === "image" ||
      args[0] === "pull" ||
      args.includes("up") ||
      args.includes("stop")
    )
      return { stdout: "" };
    throw new Error(`unexpected command: ${file} ${args.join(" ")}`);
  };
  const candidate = {
    ...config,
    services: {
      ...config.services,
      app: { image: "app:new", environment: { UPGRADE_SETTING: "new" } },
    },
  };
  if (serviceChange) {
    delete candidate.services.mailpit;
    candidate.services.sidecar = { image: "sidecar:new" };
  }
  const f = await createUpgradeHost({
    boxDirectory: root,
    directory,
    candidate: realCompose ? shipped : candidate,
    prepareCandidate: prepareCandidate && (() => prepareCandidate({ candidate, calls })),
    beforeAutomaticStop,
    run,
    checkCandidate: async () => [{ name: "sale", ok: true }],
  });
  const images = prepare ? await f.host.prepareImages() : undefined;
  if (stage && prepare)
    await fs.writeFile(
      join(directory, "candidate-compose.json"),
      JSON.stringify({ compose: realCompose ? shipped : JSON.stringify(candidate) }),
    );
  return { f, root, directory, fs, join, config, candidate, calls, run, images };
}

it("refuses a manual release paused after the trial before stopping writers", async () => {
  const deadline = vi.spyOn(globalThis.AbortSignal, "timeout");
  onTestFinished(() => deadline.mockRestore());
  const { runUpgradeCli } = await import("./cli.mjs");
  const box = await imageFixture({ prepare: false, onlineTrial: "passed", writers: true });
  box.config.services.app.restart = "unless-stopped";
  await writeFile(join(box.root, "compose.yml"), JSON.stringify(box.config));
  const sequence = [];
  const run = async (file, args, ...rest) => {
    if (file === "prepare")
      return { stdout: JSON.stringify({ compose: JSON.stringify(box.candidate) }) };
    if (args.includes("trial")) sequence.push("trial");
    if (args.includes("release-held")) {
      sequence.push(args.at(-1));
      return { stdout: JSON.stringify([{ name: "release-held", ok: true, details: true }]) };
    }
    return box.run(file, args, ...rest);
  };
  await expect(
    runUpgradeCli(["apply", box.root, "--release", "1.2.3", "prepare"], { run }),
  ).rejects.toThrow("Waitron Cloud has paused this release.");
  expect(sequence).toEqual(["trial", "1.2.3"]);
  expect(deadline).toHaveBeenCalledWith(60_000);
  expect(box.calls.some((call) => call.includes("--restart=no") || call.includes("stop"))).toBe(
    false,
  );
});
it("pins all old images before pulling any candidate, and resumes only recorded image IDs", async () => {
  const { f, root, directory, fs, join, calls, images } = await imageFixture();
  expect(calls.findIndex((args) => args[0] === "du")).toBeGreaterThan(
    calls.findLastIndex((args) => args[1] === "pull"),
  );
  expect(
    calls.find(
      (args) =>
        args[1] === "volume" && args[2] === "create" && args.at(-1) === "waitron_tunnel_keys",
    ),
  ).toEqual([
    "docker",
    "volume",
    "create",
    "--label",
    "com.docker.compose.project=waitron",
    "--label",
    "com.docker.compose.volume=tunnel_keys",
    "waitron_tunnel_keys",
  ]);
  const firstPull = calls.findIndex((args) => args[1] === "pull");
  expect(calls.slice(0, firstPull).filter((args) => args[2] === "tag").length).toBe(3);
  expect(images.old).toEqual({
    app: "sha256:app:old",
    "print-agent": "sha256:agent:old",
    mailpit: "sha256:mail:old",
  });
  expect(images.candidate.app).toBe("sha256:app:new");
  await f.host.stop();
  const { DatabaseSync } = await import("node:sqlite");
  const contender = new DatabaseSync(join(root, "state", "recovery.lock"));
  try {
    expect(() => contender.exec("begin immediate")).toThrow(/locked/);
  } finally {
    contender.close();
  }
  await f.host.installCandidate(images.candidate);
  await f.host.resume(images.old);
  const pinned = JSON.parse(await fs.readFile(join(root, "compose.yml"), "utf8"));
  expect(pinned.services.app.image).toBe("sha256:app:old");
  expect(calls.findLast((args) => args.includes("up"))).toEqual([
    "docker",
    "compose",
    "--project-directory",
    root,
    "-f",
    join(root, "compose.yml"),
    "--profile",
    "practice-inbox",
    "up",
    "-d",
    "--pull",
    "never",
    "--remove-orphans",
    "--wait",
    "--wait-timeout",
    "180",
  ]);
  expect(f.paths).toEqual(
    ["state", "print_agent", "mailpit", "tunnel_control", "tunnel_keys", "compose.yml", ".env"].map(
      (key) => join(root, key),
    ),
  );
  await f.host.cleanup(images);
  await expect(fs.access(directory)).rejects.toMatchObject({ code: "ENOENT" });
  expect(calls.filter((args) => args[1] === "image" && args[2] === "rm")).toHaveLength(6);
});

it("pins the stopped source before building local candidates and saves the refreshed candidate configuration", async () => {
  const { f, root, directory, fs, join, images, calls } = await imageFixture({
    stage: false,
    activeTunnel: true,
    prepareCandidate: async ({ candidate, calls }) => {
      expect(calls.filter((args) => args[2] === "tag")).toHaveLength(4);
      return {
        compose: JSON.stringify({
          ...candidate,
          services: {
            ...candidate.services,
            app: { image: "local:new", environment: { UPGRADE_SETTING: "built" } },
          },
        }),
        images: { app: "sha256:local", "print-agent": "sha256:agent", mailpit: "sha256:mail" },
      };
    },
  });
  expect(images.old.app).toBe("sha256:app:old");
  expect(images.candidate).toEqual({
    app: "sha256:local",
    "print-agent": "sha256:agent",
    mailpit: "sha256:mail",
    tunnel: "sha256:running-tunnel",
  });
  expect(calls.some((args) => ["pull", "manifest"].includes(args[1]))).toBe(false);
  await f.host.stop();
  const saved = JSON.parse(await fs.readFile(join(directory, "candidate-compose.json"), "utf8"));
  expect(JSON.parse(saved.compose).services.app.environment).toEqual({ UPGRADE_SETTING: "built" });
  await f.host.installCandidate(images.candidate);
  const installed = JSON.parse(await fs.readFile(join(root, "compose.yml"), "utf8"));
  expect(installed.services.app.image).toBe("sha256:local");
  expect(installed.services.app.environment).toEqual({ UPGRADE_SETTING: "built" });
  await f.host.resume(images.old);
});

it("boot recovery holds a failed manual attempt without Docker, and pins a committed target without removing its copies", async () => {
  const fs = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { onTestFinished } = await import("vitest");
  const { recoverInstalledUpgrade } = await import("./host.mjs");
  const root = await fs.mkdtemp(join(tmpdir(), "upgrade-recovery-"));
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
  const boxDirectory = join(root, "box");
  const directory = join(root, "box.upgrades", "attempt");
  await fs.mkdir(boxDirectory);
  await fs.writeFile(
    join(boxDirectory, "compose.yml"),
    JSON.stringify({ services: { app: { image: "sha256:new" } } }),
  );
  await fs.mkdir(directory, { recursive: true });
  await fs.mkdir(join(directory, "copies"));
  const marker = {
    mode: "manual",
    phase: "awaiting-choice",
    copied: true,
    paths: [join(boxDirectory, "state")],
    images: { old: { app: "sha256:old" }, candidate: { app: "sha256:new" } },
  };
  await fs.writeFile(join(directory, "attempt.json"), JSON.stringify(marker));
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    return { stdout: "inactive\ninactive\n" };
  };
  const { DatabaseSync } = await import("node:sqlite");
  await fs.mkdir(join(boxDirectory, "state"));
  const maintenance = new DatabaseSync(join(boxDirectory, "state", "recovery.lock"));
  maintenance.exec("begin immediate");
  try {
    await expect(recoverInstalledUpgrade({ boxDirectory, offline: true, run })).rejects.toThrow(
      /locked/,
    );
  } finally {
    maintenance.close();
  }
  const held = await recoverInstalledUpgrade({ boxDirectory, offline: true, run });
  const released = new DatabaseSync(join(boxDirectory, "state", "recovery.lock"));
  try {
    expect(() => released.exec("begin immediate")).not.toThrow();
  } finally {
    released.close();
  }
  expect(held.phase).toBe("awaiting-choice");
  expect(calls.every((args) => args[0] !== "docker")).toBe(true);
  await fs.writeFile(
    join(directory, "attempt.json"),
    JSON.stringify({ ...marker, phase: "committed", target: "old" }),
  );
  const committed = await recoverInstalledUpgrade({ boxDirectory, offline: true, run });
  expect(committed.target).toBe("old");
  expect(JSON.parse(await fs.readFile(join(boxDirectory, "compose.yml"), "utf8"))).toEqual({
    services: { app: { image: "sha256:old" } },
  });
  expect(await fs.readdir(directory)).toEqual(["attempt.json", "copies"]);
});

it("holds the existing state and venue lock files and refuses a paired venue before copying", async () => {
  const fs = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const { onTestFinished } = await import("vitest");
  const { holdUpgradeState } = await import("./host.mjs");
  const root = await fs.mkdtemp(join(tmpdir(), "upgrade-locks-"));
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(join(root, "venue"));
  const db = new DatabaseSync(join(root, "venue", "venue.db"));
  db.exec("create table nodes (id text); insert into nodes values ('one')");
  db.close();
  const release = await holdUpgradeState(root);
  for (const name of [RECOVERY_LOCK_FILE, `${VENUE_DIR_NAME}/${VENUE_LOCK_FILE}`]) {
    const contender = new DatabaseSync(join(root, name));
    try {
      expect(() => contender.exec("begin immediate")).toThrow(/locked/);
    } finally {
      contender.close();
    }
  }
  release();
  const paired = new DatabaseSync(join(root, "venue", "venue.db"));
  paired.exec("insert into nodes values ('two')");
  paired.close();
  await expect(holdUpgradeState(root)).rejects.toThrow("the upgrade with the other box");
  const history = new DatabaseSync(join(root, "venue", "venue.db"));
  history.exec("create table node_membership (id integer, document text)");
  history
    .prepare("insert into node_membership values (1, ?)")
    .run(JSON.stringify({ body: { nodes: [{ nodeId: "one", standing: "serving-primary" }] } }));
  history.close();
  await fs.writeFile(join(root, "trading.env"), "WAITRON_NODE_ID=one\n");
  const sole = await holdUpgradeState(root);
  sole();
  const local = new DatabaseSync(join(root, "venue", "node.db"));
  local.exec(
    "create table box (node_id text, mode text, singleton_role text); insert into box values ('one', 'mirror', 'secondary')",
  );
  local.close();
  await expect(holdUpgradeState(root)).rejects.toThrow("the upgrade with the other box");
  const released = new DatabaseSync(join(root, "recovery.lock"));
  try {
    expect(() => released.exec("begin immediate")).not.toThrow();
  } finally {
    released.close();
  }
});

it("does not mistake a retained completion from an earlier container run for this shutdown", async () => {
  const f = dockerFixture({ stale: true });
  await expect(
    stopUpgradeWriters({ run: f.run, compose: ["compose"], stateDirectory: await stateFolder() }),
  ).rejects.toThrow("app shutdown incomplete");
});

describe("the longer close of an upgrade's stop", () => {
  async function stopping(caller, { stopFails = false, blocked = false } = {}) {
    const { recoverInstalledUpgrade } = await import("./host.mjs");
    const seen = {};
    const t = await imageFixture({
      stoppable: true,
      onStop: async (args) => {
        if (args[0] !== "stop") return void (seen.after = await readdir(state));
        const note = await readFile(path, "utf8").catch((error) => error.code);
        Object.assign(seen, { args, note, owners: [...chown.mock.calls] });
        if (stopFails) throw new Error("docker stop failed");
      },
    });
    const state = join(t.root, "state");
    const path = join(state, UPGRADE_STOP_FILE);
    if (blocked) await mkdir(path);
    const probe = await open(state, "r");
    const chown = vi.spyOn(Object.getPrototypeOf(probe), "chown");
    onTestFinished(() => chown.mockRestore());
    await probe.close();
    const attempt = { mode: "manual", phase: "awaiting-choice", copied: false };
    await writeFile(
      join(t.directory, "attempt.json"),
      JSON.stringify({ ...attempt, paths: t.f.paths, images: t.images }),
    );
    const stop = () =>
      caller === "upgrade"
        ? t.f.host.stop()
        : recoverInstalledUpgrade({ boxDirectory: t.root, run: t.run });
    if (stopFails) await expect(stop()).rejects.toThrow("docker stop failed");
    else await stop();
    const { uid, gid } = await stat(state);
    return { ...seen, left: await readdir(state), owner: [uid, gid] };
  }

  it.each(["upgrade", "recovery"])(
    "the %s's stop gives the server a file it can read, waits 30 seconds and takes the file away",
    async (caller) => {
      const t = await stopping(caller);
      expect(t.args).toEqual(["stop", "--time", "30", "app-id"]);
      const age = Date.now() - Date.parse(JSON.parse(t.note).writtenAt);
      expect(age).toBeGreaterThanOrEqual(0);
      expect(age).toBeLessThan(60_000);
      expect(t.owners).toEqual([t.owner]);
      expect(t.after).not.toContain(UPGRADE_STOP_FILE);
    },
  );

  it("takes the file away when the stop fails", async () => {
    const t = await stopping("upgrade", { stopFails: true });
    expect(t.note).toContain("writtenAt");
    expect(t.left).not.toContain(UPGRADE_STOP_FILE);
  });

  it("still stops when the file can be neither written nor removed", async () => {
    const t = await stopping("upgrade", { blocked: true });
    expect(t.note).toBe("EISDIR");
    expect(t.left).not.toContain(`${UPGRADE_STOP_FILE}.tmp`);
  });
});

it("a fresh Keep retries the saved candidate configuration when installation failed before replacing Compose", async () => {
  const { recoverInstalledUpgrade } = await import("./host.mjs");
  const { root, directory, fs, join, config, run, images, f } = await imageFixture();
  await fs.writeFile(join(root, "compose.yml"), JSON.stringify(config));
  await fs.writeFile(
    join(directory, "attempt.json"),
    JSON.stringify({
      mode: "manual",
      phase: "awaiting-choice",
      copied: true,
      paths: f.paths,
      images,
    }),
  );
  await recoverInstalledUpgrade({ boxDirectory: root, run, choice: "keep" });
  const kept = JSON.parse(await fs.readFile(join(root, "compose.yml"), "utf8"));
  expect(kept.services.app.image).toBe("sha256:app:new");
  expect(kept.services.app.environment).toEqual({ UPGRADE_SETTING: "new" });
});

it("requires room for the intact and disposable copies plus a reserve in the attempt filesystem", async () => {
  const { assertCopyRoom } = await import("./host.mjs");
  const run = async () => ({ stdout: "4 /volumes/state\n8 /box/compose.yml\n" });
  await expect(
    assertCopyRoom(["/volumes/state", "/box/compose.yml"], "/attempts", {
      run,
      statfs: async () => ({ bavail: 4099n, bsize: 4096n }),
    }),
  ).rejects.toThrow("not enough room for the upgrade copy");
  await expect(
    assertCopyRoom(["/volumes/state", "/box/compose.yml"], "/attempts", {
      run,
      statfs: async () => ({ bavail: 4102n, bsize: 4096n }),
    }),
  ).resolves.toBeUndefined();
});

it("retains the active tunnel's exact running image without trying its local-only tag in a registry", async () => {
  const { f, images, calls } = await imageFixture({ activeTunnel: true });
  await f.host.resume(images.old);
  expect(calls.find((args) => args.includes("up"))).toContain("staff-tunnel");
  expect(images.old.tunnel).toBe("sha256:running-tunnel");
  expect(images.candidate.tunnel).toBe("sha256:running-tunnel");
  expect(calls.some((args) => args[1] === "pull" && args[2] === "tunnel:dev")).toBe(false);
});

it.each(["absent", "stopped", "running"])(
  "installs the new default companion when the old companion was %s",
  async (old) => {
    const { f, images, fs, join, root } = await imageFixture({
      activeTunnel: old === "running",
      stoppedTunnel: old === "stopped",
      prepareCandidate: ({ candidate }) => {
        candidate.services.tunnel = { image: "tunnel:new" };
        return { compose: JSON.stringify(candidate), images: { tunnel: "sha256:new-tunnel" } };
      },
    });
    expect(images.old.tunnel).toBe(old === "running" ? "sha256:running-tunnel" : undefined);
    expect(images.candidate.tunnel).toBe("sha256:new-tunnel");
    await f.host.installCandidate(images.candidate);
    const compose = JSON.parse(await fs.readFile(join(root, "compose.yml"), "utf8"));
    expect(compose.services.tunnel.image).toBe("sha256:new-tunnel");
  },
);

it("removes both interrupted listener sockets before copying and keeps the saved peer", async () => {
  const { execFileSync } = await import("node:child_process");
  const { f, root, fs, join } = await imageFixture();
  const { copyStoppedTree } = await import("./copy.mjs");
  const control = join(root, "tunnel_control");
  const sockets = ["staff.sock", "customer-menu.sock"].map((name) => join(control, name));
  const peer = join(control, "peer.json");
  await fs.writeFile(peer, "saved peer");
  for (const socket of sockets) {
    execFileSync(process.execPath, [
      "-e",
      "require('node:net').createServer().listen(process.argv[1], () => process.exit(0))",
      socket,
    ]);
    expect((await fs.lstat(socket)).isSocket()).toBe(true);
  }
  await f.host.stop();
  try {
    for (const socket of sockets)
      await expect(fs.lstat(socket)).rejects.toMatchObject({ code: "ENOENT" });
    const snapshot = join(root, "snapshot");
    await copyStoppedTree(control, snapshot);
    expect(await fs.readFile(join(snapshot, "peer.json"), "utf8")).toBe("saved peer");
  } finally {
    await f.host.resume({ app: "sha256:old" });
  }
});

it("captures an installed box without an optional .env without inventing one", async () => {
  const { f, root, fs, join } = await imageFixture({ noEnv: true });
  expect(f.paths).not.toContain(join(root, ".env"));
  await expect(fs.access(join(root, ".env"))).rejects.toMatchObject({ code: "ENOENT" });
});

it.each(["missing", "unreadable"])(
  "refuses Keep when the saved candidate Compose is %s",
  async (kind) => {
    const { recoverInstalledUpgrade } = await import("./host.mjs");
    const { root, directory, fs, join, run, images, f } = await imageFixture();
    const before = await fs.readFile(join(root, "compose.yml"), "utf8");
    await fs.writeFile(
      join(directory, "attempt.json"),
      JSON.stringify({
        mode: "manual",
        phase: "awaiting-choice",
        copied: true,
        paths: f.paths,
        images,
      }),
    );
    const saved = join(directory, "candidate-compose.json");
    if (kind === "missing") await fs.rm(saved);
    else await fs.writeFile(saved, "{");
    await expect(
      recoverInstalledUpgrade({ boxDirectory: root, run, choice: "keep" }),
    ).rejects.toThrow("saved candidate Compose is missing or unreadable");
    expect(await fs.readFile(join(root, "compose.yml"), "utf8")).toBe(before);
    expect(JSON.parse(await fs.readFile(join(directory, "attempt.json"), "utf8")).phase).toBe(
      "awaiting-choice",
    );
  },
);

it("construction and image preparation leave installed Compose unchanged and stage nothing before the marker", async () => {
  const { root, directory, fs, join, config } = await imageFixture({ stage: false });
  expect(await fs.readFile(join(root, "compose.yml"), "utf8")).toBe(JSON.stringify(config));
  await expect(fs.access(join(directory, "candidate-compose.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("accepts the real shipped Compose, retains tunnel inventory and keeps socket interpolation on install", async () => {
  const { f, root, fs, join, images, run } = await imageFixture({
    realCompose: true,
    stage: false,
  });
  await f.host.stop();
  await f.host.installCandidate(images.candidate);
  await f.host.resume(images.candidate);
  await fs.writeFile(join(root, ".env"), "WAITRON_BOX_SOCKET_DIR=/run/second\n");
  const { stdout } = await run("docker", [
    "compose",
    "--profile",
    "staff-tunnel",
    "--project-directory",
    root,
    "-f",
    join(root, "compose.yml"),
    "config",
    "--format",
    "json",
  ]);
  const config = JSON.parse(stdout);
  expect(config.services.app.volumes).toContainEqual(
    expect.objectContaining({ type: "bind", source: "/run/second", target: "/run/waitron-box" }),
  );
  expect(config.services.tunnel).toBeDefined();
  expect(config.volumes.tunnel_keys.name).toBe("waitron_tunnel_keys");
});

it("pulls and pins the candidate service set when a release adds or removes a service", async () => {
  const { images, calls } = await imageFixture({ serviceChange: true });
  expect(images.old.mailpit).toBe("sha256:mail:old");
  expect(images.candidate).not.toHaveProperty("mailpit");
  expect(images.candidate.sidecar).toBe("sha256:sidecar:new");
  expect(calls.some((args) => args[1] === "pull" && args[2].startsWith("sidecar@sha256:"))).toBe(
    true,
  );
});

it("attempts every preparation tag cleanup and preserves the registry error if cleanup also fails", async () => {
  const { applyUpgrade } = await import("./transaction.mjs");
  const { f, directory, fs, calls } = await imageFixture({
    prepare: false,
    pullFailure: true,
    cleanupFailure: true,
  });
  await expect(
    applyUpgrade({ directory, paths: f.paths, host: f.host, mode: "manual" }),
  ).rejects.toThrow("registry offline");
  await expect(fs.access(directory)).rejects.toMatchObject({ code: "ENOENT" });
  expect(calls.filter((args) => args[1] === "image" && args[2] === "rm")).toHaveLength(4);
});

it("finishes cleanup while retaining the selected image's last in-use tag", async () => {
  const { f, directory, fs, images } = await imageFixture({ inUse: true });
  await f.host.cleanup(images);
  await expect(fs.access(directory)).rejects.toMatchObject({ code: "ENOENT" });
});

it.skipIf(process.getuid?.() === 0)(
  "a cut while the finished attempt is deleted leaves its record",
  async () => {
    const { recoverInstalledUpgrade } = await import("./host.mjs");
    const { root, directory, fs, join, run, images, f } = await imageFixture();
    const record = join(directory, "attempt.json");
    const marker = { mode: "manual", phase: "committed", target: "old", copied: true };
    await fs.writeFile(record, JSON.stringify({ ...marker, paths: f.paths, images }));
    // A folder that cannot be emptied stops the deletion partway.
    const stuck = join(directory, "stuck");
    await fs.mkdir(stuck);
    await fs.writeFile(join(stuck, "file"), "");
    await fs.chmod(stuck, 0o500);
    onTestFinished(() => fs.chmod(stuck, 0o700).catch(() => {}));
    await expect(recoverInstalledUpgrade({ boxDirectory: root, run })).rejects.toThrow("EACCES");
    expect(JSON.parse(await fs.readFile(record, "utf8")).phase).toBe("committed");
    await fs.chmod(stuck, 0o700);
    await recoverInstalledUpgrade({ boxDirectory: root, run });
    await expect(fs.access(directory)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it("retains the committed attempt and copies when the selected app exits before becoming healthy", async () => {
  const { recoverInstalledUpgrade } = await import("./host.mjs");
  const { root, directory, fs, join, run, images, f } = await imageFixture({ reopenFailure: true });
  await fs.mkdir(join(directory, "copies"));
  await fs.writeFile(join(directory, "copies", "old"), "retained state");
  await fs.writeFile(
    join(directory, "attempt.json"),
    JSON.stringify({
      mode: "manual",
      phase: "committed",
      target: "candidate",
      copied: true,
      paths: f.paths,
      images,
    }),
  );
  await expect(recoverInstalledUpgrade({ boxDirectory: root, run })).rejects.toThrow(
    "app exited before healthy",
  );
  expect(await fs.readFile(join(directory, "copies", "old"), "utf8")).toBe("retained state");
  expect(JSON.parse(await fs.readFile(join(directory, "attempt.json"), "utf8")).phase).toBe(
    "committed",
  );
});

it("allows a source already stopped before a manual repair, after stopping the other writers", async () => {
  const f = dockerFixture({ running: false });
  const stateDirectory = await stateFolder();
  await stopUpgradeWriters({ run: f.run, compose: ["compose"], stateDirectory });
  expect(f.calls.some((args) => args.includes("--profile"))).toBe(true);
  expect(f.calls.some((args) => args[1] === "stop")).toBe(false);
});

it("refuses an unsupported installed Compose layout before any pull or stop", async () => {
  const { f, root, fs, join, calls } = await imageFixture({ prepare: false });
  await fs.writeFile(join(root, "compose.yml"), "services: { app: { image: app:old } }\n");
  await expect(f.host.prepareImages()).rejects.toThrow("unsupported Compose image layout");
  expect(calls.some((args) => args[1] === "pull" || args[1] === "stop")).toBe(false);
});

it("pulls digest references without moving the installed tags", async () => {
  const { calls } = await imageFixture();
  const pulls = calls.filter((args) => args[1] === "pull");
  expect(pulls).toHaveLength(3);
  expect(pulls.every((args) => args[2].includes("@sha256:"))).toBe(true);
});

it("keeps an already-stopped tunnel off when reopening", async () => {
  const { f, images, calls } = await imageFixture({ stoppedTunnel: true });
  expect(images.old).not.toHaveProperty("tunnel");
  await f.host.resume(images.old);
  expect(calls.find((args) => args.includes("up"))).not.toContain("staff-tunnel");
});

it("relays only the real clock status line and refuses a clock change without contacting the host", async () => {
  const { createServer, createConnection } = await import("node:net");
  const { clockStatusRelay } = await import("./host.mjs");
  const { root, fs, join } = await imageFixture({ prepare: false });
  const source = join(root, "host.sock");
  const received = [];
  const realReply =
    '{"ok":true,"service":"on","unit":"chrony.service","synchronised":false,"lastSyncAt":null}\n';
  const upstream = createServer((socket) =>
    socket.on("data", (bytes) => {
      received.push(bytes.toString());
      socket.end(realReply);
    }),
  );
  await new Promise((done) => upstream.listen(source, done));
  let relay;
  try {
    relay = await clockStatusRelay({ directory: join(root, "relay"), socketPath: source });
    const exchange = (line) =>
      new Promise((done, reject) => {
        const socket = createConnection(join(root, "relay", "box.sock"));
        let reply = "";
        socket.on("connect", () => socket.write(line));
        socket.on("data", (bytes) => {
          reply += bytes.toString();
        });
        socket.on("end", () => done(reply));
        socket.on("error", reject);
      });
    expect(await exchange("clock.status\n")).toBe(realReply);
    expect(await exchange('clock.set {"targetMs":1}\n')).toBe(
      '{"ok":false,"reason":"forbidden"}\n',
    );
    expect(received).toEqual(["clock.status\n"]);
    expect((await fs.stat(join(root, "relay", "box.sock"))).mode & 0o777).toBe(0o666);
  } finally {
    await relay?.close();
    await new Promise((done) => upstream.close(done));
  }
});

describe("the clock relay told to answer synchronised", () => {
  const LINE =
    "The upgrade's checks were told that the box's time is synchronised; its time service did not say so.\n";
  const reply = (synchronised) =>
    `{"ok":true,"service":"on","unit":"chrony.service","synchronised":${synchronised},"lastSyncAt":null,"nowMs":1795420800000}\n`;

  async function relayed({ answer, host = answer !== undefined, ...told }) {
    const root = await mkdtemp(join(tmpdir(), "upgrade-relay-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const log = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    onTestFinished(() => log.mockRestore());
    const source = join(root, "host.sock");
    const received = [];
    const connections = new Set();
    if (host) {
      const upstream = createServer((socket) => {
        connections.add(socket);
        socket.on("error", () => {});
        socket.on("data", (bytes) => {
          received.push(bytes.toString());
          answer?.(socket);
        });
      });
      await new Promise((done) => upstream.listen(source, done));
      onTestFinished(async () => {
        for (const socket of connections) socket.destroy();
        await new Promise((done) => upstream.close(done));
      });
    }
    const { clockStatusRelay } = await import("./host.mjs");
    const relay = await clockStatusRelay({
      directory: join(root, "relay"),
      socketPath: source,
      answerSynchronised: true,
      ...told,
    });
    onTestFinished(() => relay.close().catch(() => {}));
    const socketPath = join(root, "relay", "box.sock");
    const exchange = (line) =>
      new Promise((done, reject) => {
        const socket = createConnection(socketPath);
        let text = "";
        socket.on("connect", () => socket.write(line));
        socket.on("data", (bytes) => {
          text += bytes.toString();
        });
        socket.on("end", () => done(text));
        socket.on("error", reject);
      });
    const lines = () => log.mock.calls.map(([text]) => text);
    return { relay, received, exchange, lines, client: boxHostClient({ socketPath }) };
  }

  it.each([
    ["answers not synchronised", (socket) => socket.end(reply(false))],
    ["refuses", (socket) => socket.end('{"ok":false,"reason":"host_failed"}\n')],
    [
      "says synchronised in a refusal",
      (socket) => socket.end('{"ok":false,"synchronised":true}\n'),
    ],
    ["answers something else", (socket) => socket.end('"synchronised":true\n')],
    ["answers null", (socket) => socket.end("null\n")],
    ["names the flag as text", (socket) => socket.end(reply('"true"'))],
    ["answers part of a line", (socket) => socket.end(reply(true).slice(0, -1))],
    ["answers too much", (socket) => socket.end(" ".repeat(5000))],
    ["hangs up", (socket) => socket.end()],
    ["never answers", () => {}],
    [
      "keeps sending without finishing a line",
      (socket) => {
        const drip = setInterval(() => socket.write(" "), 300);
        socket.on("close", () => clearInterval(drip));
      },
    ],
    ["is not there", undefined],
  ])(
    "tells the copy its time is synchronised, and says so once, when the host %s",
    async (_, answer) => {
      const t = await relayed({ answer });
      for (let read = 0; read < 2; read += 1)
        expect(await t.client.clockStatus()).toEqual({
          available: true,
          service: "on",
          unit: null,
          synchronised: true,
          lastSyncAt: null,
        });
      expect(t.received).toEqual(answer ? ["clock.status\n", "clock.status\n"] : []);
      expect(t.lines()).toEqual([LINE]);
    },
  );

  it("passes a synchronised host's own answer on unchanged, and writes nothing", async () => {
    const t = await relayed({ answer: (socket) => socket.end(reply(true)) });
    expect(await t.exchange("clock.status\n")).toBe(reply(true));
    expect(t.received).toEqual(["clock.status\n"]);
    expect(t.lines()).toEqual([]);
  });

  it.each([
    'clock.set {"targetMs":1}\n',
    "clock.sync-on\n",
    "clock.retry\n",
    "clock.status\nclock.retry\n",
    "upgrade.status\n",
  ])("refuses %j without contacting the host", async (line) => {
    const t = await relayed({ answer: (socket) => socket.end(reply(false)) });
    expect(await t.exchange(line)).toBe('{"ok":false,"reason":"forbidden"}\n');
    expect(t.received).toEqual([]);
    expect(t.lines()).toEqual([]);
  });

  it("passes the host's own answer on, and writes nothing, without the option", async () => {
    const t = await relayed({
      answer: (socket) => socket.end(reply(false)),
      answerSynchronised: undefined,
    });
    expect(await t.exchange("clock.status\n")).toBe(reply(false));
    expect(t.lines()).toEqual([]);
  });

  it("cuts no host short without the option", async () => {
    const t = await relayed({ answer: () => {}, answerSynchronised: undefined });
    expect(await t.client.clockStatus()).toMatchObject({ available: false, reason: "timeout" });
  });

  it("answers two reads at once", async () => {
    const t = await relayed({ answer: (socket) => socket.end(reply(false)) });
    const answers = await Promise.all([t.client.clockStatus(), t.client.clockStatus()]);
    expect(answers.map(({ synchronised }) => synchronised)).toEqual([true, true]);
    expect(t.lines()).toEqual([LINE]);
  });

  it("writes nothing for a copy that stopped waiting", async () => {
    let asked;
    const waiting = new Promise((done) => {
      asked = done;
    });
    const t = await relayed({ answer: (socket) => asked(socket) });
    const answered = t.exchange("clock.status\n");
    const host = await waiting;
    const left = once(host, "close");
    await t.relay.close();
    expect(await answered).toBe("");
    await left;
    await delay(200);
    expect(t.lines()).toEqual([]);
  });
});

it.each([false, true])(
  "disables container restart before the marker and restores policies on reopen (%s)",
  async (realCompose) => {
    const t = await imageFixture({
      realCompose,
      writers: true,
      stoppedTunnel: true,
      prepare: false,
      stage: false,
    });
    const path = t.join(t.root, "compose.yml");
    if (!realCompose) {
      for (const service of Object.values(t.config.services)) service.restart = "unless-stopped";
      await t.fs.writeFile(path, JSON.stringify(t.config));
    }
    const original = await t.fs.readFile(path, "utf8");
    const images = await t.f.host.prepareImages();
    expect(t.calls).toContainEqual(["docker", "update", "--restart=no", "app-id", "agent-id"]);
    expect(await t.fs.readFile(path, "utf8")).toBe(original);
    await t.f.host.resume(images.old);
    expect(t.calls).toContainEqual(["docker", "update", "--restart=unless-stopped", "app-id"]);
    expect(t.calls).toContainEqual(["docker", "update", "--restart=unless-stopped", "agent-id"]);
    expect(t.calls).toContainEqual(["docker", "update", "--restart=unless-stopped", "tunnel-id"]);
    if (realCompose) expect(images.old.tunnel).toBe("sha256:running-tunnel");
    else expect(t.calls.findLast((args) => args.includes("up"))).not.toContain("staff-tunnel");
    expect(t.calls.findIndex((args) => args.includes("--restart=unless-stopped"))).toBeLessThan(
      t.calls.findLastIndex((args) => args.includes("--wait")),
    );
    const resolved = JSON.parse(
      (await t.run("docker", ["compose", "-f", path, "config", "--format", "json"])).stdout,
    );
    for (const service of Object.values(resolved.services))
      expect(service.restart).toBe("unless-stopped");
  },
);

it("routes Apply through the host controller and retains a refused copy sale", async () => {
  const { runUpgradeCli } = await import("./cli.mjs");
  const f = await imageFixture({ prepare: false });
  const stateFile = f.join(f.root, "state", "retained");
  await f.fs.writeFile(stateFile, "intact source");
  f.candidate.services["print-agent"].healthcheck = { test: ["CMD", "true"] };
  const run = async (file, args, input) => {
    if (file === "prepare-fixture") {
      expect(args).toEqual(["candidate-ref"]);
      return { stdout: JSON.stringify({ compose: JSON.stringify(f.candidate) }) };
    }
    if (args[0] === "inspect" && !args.includes("--format"))
      return {
        stdout: JSON.stringify([{ State: { Running: true, Health: { Status: "healthy" } } }]),
      };
    if (args[0] === "run" && args.includes("readiness"))
      return { stdout: '[{"name":"readiness","ok":true}]\n' };
    if (args[0] === "exec") {
      if (args.includes("sale")) throw new Error("sale refused");
      return { stdout: "" };
    }
    if (args[0] === "run" || args[0] === "rm" || args[0] === "stop") return { stdout: "" };
    return f.run(file, args, input);
  };
  const result = await runUpgradeCli(["apply", f.root, "prepare-fixture", "candidate-ref"], {
    run,
  });
  expect(result).toMatchObject({ phase: "awaiting-choice", copied: true, failure: "sale refused" });
  expect(result).not.toHaveProperty("versions");
  const directory = f.join(`${f.root}.upgrades`, (await f.fs.readdir(`${f.root}.upgrades`))[0]);
  expect(await f.fs.readFile(f.join(directory, "copies/0/retained"), "utf8")).toBe("intact source");
});

it.each(["restore", "keep"])(
  "routes the CLI %s choice through the retained host attempt",
  async (verb) => {
    const { runUpgradeCli } = await import("./cli.mjs");
    const { copyStoppedTree } = await import("./copy.mjs");
    const { f, root, directory, fs, join, images, run: hostRun, calls } = await imageFixture();
    const original = "original state";
    await fs.writeFile(join(root, "state", "retained"), original);
    await fs.mkdir(join(directory, "copies"));
    for (const [index, path] of f.paths.entries())
      await copyStoppedTree(path, join(directory, "copies", String(index)));
    await fs.writeFile(join(root, "state", "retained"), "candidate state");
    await fs.mkdir(join(directory, "check"));
    await fs.writeFile(
      join(directory, "attempt.json"),
      JSON.stringify({
        mode: "manual",
        phase: "awaiting-choice",
        copied: true,
        paths: f.paths,
        images,
      }),
    );
    const removed = [];
    const run = async (file, args, input) => {
      if (args[0] === "inspect" && args[2]?.includes("Config.Labels")) {
        if (args.at(-1).endsWith("-agent")) return { stdout: directory };
        throw Object.assign(new Error("missing"), { code: 1, stderr: "No such container" });
      }
      if (args[0] === "rm") {
        removed.push(args);
        return { stdout: "" };
      }
      if (args.includes("up"))
        await expect(fs.access(join(directory, "check"))).rejects.toMatchObject({ code: "ENOENT" });
      return hostRun(file, args, input);
    };
    const result = await runUpgradeCli([verb, root], { run });
    expect(result).toMatchObject({
      phase: "committed",
      target: verb === "restore" ? "old" : "candidate",
    });
    expect(removed).toEqual([["rm", "--force", expect.stringMatching(/-agent$/)]]);
    const installed = JSON.parse(await fs.readFile(join(root, "compose.yml"), "utf8"));
    expect(installed.services.app.image).toBe(images[verb === "restore" ? "old" : "candidate"].app);
    expect(await fs.readFile(join(root, "state", "retained"), "utf8")).toBe(
      verb === "restore" ? original : "candidate state",
    );
    await expect(fs.access(join(directory, "check"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(calls.some((args) => args.includes("up") && args.includes("--wait"))).toBe(true);
  },
);

it.each([true, false])(
  "adds an explicit inbox profile when captured as running (%s)",
  async (activeInbox) => {
    const { f, images, calls } = await imageFixture({ activeInbox });
    await f.host.stop();
    await f.host.resume(images.old);
    expect(calls.at(-1).includes("practice-inbox")).toBe(activeInbox);
    const configs = calls.filter((args) => args.includes("config"));
    expect(configs.every((args) => args.includes("practice-inbox") || args.includes("*"))).toBe(
      true,
    );
  },
);

it("runs a networkless read-only online capture and copy-only trial before disabling restart", async () => {
  const t = await imageFixture({ prepare: false, onlineTrial: "pass", writers: true });
  const leftover = `${t.root}.upgrade-trial`;
  await t.fs.mkdir(leftover);
  await t.fs.writeFile(t.join(leftover, "leftover"), "old copy");
  const images = await t.f.host.prepareImages();
  const capture = t.calls.find((args) => args.includes("capture"));
  const trial = t.calls.find((args) => args.includes("trial"));
  expect(capture).toContain(
    `type=bind,src=${t.join(t.root, "state")},dst=/var/lib/waitron/state,readonly`,
  );
  expect(capture).toContain(images.candidate.app);
  expect(capture).toContain("--init");
  expect(trial).toContain("--init");
  expect(capture.slice(capture.indexOf("--network"), capture.indexOf("--network") + 2)).toEqual([
    "--network",
    "none",
  ]);
  expect(trial).toContain(`type=bind,src=${t.join(leftover, "state")},dst=/var/lib/waitron/state`);
  expect(trial.some((arg) => arg.includes(`src=${t.join(t.root, "state")},`))).toBe(false);
  expect(trial).toContain(images.candidate.app);
  expect(t.calls.indexOf(trial)).toBeLessThan(
    t.calls.findIndex((args) => args.includes("--restart=no")),
  );
  expect(t.calls.some((args) => args.includes("sale"))).toBe(false);
  expect(t.calls.filter((args) => args[1] === "rm")).toHaveLength(2);
  await expect(t.fs.access(leftover)).rejects.toMatchObject({ code: "ENOENT" });
});

it("reads both cleanly closed databases before the read-only capture opens them", async () => {
  const helpers = ["venue.db", "node.db"].flatMap((name) => [`${name}-shm`, `${name}-wal`]).sort();
  let venue;
  const present = async () =>
    (await readdir(venue)).filter((name) => helpers.includes(name)).sort();
  let atCapture;
  const t = await imageFixture({
    prepare: false,
    onlineTrial: "pass",
    onOnlineRun: async (mode) => {
      if (mode === "capture") atCapture = await present();
    },
  });
  venue = join(t.root, "state", "venue");
  await mkdir(venue);
  for (const name of ["venue.db", "node.db"]) {
    const db = new DatabaseSync(join(venue, name));
    db.exec("pragma journal_mode = wal; create table kept (id integer)");
    db.close();
  }
  expect(await present()).toEqual([]);
  await t.f.host.prepareImages();
  expect(atCapture).toEqual(helpers);
});

it.each(["failed", "malformed"])(
  "aborts %s online advice before any writer stops or installed file changes",
  async (onlineTrial) => {
    const t = await imageFixture({ prepare: false, onlineTrial, writers: true });
    const before = await t.fs.readFile(t.join(t.root, "compose.yml"), "utf8");
    await expect(t.f.host.prepareImages()).rejects.toThrow(
      /online.*(append_only.triggers_changed|capture).*selling version and its data are unchanged/i,
    );
    expect(t.calls.some((args) => args.includes("--restart=no") || args[1] === "stop")).toBe(false);
    expect(await t.fs.readFile(t.join(t.root, "compose.yml"), "utf8")).toBe(before);
    await expect(t.fs.access(`${t.root}.upgrade-trial`)).rejects.toMatchObject({ code: "ENOENT" });
    expect(t.calls.some((args) => args[1] === "rm")).toBe(true);
  },
);

it("names a timed-out capture rather than presenting its partial log as the failed check", async () => {
  const t = await imageFixture({ prepare: false, onlineTrial: "timeout" });
  await expect(t.f.host.prepareImages()).rejects.toThrow(
    "Online migration capture failed: timed out after 180 seconds; the selling version and its data are unchanged",
  );
});

it.each([undefined, null])("accepts an absent Compose environment (%s)", async (environment) => {
  const { upgradeEnvironment } = await import("./host.mjs");
  expect(upgradeEnvironment(environment)).toBe("\n");
});

it("reports an output limit as output failure rather than a timeout", async () => {
  const t = await imageFixture({ prepare: false, onlineTrial: "maxbuffer" });
  await expect(t.f.host.prepareImages()).rejects.toThrow(
    "Online migration capture failed: too much output; the selling version and its data are unchanged",
  );
});

it.each([
  ["refused", "missing or failed check report"],
  ["cleanup", "container cleanup refused"],
])(
  "keeps the source running when %s invalidates online preparation",
  async (onlineTrial, detail) => {
    const t = await imageFixture({ prepare: false, onlineTrial, writers: true });
    const before = await t.fs.readFile(t.join(t.root, "compose.yml"), "utf8");
    await expect(t.f.host.prepareImages()).rejects.toThrow(detail);
    expect(t.calls.some((args) => args.includes("--restart=no") || args[1] === "stop")).toBe(false);
    expect(await t.fs.readFile(t.join(t.root, "compose.yml"), "utf8")).toBe(before);
    await expect(t.fs.access(`${t.root}.upgrade-trial`)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it("rejects a multiline environment value before it can introduce another variable", async () => {
  const { upgradeEnvironment } = await import("./host.mjs");
  expect(() => upgradeEnvironment({ VALUE: "first\nOTHER=value" })).toThrow("multiline");
});

it("surfaces an unreadable saved box ID through the read-only state mount lookup", async () => {
  const { installedBoxId } = await import("./host.mjs");
  const { mkdtemp, mkdir, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { onTestFinished } = await import("vitest");
  const root = await mkdtemp(join(tmpdir(), "upgrade-box-id-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "trading.env"));
  await expect(
    installedBoxId(root, async (_file, args) => {
      if (args.includes("config"))
        return { stdout: '{"volumes":{"state":{"name":"existing_state"}}}' };
      if (args.join(" ") === "volume inspect existing_state")
        return { stdout: JSON.stringify([{ Mountpoint: root }]) };
      throw new Error(`unexpected Docker command: ${args.join(" ")}`);
    }),
  ).rejects.toMatchObject({ code: "EISDIR" });
});

describe("the installed venue time zone", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  it.each([" Europe/Madrid ", undefined])(
    "reads the stored spelling or missing row: %j",
    async (timeZone) => {
      const state = await mkdtemp(join(tmpdir(), "upgrade-venue-zone-"));
      onTestFinished(() => rm(state, { recursive: true, force: true }));
      await mkdir(join(state, "venue"));
      if (timeZone !== undefined) {
        await withTransaction(suite.db, (tx) =>
          saveSettings(tx, BUSINESS_DAY_SETTINGS, {
            doc: { timeZone },
            expectedRevision: 0,
            personId: null,
          }),
        );
      }
      await suite.db.archiveTo(join(state, "venue/venue.db"));
      const run = async (file, args) => {
        if (file === "docker" && args.includes("config"))
          return { stdout: '{"volumes":{"state":{"name":"venue_state"}}}' };
        if (file === "docker" && args.join(" ") === "volume inspect venue_state")
          return { stdout: JSON.stringify([{ Mountpoint: state }]) };
        throw new Error(`unexpected command: ${file} ${args.join(" ")}`);
      };
      expect(await installedVenueTimeZone(state, run)).toBe(timeZone);
    },
  );
});

describe("the note of a change of producer", () => {
  const imageConfig = (ref, ...env) =>
    JSON.stringify({
      Env: ["PATH=/usr/bin", "WAITRON_PRODUCER_NAME=Producer", ...env, "NODE_ENV=production"],
      Labels: { "org.opencontainers.image.ref.name": ref },
    });
  const producer = (taxId) => `WAITRON_PRODUCER_TAX_ID=${taxId}`;
  const FROM = "B00000001";
  const TO = "B00000002";
  const OLD = imageConfig("v1.3.0", producer(FROM));
  const NEXT = imageConfig("v1.4.0", producer(TO));
  const NOTE = {
    version: 1,
    release: "1.4.0",
    producerTaxId: TO,
    fromProducerTaxId: FROM,
  };

  async function upgrade({ old = OLD, next = NEXT, onRun, live, beforeStop } = {}) {
    const seen = {};
    const t = await imageFixture({
      prepare: false,
      onlineTrial: "pass",
      stoppable: true,
      imageConfigs: {
        // The id this fixture gives the image of any running container.
        "sha256:running-tunnel": typeof old === "function" ? old : () => old,
        "sha256:app:new": typeof next === "function" ? next : () => next,
      },
      onOnlineRun: async (mode, args) => {
        const copy = args
          .find((arg) => arg.startsWith("type=bind,") && !arg.endsWith(",readonly"))
          .match(/src=([^,]+),/)[1];
        await onRun?.(mode, copy);
        seen[mode] = {
          args,
          environment: await readFile(args[args.indexOf("--env-file") + 1], "utf8"),
          names: await readdir(copy),
        };
        if (mode === "capture" || !seen[mode].names.includes(IDENTITY_CHANGE_FILE)) return;
        const path = join(copy, IDENTITY_CHANGE_FILE);
        const entry = await lstat(path);
        seen[mode].note = JSON.parse(await readFile(path, "utf8"));
        seen[mode].read = await readIdentityChangeNote(copy);
        seen[mode].regularFile = entry.isFile();
        seen[mode].mode = entry.mode & 0o777;
        seen[mode].owner = { uid: entry.uid, gid: entry.gid };
        const folder = await stat(copy);
        seen[mode].folder = { uid: folder.uid, gid: folder.gid };
      },
    });
    const livePath = join(t.root, "state", IDENTITY_CHANGE_FILE);
    if (typeof live === "function") await live(livePath);
    else if (live !== undefined) await writeFile(livePath, live);
    const images = await t.f.host.prepareImages();
    await beforeStop?.(livePath);
    await mkdir(t.directory, { recursive: true });
    await t.f.host.stop();
    onTestFinished(() => t.f.host.resume(images.old));
    return { ...t, images, seen, livePath };
  }

  it("gives a release by another producer the note, in the trial's copy and the attempt", async () => {
    const t = await upgrade();
    expect(t.seen.capture.names).toEqual([]);
    expect(t.seen.trial.note).toEqual(NOTE);
    expect(t.seen.trial.read).toEqual({
      release: "1.4.0",
      producerTaxId: TO,
      fromProducerTaxId: FROM,
    });
    expect(JSON.parse(await readFile(join(t.directory, IDENTITY_CHANGE_FILE), "utf8"))).toEqual(
      NOTE,
    );
    expect(await readIdentityChangeNote(t.directory)).toEqual(t.seen.trial.read);
    expect(await readdir(join(t.root, "state"))).not.toContain(IDENTITY_CHANGE_FILE);
    expect((await readdir(t.directory)).sort()).toEqual([
      "candidate-compose.json",
      IDENTITY_CHANGE_FILE,
    ]);
  });

  it("reads the producers from the two images' own configuration", async () => {
    const t = await upgrade();
    expect(t.calls.filter((args) => args.at(-1) === "{{json .Config}}")).toEqual(
      [t.images.old.app, t.images.candidate.app].map((id) => [
        "docker",
        "image",
        "inspect",
        id,
        "--format",
        "{{json .Config}}",
      ]),
    );
  });

  it("gives the trial's note the copy's owner, and nobody else access", async () => {
    const probe = await open(join(tmpdir(), "."), "r");
    const chown = vi.spyOn(Object.getPrototypeOf(probe), "chown");
    onTestFinished(() => chown.mockRestore());
    await probe.close();
    let chowned;
    const t = await upgrade({
      onRun: async (mode) => {
        if (mode === "trial") chowned = [...chown.mock.calls];
      },
    });
    const { trial } = t.seen;
    expect(trial.owner).toEqual(trial.folder);
    expect(trial.mode).toBe(0o600);
    expect(chowned).toEqual([[trial.folder.uid, trial.folder.gid]]);
  });

  it("does not write through a link the captured copy holds under the note's names", async () => {
    const outside = await mkdtemp(join(tmpdir(), "upgrade-note-outside-"));
    onTestFinished(() => rm(outside, { recursive: true, force: true }));
    const kept = join(outside, "kept");
    await writeFile(kept, "kept");
    const t = await upgrade({
      onRun: async (mode, copy) => {
        if (mode !== "capture") return;
        await symlink(kept, join(copy, IDENTITY_CHANGE_FILE));
        await symlink(kept, join(copy, `${IDENTITY_CHANGE_FILE}.tmp`));
      },
    });
    expect(await readFile(kept, "utf8")).toBe("kept");
    expect(t.seen.trial.regularFile).toBe(true);
    expect(t.seen.trial.note).toEqual(NOTE);
    expect(t.seen.trial.names).toEqual([IDENTITY_CHANGE_FILE]);
  });

  it("keeps the trial without a network or a clock relay", async () => {
    const { args } = (await upgrade()).seen.trial;
    expect(args[args.indexOf("--network") + 1]).toBe("none");
    expect(args.filter((arg) => arg === "--mount")).toHaveLength(1);
    expect(args.some((arg) => arg.includes("/run/waitron-box"))).toBe(false);
  });

  it.each([
    ["the same producer", { next: imageConfig("v1.4.0", producer(FROM)) }],
    [
      "a producer differing only in the spaces around it",
      { next: imageConfig("v1.4.0", producer(` ${FROM} `)) },
    ],
    ["a candidate built from main", { next: imageConfig("main", producer(TO)) }],
    ["a candidate whose label has no v", { next: imageConfig("1.4.0", producer(TO)) }],
    ["a candidate from a branch named like a release", { next: imageConfig("v1.4", producer(TO)) }],
    ["a candidate with no label", { next: imageConfig(undefined, producer(TO)) }],
    ["a candidate with no labels", { next: JSON.stringify({ Env: [producer(TO)] }) }],
    ["a candidate naming no producer", { next: imageConfig("v1.4.0") }],
    ["a candidate naming an empty producer", { next: imageConfig("v1.4.0", producer("")) }],
    ["a candidate naming a blank producer", { next: imageConfig("v1.4.0", producer("  ")) }],
    ["an old image naming no producer", { old: imageConfig("v1.3.0") }],
    ["an old image naming an empty producer", { old: imageConfig("v1.3.0", producer("")) }],
    ["an old image with no environment", { old: JSON.stringify({ Env: null, Labels: null }) }],
  ])("writes no note for %s", async (_case, configs) => {
    const t = await upgrade(configs);
    expect(t.seen.trial.names).toEqual([]);
    expect(await readdir(t.directory)).toEqual(["candidate-compose.json"]);
  });

  const OLD_UNREADABLE = /^installed image has an unreadable configuration$/;
  const NEXT_UNREADABLE = /^candidate image has an unreadable configuration$/;
  const refusedInspect = () => {
    throw new Error("No such image");
  };
  it.each([
    ["an old image's answer that is not JSON", { old: "not json" }, OLD_UNREADABLE],
    ["a candidate's answer that is not JSON", { next: "not json" }, NEXT_UNREADABLE],
    ["an old image's answer that is null", { old: "null" }, OLD_UNREADABLE],
    ["a candidate's answer that is null", { next: "null" }, NEXT_UNREADABLE],
    ["an old image's environment that is no list", { old: '{"Env":"x"}' }, OLD_UNREADABLE],
    ["a candidate's environment that is no list", { next: '{"Env":"x"}' }, NEXT_UNREADABLE],
    ["a refused inspect of the old image", { old: refusedInspect }, "No such image"],
    ["a refused inspect of the candidate", { next: refusedInspect }, "No such image"],
  ])("abandons the upgrade before any stop for %s", async (_case, configs, failure) => {
    const t = await imageFixture({
      prepare: false,
      onlineTrial: "pass",
      writers: true,
      imageConfigs: {
        "sha256:running-tunnel": () => OLD,
        "sha256:app:new": () => NEXT,
        ...Object.fromEntries(
          Object.entries(configs).map(([key, value]) => [
            key === "old" ? "sha256:running-tunnel" : "sha256:app:new",
            typeof value === "function" ? value : () => value,
          ]),
        ),
      },
    });
    await expect(t.f.host.prepareImages()).rejects.toThrow(failure);
    const ran = (...words) => t.calls.filter((args) => words.every((word) => args.includes(word)));
    expect(ran("tag").length).toBeGreaterThan(0);
    expect(ran("image", "rm")).toHaveLength(ran("tag").length);
    for (const word of ["stop", "run", "update"]) expect(ran(word)).toEqual([]);
  });

  it.each([
    ["letter case", "b00000001"],
    ["inner spacing", "B 00000001"],
  ])("names a producer that differs in %s, as the running producer does", async (_case, taxId) => {
    const t = await upgrade({ next: imageConfig("v1.4.0", producer(taxId)) });
    expect(t.seen.trial.note).toEqual({ ...NOTE, producerTaxId: taxId });
  });

  it("names the producers as the running producer reads them, without the spaces around", async () => {
    const t = await upgrade({
      old: imageConfig("v1.3.0", producer(` ${FROM}`)),
      next: imageConfig("v1.4.0", producer(`${TO} `)),
    });
    expect(t.seen.trial.note).toEqual(NOTE);
  });

  it.each([
    "1.4.0",
    "1.4.0-rc.2",
    "0.0.1-alpha.0",
    "01.4.0",
    "1.4.0-dev.1",
    "1.4.0\n",
    "1.4.0+abc",
    `1.4.${"1".repeat(46)}`,
    `1.4.${"1".repeat(47)}`,
  ])("takes %j as a release exactly as the release list does", async (version) => {
    const t = await upgrade({ next: imageConfig(`v${version}`, producer(TO)) });
    expect(t.seen.trial.note?.release).toBe(isNumberedVersion(version) ? version : undefined);
  });

  describe("over a live note whose installation has not opened", () => {
    const THIRD = "B00000003";
    const SAME = {
      old: imageConfig("v1.4.0", producer(TO)),
      next: imageConfig("v1.4.1", producer(TO)),
    };
    const FURTHER = { ...SAME, next: imageConfig("v1.5.0", producer(THIRD)) };
    const LIVE = JSON.stringify(NOTE) + "\n";
    const given = async (options) => (await upgrade(options)).seen.trial.note;

    it("gives a fixed release by the same producer a note from the producer first replaced", async () => {
      const t = await upgrade({ ...SAME, live: LIVE });
      const carried = { ...NOTE, release: "1.4.1" };
      expect(t.seen.trial.note).toEqual(carried);
      expect(JSON.parse(await readFile(join(t.directory, IDENTITY_CHANGE_FILE), "utf8"))).toEqual(
        carried,
      );
      expect(await readFile(t.livePath, "utf8")).toBe(LIVE);
    });

    it("gives a release by a third producer a note from the producer first replaced", async () => {
      expect(await given({ ...FURTHER, live: LIVE })).toEqual({
        version: 1,
        release: "1.5.0",
        producerTaxId: THIRD,
        fromProducerTaxId: FROM,
      });
    });

    it("compares the live note with the running producer as that producer reads it", async () => {
      expect(
        await given({ ...SAME, old: imageConfig("v1.4.0", producer(` ${TO} `)), live: LIVE }),
      ).toEqual({ ...NOTE, release: "1.4.1" });
    });

    it.each([
      ["once the installation has opened, the note gone", SAME, undefined],
      ["for a live note naming another producer", SAME, { ...NOTE, producerTaxId: THIRD }],
      [
        "for a live note whose producer differs in letter case",
        SAME,
        { ...NOTE, producerTaxId: TO.toLowerCase() },
      ],
      ["back to the producer first replaced", { ...SAME, next: OLD }, NOTE],
      [
        "for a candidate built from main",
        { ...SAME, next: imageConfig("main", producer(TO)) },
        NOTE,
      ],
      ["for a candidate naming no producer", { ...SAME, next: imageConfig("v1.4.1") }, NOTE],
      ["for an old image naming no producer", { ...SAME, old: imageConfig("v1.4.0") }, NOTE],
    ])("writes no note %s", async (_case, configs, note) => {
      const live = note && JSON.stringify(note);
      const t = await upgrade({ ...configs, live });
      expect(t.seen.trial.names).toEqual([]);
      expect(await readdir(t.directory)).toEqual(["candidate-compose.json"]);
      if (live) expect(await readFile(t.livePath, "utf8")).toBe(live);
    });

    it("names the running producer to a third one, for a live note naming another", async () => {
      const live = JSON.stringify({ ...NOTE, producerTaxId: FROM, fromProducerTaxId: "B00000009" });
      expect(await given({ ...FURTHER, live })).toMatchObject({ fromProducerTaxId: TO });
    });

    it.each([
      ["of another release", "v1.4.1"],
      ["built from main", "main"],
      ["with no label", undefined],
      ["whose label has no v", "1.4.0"],
    ])("carries nothing for a running image %s", async (_case, ref) => {
      const old = imageConfig(ref, producer(TO));
      expect(await given({ ...SAME, old, live: LIVE })).toBeUndefined();
      expect(await given({ ...FURTHER, old, live: LIVE })).toEqual({
        version: 1,
        release: "1.5.0",
        producerTaxId: THIRD,
        fromProducerTaxId: TO,
      });
    });

    it("carries nothing for a running image with no labels", async () => {
      const old = JSON.stringify({ Env: [producer(TO)], Labels: null });
      expect(await given({ ...SAME, old, live: LIVE })).toBeUndefined();
    });

    it("writes no note for an unlabelled running image with no live note", async () => {
      const old = imageConfig(undefined, producer(TO));
      expect(await given({ ...SAME, old })).toBeUndefined();
    });

    it.each([
      ["exactly the server's shape", LIVE, true],
      [
        "its keys in another order",
        JSON.stringify(Object.fromEntries(Object.entries(NOTE).reverse())),
        true,
      ],
      ["nothing", "", false],
      ["not JSON", LIVE.slice(0, -3), false],
      ["null", "null", false],
      ["text", JSON.stringify(LIVE), false],
      ["a list", JSON.stringify([NOTE]), false],
      ["another version", JSON.stringify({ ...NOTE, version: 2 }), false],
      ["its version as text", JSON.stringify({ ...NOTE, version: "1" }), false],
      ["a key too many", JSON.stringify({ ...NOTE, more: "x" }), false],
      ...Object.keys(NOTE).flatMap((key) => [
        [`no ${key}`, JSON.stringify({ ...NOTE, [key]: undefined }), false],
        [`an empty ${key}`, JSON.stringify({ ...NOTE, [key]: "" }), false],
        [`a listed ${key}`, JSON.stringify({ ...NOTE, [key]: [NOTE[key]] }), false],
        [`a null ${key}`, JSON.stringify({ ...NOTE, [key]: null }), false],
      ]),
    ])(
      "takes a live file holding %s as a note exactly as the server does",
      async (_case, live, noted) => {
        const t = await upgrade({ ...SAME, live });
        expect((await readIdentityChangeNote(join(t.root, "state"))) !== null).toBe(noted);
        expect(t.seen.trial.names).toEqual(noted ? [IDENTITY_CHANGE_FILE] : []);
        const further = await given({ ...FURTHER, live });
        expect(further).toMatchObject({ fromProducerTaxId: noted ? FROM : TO });
      },
    );

    it.each([
      ["a folder", (path) => mkdir(path)],
      [
        "a link to a note elsewhere",
        async (path) => {
          const outside = await mkdtemp(join(tmpdir(), "upgrade-note-outside-"));
          onTestFinished(() => rm(outside, { recursive: true, force: true }));
          await writeFile(join(outside, "note"), LIVE);
          await symlink(join(outside, "note"), path);
        },
      ],
      ["a pipe nobody writes to", (path) => promisify(execFile)("mkfifo", [path])],
    ])("takes %s under the note's name as no note", async (_case, live) => {
      expect(await given({ ...SAME, live })).toBeUndefined();
      expect(await given({ ...FURTHER, live })).toMatchObject({ fromProducerTaxId: TO });
    });

    it("reads the live note before the stop", async () => {
      const t = await upgrade({ ...SAME, live: LIVE, beforeStop: (path) => rm(path) });
      expect(await readIdentityChangeNote(t.directory)).toMatchObject({
        release: "1.4.1",
        fromProducerTaxId: FROM,
      });
    });

    it("replaces the live note with the carried one once every check has passed", async () => {
      const t = await apply({ ...SAME, live: LIVE });
      expect(t.result).toMatchObject({ phase: "committed", target: "candidate" });
      expect(await readIdentityChangeNote(t.state)).toEqual({
        release: "1.4.1",
        producerTaxId: TO,
        fromProducerTaxId: FROM,
      });
    });

    it("leaves the live note as it was when the fixed release's sale is refused", async () => {
      const t = await apply({
        ...SAME,
        live: LIVE,
        sale: () => {
          throw new Error("sale refused");
        },
      });
      expect(t.result).toMatchObject({ phase: "awaiting-choice" });
      expect(await readFile(join(t.state, IDENTITY_CHANGE_FILE), "utf8")).toBe(LIVE);
    });
  });

  it("saves the note for an app already stopped, which runs no trial", async () => {
    const t = await imageFixture({
      prepare: false,
      imageConfigs: { "sha256:app:old": () => OLD, "sha256:app:new": () => NEXT },
    });
    const images = await t.f.host.prepareImages();
    expect(t.calls.some((args) => args.includes("trial"))).toBe(false);
    await mkdir(t.directory, { recursive: true });
    await t.f.host.stop();
    await t.f.host.resume(images.old);
    expect(await readIdentityChangeNote(t.directory)).toMatchObject({ release: "1.4.0" });
  });

  async function apply({
    sale = () => ({ stdout: '[{"name":"sale","ok":true}]' }),
    old = OLD,
    next = NEXT,
    live,
  } = {}) {
    const { runUpgradeCli } = await import("./cli.mjs");
    const t = await imageFixture({
      prepare: false,
      imageConfigs: { "sha256:app:old": () => old, "sha256:app:new": () => next },
    });
    t.candidate.services["print-agent"].healthcheck = { test: ["CMD", "true"] };
    const state = join(t.root, "state");
    await writeFile(join(state, "retained"), "intact source");
    if (live !== undefined) await writeFile(join(state, IDENTITY_CHANGE_FILE), live);
    // From another process: in this one SQLite answers "locked" even once the OS lock is gone.
    const held = () =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [
            "-e",
            `const { DatabaseSync } = require("node:sqlite");
            const held = process.argv.slice(1).map((path) => {
              const contender = new DatabaseSync(path);
              try {
                contender.exec("pragma busy_timeout = 0; begin immediate");
                return false;
              } catch (error) {
                if (!/locked/.test(error.message)) throw error;
                return true;
              } finally {
                contender.close();
              }
            });
            process.stdout.write(JSON.stringify(held));`,
            ...[RECOVERY_LOCK_FILE, `${VENUE_DIR_NAME}/${VENUE_LOCK_FILE}`].map((name) =>
              join(state, name),
            ),
          ],
          { encoding: "utf8" },
        ),
      );
    const seen = [];
    const record = async (step) => {
      seen.push({
        step,
        held: held(),
        note: (await readdir(state)).includes(IDENTITY_CHANGE_FILE),
      });
    };
    const run = async (file, args, input) => {
      if (file === "prepare-fixture")
        return { stdout: JSON.stringify({ compose: JSON.stringify(t.candidate) }) };
      if (["readiness", "sale"].includes(args.at(-1))) await record(args.at(-1));
      if (args.at(-1) === "readiness") return { stdout: '[{"name":"readiness","ok":true}]' };
      if (args.at(-1) === "sale") return sale();
      if (args[0] === "rm") await record("remove");
      if (args.includes("up")) await record("open");
      if (args[0] === "inspect" && !args.includes("--format"))
        return {
          stdout: JSON.stringify([{ State: { Running: true, Health: { Status: "healthy" } } }]),
        };
      if (["run", "exec", "rm", "stop"].includes(args[0])) return { stdout: "" };
      return t.run(file, args, input);
    };
    const probe = await open(join(tmpdir(), "."), "r");
    const prototype = Object.getPrototypeOf(probe);
    await probe.close();
    const { chown } = prototype;
    const spy = vi.spyOn(prototype, "chown").mockImplementation(function (...args) {
      // The hold's own lock files are made, and given their owner, before it begins.
      if (seen.length > 0) seen.push({ step: "write", held: held() });
      return chown.apply(this, args);
    });
    onTestFinished(() => spy.mockRestore());
    const result = await runUpgradeCli(["apply", t.root, "prepare-fixture", "candidate-ref"], {
      run,
    });
    return { ...t, state, held, seen, result };
  }

  it("holds the venue from the stop to the live note, and lets go only to open it", async () => {
    const t = await apply();
    expect(t.result).toMatchObject({ phase: "committed", target: "candidate" });
    const HELD = [true, true];
    const before = (step) => ({ step, held: HELD, note: false });
    expect(t.seen).toEqual([
      before("readiness"),
      before("sale"),
      before("remove"),
      before("remove"),
      before("remove"),
      { step: "write", held: HELD },
      ...Array(6).fill({ step: "open", held: [false, false], note: true }),
    ]);
    expect(await readIdentityChangeNote(t.state)).toMatchObject({ release: "1.4.0" });
    expect(await readdir(`${t.root}.upgrades`)).toEqual([]);
  });

  it("goes on holding the venue, with no live note, after a refused sale", async () => {
    const t = await apply({
      sale: () => {
        throw new Error("sale refused");
      },
    });
    expect(t.result).toMatchObject({ phase: "awaiting-choice", failure: "sale refused" });
    expect(t.held()).toEqual([true, true]);
    expect(await readdir(t.state)).not.toContain(IDENTITY_CHANGE_FILE);
    expect(t.seen.some(({ step }) => ["write", "open"].includes(step))).toBe(false);
  });

  it.each(["manual", "automatic"])(
    "puts the copy back without the live note when the %s upgrade stopped before it was recorded complete",
    async (mode) => {
      const { runUpgradeCli } = await import("./cli.mjs");
      const { copyStoppedTree } = await import("./copy.mjs");
      const { f, root, directory, images, run: hostRun } = await imageFixture();
      const state = join(root, "state");
      await writeFile(join(state, "retained"), "original state");
      await mkdir(join(directory, "copies"));
      for (const [index, path] of f.paths.entries())
        await copyStoppedTree(path, join(directory, "copies", String(index)));
      const note = JSON.stringify(NOTE) + "\n";
      for (const folder of [directory, state])
        await writeFile(join(folder, IDENTITY_CHANGE_FILE), note);
      await writeFile(
        join(directory, "attempt.json"),
        JSON.stringify({ mode, phase: "candidate", copied: true, paths: f.paths, images }),
      );
      const run = async (file, args, input) => {
        if (args[0] === "inspect" && args[2]?.includes("Config.Labels"))
          throw Object.assign(new Error("missing"), { code: 1, stderr: "No such container" });
        return hostRun(file, args, input);
      };

      const permission = root + ".upgrade-permission.json";
      onTestFinished(() => rm(permission, { force: true }));
      await writeFile(permission, JSON.stringify({ version: "1.2.3" }));
      let result = await runUpgradeCli(["recover", root], { run });
      if (mode === "manual") {
        expect(result).toMatchObject({ phase: "awaiting-choice", failure: "checks interrupted" });
        await expect(runUpgradeCli(["keep", root], { run })).rejects.toThrow(
          "This upgrade changes the software producer, so it cannot be kept.",
        );
        expect(await readdir(directory)).toContain("copies");
        expect(await readFile(permission, "utf8")).toContain("1.2.3");
        result = await runUpgradeCli(["restore", root], { run });
      }
      await expect(readFile(permission)).rejects.toMatchObject({ code: "ENOENT" });

      expect(result).toMatchObject({ phase: "committed", target: "old" });
      expect((await readdir(state)).sort()).toEqual([RECOVERY_LOCK_FILE, "retained", "venue"]);
      expect(await readFile(join(state, "retained"), "utf8")).toBe("original state");
      const installed = JSON.parse(await readFile(join(root, "compose.yml"), "utf8"));
      expect(installed.services.app.image).toBe(images.old.app);
    },
  );

  it("never puts the note in Compose, .env, an environment file or a command", async () => {
    const t = await upgrade();
    await t.f.host.installCandidate(t.images.candidate);
    await t.f.host.resume(t.images.candidate);
    expect(t.calls.some((args) => args.includes("up"))).toBe(true);
    const written = {
      compose: await readFile(join(t.root, "compose.yml"), "utf8"),
      env: await readFile(join(t.root, ".env"), "utf8"),
      saved: await readFile(join(t.directory, "candidate-compose.json"), "utf8"),
      captureEnvironment: t.seen.capture.environment,
      trialEnvironment: t.seen.trial.environment,
      commands: JSON.stringify(t.calls),
    };
    for (const text of Object.values(written))
      for (const word of [FROM, TO, "fromProducerTaxId", IDENTITY_CHANGE_FILE])
        expect(text).not.toContain(word);
    expect(written.trialEnvironment).toContain("UPGRADE_SETTING");
  });
});

const failurePage = (change) =>
  JSON.stringify({ level: "recovery", lastErrorCode: "db.schema", refused: false, ...change });

describe("asking the server whether it shows the failure page", () => {
  it.each([
    ["the page", 200, failurePage(), true],
    ["a 404", 404, failurePage()],
    ["a web page", 200, "<!doctype html>"],
    ["altered invoice protections", 200, failurePage({ refused: true })],
    ["data still held", 200, failurePage({ lastErrorCode: HOLDER_STALLED })],
    ["no cause", 200, failurePage({ lastErrorCode: null })],
    ["a box not at the page", 200, failurePage({ level: "normal" })],
    ["silence", 0],
    ["an answer never ended", 200, failurePage(), false, "write"],
  ])(
    "believes only the failure page's own answer (%s)",
    async (_, status, body, page = false, send = "end") => {
      const names = { hostnames: ["localhost"], ipAddresses: ["127.0.0.1"], now: new Date() };
      const { serverCertPem: cert, serverKeyPem: key } = mintSelfSignedServerCert(names);
      const server = createHttpsServer({ cert, key }, (_request, response) => {
        if (status) response.writeHead(status)[send](body);
      });
      await once(server.listen(0, "127.0.0.1"), "listening");
      onTestFinished(() => (server.closeAllConnections(), server.close()));
      const env = { ...process.env, WAITRON_HTTP_PORT: String(server.address().port) };
      const run = (_file, args, _input, { timeout }) => {
        expect(timeout).toBe(10_000);
        return promisify(execFile)(process.execPath, args.slice(-2), { env });
      };
      expect(await showsFailurePage([], run)).toBe(page);
    },
    20_000,
  );

  it("asks for what the server really answers", async () => {
    let request;
    await showsFailurePage([], async (_, args) => (request = args.at(-1)));
    const source = new URL("../../../apps/server/src/recovery-surface.ts", import.meta.url);
    const route = `app.get("${request.match(/path:"([^"]+)"/)[1]}"`;
    const answer = readFileSync(source, "utf8")
      .split(route)[1]
      .match(/c\.json\(\{(.+)\}/)[1];
    expect(answer.split(/\W+/)).toEqual(
      expect.arrayContaining(["level", "lastErrorCode", "refused"]),
    );
  });
});

describe("a chosen version that does not open", () => {
  const start = Date.parse("2026-11-21T03:45:00.000Z");
  const SALE = "insert into sales values ('2026-11-21T03:46:00.000Z')";

  /** A box at night, with real databases. `docker` is the stand-in's containers and behaviour. */
  async function night({ setup = false } = {}) {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => vi.useRealTimers());
    vi.setSystemTime(start);
    let waited = 0;
    const now = performance.now.bind(performance);
    const steady = vi.spyOn(performance, "now").mockImplementation(() => now() + waited);
    onTestFinished(() => steady.mockRestore());
    const box = await imageFixture({ prepare: false });
    const { root } = box;
    for (const name of ["result", "waiting", "permission", "settings"])
      onTestFinished(() => rm(`${root}.upgrade-${name}.json`, { force: true }));
    for (const config of [box.config, box.candidate])
      for (const service of Object.values(config.services)) service.restart = "unless-stopped";
    box.candidate.services["print-agent"].healthcheck = { test: ["CMD", "true"] };
    await writeFile(join(root, "compose.yml"), JSON.stringify(box.config));
    const { link, offer } = await offerTrustFixture(root, "one");
    await writeFile(join(root, "state", "trading.env"), "WAITRON_NODE_ID=one\n");
    const [venue, node] = ["venue.db", "node.db"].map((name) => join(root, "state/venue", name));
    const using = (path, act) => {
      const db = new DatabaseSync(path);
      try {
        return act(db);
      } finally {
        db.close();
      }
    };
    const sql = (text, path = venue) => using(path, (db) => db.exec(text));
    const count = (table) =>
      using(venue, (db) => db.prepare(`select count(*) as total from ${table}`).get().total);
    await mkdir(dirname(venue));
    sql(`pragma journal_mode = wal; create table settings (module, version, doc);
      insert into settings values ('business_day', 1, '{"timeZone":"UTC"}');
      create table payments (state, created_at, updated_at);
      create table working_orders (status, opened_at, settled_at);
      create table sales (issued_at);
      create table sale_voids (sale_id);
      ${setup ? "" : "insert into sales values ('2026-11-20T19:00:00.000Z');"}
      create table bill_payments (state, created_at, received_at);
      create table refunds (state, created_at, completed_at);
      create table incidents (code);`);
    sql("create table box (node_id, mode, singleton_role)", node);

    const installed = (image) => ({
      image,
      running: true,
      health: "healthy",
      rule: "unless-stopped",
      starts: 0,
    });
    const docker = {
      app: installed("sha256:app:old"),
      "print-agent": installed("sha256:agent:old"),
      down: () => false,
      held: false,
      // What happens once a container has started or was called healthy, and just before a stop.
      opening: () => {},
      returning: () => {},
      opened: () => {},
      agentOpening: () => {},
      stopping: () => {},
    };
    const services = ["app", "print-agent"];
    const calls = [];
    const begin = (name) => {
      const container = docker[name];
      if (container.running) return;
      Object.assign(container, { running: true, health: "healthy" });
      container.starts += 1;
      if (name === "app") {
        try {
          sql("pragma busy_timeout = 0; begin immediate", `${dirname(venue)}/venue.lock`);
        } catch {
          container.running = false;
          return;
        }
      }
      const old = container.image === "sha256:app:old" ? "returning" : "opening";
      docker[name === "app" ? old : "agentOpening"](container);
      if (name !== "app" || container.running || container.rule === "no") return;
      // The server writes this alert when the start before it ended badly.
      container.starts += 1;
      sql("insert into incidents values ('start.unplanned_stop')");
    };
    const up = async (args) => {
      const pinned = JSON.parse(await readFile(join(root, "compose.yml"), "utf8")).services;
      for (const name of services)
        if (docker[name].image !== pinned[name].image)
          docker[name] = { ...installed(pinned[name].image), running: false };
      if (args.includes("--no-start")) return;
      for (const name of services) begin(name);
      if (!args.includes("--wait")) return;
      if (services.every((name) => docker[name].running && docker[name].health === "healthy"))
        return docker.opened(docker.app);
      if (docker.app.running && docker["print-agent"].health !== "unhealthy") waited += 180_000;
      throw new Error("container app is not healthy");
    };
    const run = async (file, args, ...rest) => {
      if (file === "prepare-fixture")
        return { stdout: JSON.stringify({ compose: JSON.stringify(box.candidate) }) };
      if (file === "curl") return { stdout: docker.offer?.() ?? offer(1, "1.2.3") };
      if (file === "systemctl") return { stdout: "inactive\ninactive\n" };
      calls.push(args);
      if (args.at(-1).includes("/tmp/waitron-upgrade-spare.sock"))
        return { stdout: docker.spare?.() ?? "" };
      if (args.at(-1).includes("/api/node")) {
        const stdout = docker.node?.(docker.app) ?? "";
        if (docker.down(args)) throw new Error("Cannot connect to the Docker daemon");
        return { stdout };
      }
      if (args.at(-1).includes("/tmp/waitron-upgrade-main.sock"))
        return { stdout: docker.main?.(args.at(-1)) ?? "" };
      if (docker.producer && args.at(-1) === "{{json .Config}}")
        return { stdout: docker.producer(args[2]) };
      if (args.at(-1).includes("/recovery-api/status")) return { stdout: docker.page?.() ?? "" };
      if (args.includes("exec") && args.includes("app") && args.includes("node"))
        return { stdout: (await docker.backup?.(rest[1].timeout)) ?? "current" };
      if (docker.down(args)) throw new Error("Cannot connect to the Docker daemon");
      const name = services.find((service) => args.includes(`${service}-id`));
      if (args.includes("ps")) {
        const listed = services.filter(
          (service) =>
            [service, "-q"].includes(args.at(-1)) &&
            (args.includes("-a") || docker[service].running),
        );
        return { stdout: listed.map((service) => `${service}-id\n`).join("") };
      }
      if (args[0] === "inspect") {
        if (name === undefined && args.includes("--format"))
          throw Object.assign(new Error("missing"), { code: 1, stderr: "No such container" });
        const container = docker[name] ?? installed();
        if (args.at(-1) === "{{.Image}}") return { stdout: container.image };
        if (args.at(-1) === "{{.State.Running}}") return { stdout: String(container.running) };
        if (args.includes("--format")) return { stdout: join(root, "compose.yml") };
        const Health = { Status: container.health };
        const State = { Running: container.running, ExitCode: 0, Health };
        return { stdout: JSON.stringify([{ State }]) };
      }
      if (args[0] === "logs")
        return { stdout: docker.app.running ? "" : '0 {"event":"server.shutdown_complete"}\n' };
      if (args[0] === "stop") {
        if (name) docker[name].running = false;
        return { stdout: "" };
      }
      if (args.includes("stop")) {
        docker.stopping();
        for (const service of services) docker[service].running = docker.stuck === service;
        return { stdout: "" };
      }
      if (args.at(-2) === "start") {
        begin(args.at(-1));
        return { stdout: "" };
      }
      if (args[0] === "update") {
        for (const service of services)
          if (args.includes(`${service}-id`)) docker[service].rule = args[1].split("=")[1];
        return { stdout: "" };
      }
      if (args.includes("up")) {
        await up(args);
        return { stdout: "" };
      }
      if (args.at(-1) === "sale" && docker.refuseSale) throw new Error("sale refused");
      if (args.at(-1) === "trial" && docker.refuseTrial) throw new Error("trial refused");
      if (args.at(-1) === "sale" && args[0] === "run") await docker.trialSale?.(args);
      for (const check of ["readiness", "sale"])
        if (args.at(-1) === check) return { stdout: JSON.stringify([{ name: check, ok: true }]) };
      if (file === "du" && calls.filter((call) => call[0] === "-sk").length === 2) {
        docker.spaceCheck?.();
        if (docker.full) return { stdout: "999999999999 /fixture" };
      }
      if (args.includes("release-held")) {
        docker.releaseCheck?.();
        return { stdout: `[{"name":"release-held","ok":true,"details":${docker.held}}]` };
      }
      if (["run", "exec"].includes(args[0]) && !args.includes("capture") && !args.includes("trial"))
        return { stdout: "" };
      return box.run(file, args, ...rest);
    };
    const saved = async (path) => JSON.parse(await readFile(path, "utf8"));
    const attempt = async () => join(`${root}.upgrades`, (await readdir(`${root}.upgrades`))[0]);
    return {
      root,
      elapse: (ms) => (waited += ms),
      docker,
      calls,
      sql,
      count,
      attempt,
      exitCode: () =>
        runUpgradeCliMain(
          ["apply-offered-upgrade", root, "1.2.2", "1.2.3", link, "prepare-fixture"],
          { run, stdout: { write() {} }, stderr: process.stderr },
        ),
      apply: (...options) =>
        runUpgradeCli(
          ["apply-offered-upgrade", root, "1.2.2", "1.2.3", link, ...options, "prepare-fixture"],
          {
            run,
          },
        ),
      applyByHand: (
        confirmBackupRisk,
        prepare = ["--release", "1.2.3", "--from", "1.2.2", "prepare-fixture"],
      ) => runUpgradeCli(["apply", root, ...prepare], { run, confirmBackupRisk }),
      waiting: () => saved(`${root}.upgrade-waiting.json`),
      hours: () => runUpgradeCli(["check-upgrade-window", root], { run }),
      check: async (installed = "1.2.2", staged = offer(1, "1.2.3")) => {
        await writeFile(join(root, "offer"), staged);
        const args = ["check-offered-upgrade", root, installed, link, join(root, "offer")];
        return runUpgradeCli(args, { run });
      },
      recover: (verb = "recover") => runUpgradeCli([verb, root], { run }),
      marker: async () => saved(join(await attempt(), "attempt.json")),
      attempts: () => readdir(`${root}.upgrades`),
      result: async () => (await saved(`${root}.upgrade-result.json`)).status,
      mark: async () => (await saved(`${root}.upgrade-result.json`)).notOpened,
    };
  }
  const crashes = (container) => (container.running = false);
  const hangs = (container) => (container.health = "starting");
  const sellsAnd = (then) => (container, box) => (box.sql(SALE), then(container));
  const opensAgain = { image: "sha256:app:new", running: true, rule: "unless-stopped" };
  const oldAgain = { image: "sha256:app:old", running: true, rule: "unless-stopped" };

  async function allowedUpgrade() {
    const box = await night();
    box.docker.backup = () => "failed";
    expect(await box.apply()).toEqual({ status: "deferred", reason: "backup" });
    const decide = (allow) =>
      runUpgradeCli([
        "upgrade-permission",
        box.root,
        JSON.stringify({ version: "1.2.3", personId: "manager", allow }),
      ]);
    expect(await decide(true)).toEqual({ ok: true, changed: true });
    vi.setSystemTime(start + 86_400_000);
    return { ...box, decide };
  }

  it.each(["upgraded", "rolled-back"])(
    "tries the backup before using permission, then clears it (%s)",
    async (status) => {
      const box = await allowedUpgrade();
      let budget;
      box.docker.backup = (timeout) => {
        budget = timeout;
        box.elapse(timeout);
        throw new Error("timed out");
      };
      if (status === "rolled-back") box.docker.opening = crashes;
      expect(await box.apply("--elapsed=1500")).toMatchObject({ status });
      expect(budget).toBeGreaterThan(0);
      expect(budget).toBeLessThan(300_000);
      expect(await box.result()).toBe(status);
      await expect(readFile(box.root + ".upgrade-permission.json")).rejects.toMatchObject({
        code: "ENOENT",
      });
      if (status === "rolled-back")
        expect(await box.check()).toEqual({ status: "deferred", reason: "version-returned" });
    },
  );

  it.each(["manual", "recovered", "rolled-back"])(
    "ends permission and the waiting offer after a %s installation",
    async (route) => {
      const box = await allowedUpgrade();
      if (route === "manual") {
        const last = { status: "rolled-back", toVersion: "1.2.3", reason: "spare" };
        const saved = JSON.stringify({ ...last, finishedAt: "2026" });
        await writeFile(`${box.root}.upgrade-result.json`, saved);
        expect(await box.applyByHand(() => true)).toMatchObject({ target: "candidate" });
        await expect(box.result()).rejects.toMatchObject({ code: "ENOENT" });
      } else {
        box.docker.opening = () => (box.docker.down = () => true);
        await expect(box.apply()).rejects.toThrow("Cannot connect to the Docker daemon");
        box.docker.down = () => false;
        box.docker.opening = route === "rolled-back" ? crashes : () => {};
        for (const name of ["app", "print-agent"]) box.docker[name].running = false;
        expect(await box.decide(false)).toEqual({ ok: false, reason: "busy" });
        await box.recover("offline-recovery");
        await box.recover();
        expect(await box.result()).toBe(route === "rolled-back" ? "rolled-back" : "upgraded");
      }
      for (const name of ["permission", "waiting"])
        await expect(readFile(box.root + ".upgrade-" + name + ".json")).rejects.toMatchObject({
          code: "ENOENT",
        });
    },
  );

  it("shows the backup failure again after withdrawal once the disk has room", async () => {
    const box = await allowedUpgrade();
    expect(await box.decide(false)).toEqual({ ok: true, changed: true });
    const down = box.docker.down;
    box.docker.down = (args) => {
      if (args[0] === "-sk") throw new Error("no space left on device");
      return false;
    };
    await expect(box.apply()).rejects.toThrow("no space left on device");
    expect((await box.waiting()).reason).toBe("space");
    box.docker.down = down;
    expect(await box.apply()).toEqual({ status: "deferred", reason: "backup" });
    expect((await box.waiting()).reason).toBe("backup");
  });

  it("keeps the failed backup time beside trade that prevented a permitted stop", async () => {
    const box = await allowedUpgrade();
    box.docker.backup = () => {
      box.sql(SALE);
      return "failed";
    };
    expect(await box.apply()).toMatchObject({ status: "deferred" });
    expect(await box.waiting()).toMatchObject({
      reason: "busy",
      failedAt: new Date(start + 86_400_000).toISOString(),
    });
    expect(await box.check()).toEqual({ status: "deferred", reason: "backup" });
  });

  it("does not use permission if the app stops during the backup", async () => {
    const box = await allowedUpgrade();
    box.docker.backup = () => {
      box.docker.app.running = false;
      throw new Error("app stopped");
    };
    const result = await box.apply();
    expect(box.docker.app).toMatchObject({ ...oldAgain, running: false, starts: 0 });
    expect(result).toEqual({ status: "deferred", reason: "backup" });
  });

  it("refuses permission left for another version when the backup fails", async () => {
    const box = await allowedUpgrade();
    const file = box.root + ".upgrade-permission.json";
    const held = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...held, version: "1.2.4" }));
    expect(await box.apply()).toEqual({ status: "deferred", reason: "backup" });
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
  });

  it("accepts withdrawal during the backup and keeps serving", async () => {
    const box = await allowedUpgrade();
    let reply;
    box.docker.backup = async () => {
      reply = await box.decide(false);
      return "failed";
    };
    expect(await box.apply()).toEqual({ status: "deferred", reason: "backup" });
    expect(reply).toEqual({ ok: true, changed: true });
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
  });

  it("reserves the final half hour of the service even after a slow download", async () => {
    const box = await night();
    let budget;
    box.docker.backup = (timeout) => {
      budget = timeout;
      return "failed";
    };
    expect(await box.apply("--elapsed=1500")).toEqual({ status: "deferred", reason: "backup" });
    expect(budget).toBeGreaterThan(290_000);
    expect(budget).toBeLessThanOrEqual(300_000);
  });

  it("reports the service time limit while the venue window is still open", async () => {
    const box = await night();
    expect(await box.apply("--elapsed=1900")).toEqual({
      status: "deferred",
      reason: "upgrade-service-time-limit",
    });
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
  });

  it("cuts the backup wait short and checks the venue clock again before stopping", async () => {
    const box = await night();
    vi.setSystemTime(new Date("2026-11-21T04:25:00Z"));
    let budget;
    box.docker.backup = (timeout) => {
      budget = timeout;
      vi.setSystemTime(new Date("2026-11-21T04:30:01Z"));
      return "current";
    };
    expect(await box.apply()).toEqual({
      status: "deferred",
      reason: expect.stringContaining("outside the offered upgrade start window"),
    });
    expect(budget).toBe(300_000);
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
  });

  it("defers overnight without stopping and records the failed backup for managers", async () => {
    const box = await night();
    box.docker.backup = () => "failed";
    expect(await box.exitCode()).toBe(75);
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
    expect(JSON.parse(await readFile(box.root + ".upgrade-waiting.json", "utf8"))).toMatchObject({
      reason: "backup",
      failedAt: new Date(start).toISOString(),
    });
    expect(await box.attempts()).toEqual([]);
  });

  it("ends the old backup warning when a confirmed copy is followed by new trade", async () => {
    const box = await night();
    box.docker.backup = () => "failed";
    expect(await box.exitCode()).toBe(75);
    vi.setSystemTime(start + 86_400_000);
    box.docker.backup = () => {
      box.sql(SALE);
      return "current";
    };
    expect(await box.apply()).toMatchObject({ status: "deferred" });
    expect(JSON.parse(await readFile(box.root + ".upgrade-waiting.json", "utf8"))).toEqual({
      installed: "1.2.2",
      version: "1.2.3",
      reason: "busy",
      since: new Date(start).toISOString(),
    });
  });

  it.each(["backup", "stopping"])(
    "defers when an earlier-dated sale arrives during %s overnight",
    async (when) => {
      const box = await night();
      box.docker[when] = () => {
        box.sql("insert into sales values ('2026-11-19T19:00:00.000Z')");
        return "current";
      };
      expect(await box.apply()).toEqual({
        status: when === "backup" ? "deferred" : "deferred-at-stop",
        reason: "venue has recent or unresolved trading activity",
      });
      expect(box.docker.app).toMatchObject(oldAgain);
      expect(box.count("sales")).toBe(2);
    },
  );

  it("keeps the venue open when a refund during backup is over ten minutes old at the stop", async () => {
    const box = await night();
    box.docker.backup = () => {
      box.sql("insert into refunds values ('done', '2026-11-21T03:46:00.000Z', null)");
      vi.setSystemTime(start + 15 * 60_000);
      return "current";
    };
    expect(await box.apply()).toEqual({
      status: "deferred",
      reason: "venue has recent or unresolved trading activity",
    });
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
  });

  it.each(["backup", "spaceCheck", "stopping"])(
    "cancels a manual upgrade for an earlier-dated sale during %s",
    async (when) => {
      const box = await night();
      box.docker[when] = () => {
        box.sql("insert into sales values ('2026-11-19T19:00:00.000Z')");
        return "current";
      };
      if (when !== "stopping") {
        await expect(box.applyByHand(() => false)).rejects.toThrow(
          "A receipt, invoice or tax agency record was made or cancelled",
        );
        expect(box.calls.some((args) => args.includes("stop"))).toBe(false);
      } else {
        expect(await box.applyByHand()).toMatchObject({
          target: "old",
          failure: expect.stringContaining(
            "A receipt, invoice or tax agency record was made or cancelled",
          ),
        });
      }
      expect(box.docker.app).toMatchObject(oldAgain);
      expect(box.count("sales")).toBe(2);
    },
  );

  it("keeps serving if a receipt is cancelled while backing up", async () => {
    const box = await night();
    box.docker.backup = () => {
      box.sql("insert into sale_voids values (1)");
      return "current";
    };
    await expect(box.applyByHand(() => false)).rejects.toThrow(
      "A receipt, invoice or tax agency record was made or cancelled",
    );
    expect(box.calls.some((args) => args.includes("stop"))).toBe(false);
    expect(box.count("sale_voids")).toBe(1);
  });

  it("reopens the old version for a filing repair during shutdown with no new sale", async () => {
    const box = await night();
    box.sql("create table verifactu_records (sale_id)");
    box.docker.stopping = () => box.sql("insert into verifactu_records values (1)");
    expect(await box.applyByHand()).toMatchObject({
      target: "old",
      failure: expect.stringContaining("tax agency record"),
    });
    expect(box.count("verifactu_records")).toBe(1);
    expect(box.docker.app).toMatchObject(oldAgain);
  });

  it("includes a sale made during the release check in the backup", async () => {
    const box = await night();
    box.docker.releaseCheck = () => box.sql(SALE);
    const confirm = vi.fn(() => false);
    expect(await box.applyByHand(confirm)).toMatchObject({ target: "candidate" });
    expect(box.count("sales")).toBe(2);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("refuses a missing venue database after setup", async () => {
    const box = await night();
    await rm(join(box.root, "state/venue/venue.db"));
    await expect(box.applyByHand(() => false)).rejects.toThrow("could not confirm");
    expect(box.calls.some((args) => args.includes("stop"))).toBe(false);
  });

  it.each([true, false])("skips backup in setup with a migrated database: %s", async (migrated) => {
    const box = await night({ setup: true });
    await rm(join(box.root, "state/trading.env"));
    if (!migrated) await rm(join(box.root, "state/venue/venue.db"));
    box.docker.backup = () => "failed";
    const confirm = vi.fn(() => false);
    expect(await box.applyByHand(confirm)).toMatchObject({ target: "candidate" });
    expect(confirm).not.toHaveBeenCalled();
    expect(box.calls.some((args) => args.includes("exec") && args.includes("app"))).toBe(false);
  });

  it("refuses a paired box before waiting for a backup", async () => {
    const box = await night();
    box.sql("create table nodes (id); insert into nodes values (1), (2)");
    await expect(box.applyByHand()).rejects.toThrow("the upgrade with the other box");
    expect(box.calls.some((args) => args.includes("exec") || args.includes("stop"))).toBe(false);
  });

  it("keeps serving if the backup consumed the space for the stopped copy", async () => {
    const box = await night();
    box.docker.backup = () => {
      box.docker.full = true;
      return "current";
    };
    await expect(box.applyByHand()).rejects.toThrow("not enough room for the upgrade copy");
    expect(box.calls.some((args) => args.includes("stop"))).toBe(false);
  });

  it("continues without a comparison when no remote backup is configured", async () => {
    const box = await night();
    box.docker.backup = () => "unconfigured";
    box.docker.stopping = () => box.sql(SALE);
    expect(await box.applyByHand(() => false)).toMatchObject({ target: "candidate" });
    expect(box.count("sales")).toBe(2);
  });

  it("restores a configured box after a failed manual test sale", async () => {
    const box = await night();
    box.docker.refuseSale = true;
    const result = await box.applyByHand();
    expect(result).toMatchObject({ target: "old", restored: true, failure: "sale refused" });
    expect(box.docker.app).toMatchObject(oldAgain);
    expect(await box.attempts()).toEqual([]);
  });

  it("uses the installed server socket and tells the operator about the wait", async () => {
    const box = await night();
    const messages = vi.spyOn(process.stderr, "write");
    onTestFinished(() => messages.mockRestore());
    box.docker.backup = async () => {
      await delay(1100);
      return "current";
    };
    expect(await box.applyByHand()).toMatchObject({ target: "candidate" });
    const boot = readFileSync(new URL("../../../apps/server/src/boot.ts", import.meta.url), "utf8");
    const socket = boot.match(/listenForUpgradeBackup\(\s*"([^"]+)"/)?.[1];
    expect(socket).toBeTruthy();
    const request = box.calls.find((args) => args.includes("exec") && args.includes("app"));
    expect(request.at(-1)).toContain(socket);
    expect(messages).toHaveBeenCalledWith(expect.stringContaining("up to 20 minutes"));
  });

  it("keeps serving on backup failure until the operator agrees to proceed", async () => {
    const box = await night();
    box.docker.backup = () => "failed";
    await expect(box.applyByHand(() => false)).rejects.toThrow("backup");
    expect(box.calls.some((args) => args.includes("stop"))).toBe(false);
    box.docker.stopping = () => box.sql(SALE);
    expect(await box.applyByHand(() => true)).toMatchObject({ target: "candidate" });
    expect(box.docker.app).toMatchObject(opensAgain);
  });

  it.each([crashes, hangs])("rolls back and skips the release overnight (%s)", async (opening) => {
    const box = await night();
    if (opening === crashes) box.docker.app.health = "unhealthy";
    box.docker.opening = opening;
    expect(await box.applyByHand()).toMatchObject({ target: "old", restored: true });
    expect(box.docker.app).toMatchObject(oldAgain);
    expect(await box.attempts()).toEqual([]);
    expect(box.count("sales")).toBe(1);
    expect(await box.check()).toEqual({ status: "deferred", reason: "version-returned" });
  });

  it.each(["already stopped", "late sale", "unknown data"])(
    "closes a manual attempt without replacing data (%s)",
    async (why) => {
      const box = await night();
      if (why === "already stopped") box.docker.app.running = false;
      box.docker.opening = (container) => {
        if (container.starts > 1) return;
        if (why === "already stopped") return crashes(container);
        hangs(container);
        if (why === "late sale") box.docker.stopping = () => box.sql(SALE);
        else rmSync(join(box.root, "state/venue/node.db"));
      };
      expect(await box.applyByHand(() => true)).toMatchObject({
        target: "candidate",
        notOpened: expect.any(String),
        failedParts: [why === "already stopped" ? "stopped" : "app"],
      });
      expect(box.docker.app).toMatchObject(opensAgain);
      expect(await box.attempts()).toEqual([]);
      if (why === "late sale") {
        expect(box.count("sales")).toBe(2);
        box.docker.stopping = box.docker.opening = () => {};
        expect(await box.applyByHand()).toMatchObject({ target: "candidate" });
      }
    },
  );

  it("requires a terminal to keep a failed manual upgrade after losing the copy", async () => {
    const box = await cutWhileOpening();
    const directory = await box.attempt();
    const saved = { ...(await box.marker()), phase: "awaiting-choice", mode: "manual" };
    await writeFile(join(directory, "attempt.json"), JSON.stringify(saved));
    rmSync(join(directory, "copies"), { recursive: true });
    const tty = process.stdin.isTTY;
    onTestFinished(() => (process.stdin.isTTY = tty));
    process.stdin.isTTY = false;
    await expect(box.recover("keep")).rejects.toThrow("Keep was not confirmed.");
  });

  /** The box as it is after a power cut while the new version was opening. */
  async function cutWhileOpening() {
    const box = await night();
    box.docker.opening = () => (box.docker.down = () => true);
    await expect(box.apply()).rejects.toThrow("Cannot connect to the Docker daemon");
    box.docker.down = () => false;
    for (const name of ["app", "print-agent"]) box.docker[name].running = false;
    return box;
  }

  it.each([
    ["crashes", crashes, () => {}],
    ["hangs", hangs, () => {}],
    ["its print agent stops", () => {}, crashes],
  ])("goes back when nothing was written (%s)", async (_, opening, agentOpening) => {
    const box = await night();
    let rule, starts;
    box.docker.agentOpening = agentOpening;
    box.docker.opening = (container) => {
      rule = container.rule;
      opening(container);
      box.sql("create table if not exists extra (id)");
    };
    box.docker.stopping = () => (starts = box.docker.app.starts);
    box.docker.down = ([verb, id]) =>
      verb === "inspect" && id === "print-agent-id" && !box.docker.app.running;
    expect(await box.apply()).toMatchObject({
      status: "rolled-back",
      reason: expect.stringContaining("did not open"),
    });
    expect({ rule, starts }).toEqual({ rule: "no", starts: 1 });
    expect(box.docker.app).toMatchObject(oldAgain);
    expect(box.count("sales")).toBe(1);
    expect(() => box.count("extra")).toThrow("no such table");
    expect(await box.result()).toBe("rolled-back");
    expect(await box.attempts()).toEqual([]);
  });

  it.each([
    ["opens", () => {}, { status: "upgraded" }],
    ["stays", crashes, { status: "not-opened", reason: "table sales in venue.db" }],
  ])("puts the restart rules back when it %s", async (_, opening, outcome) => {
    const box = await night();
    box.docker.opening = (container) => {
      if (container.starts > 1) return;
      expect(container.rule).toBe("no");
      opening(container);
      box.sql(SALE);
    };
    expect(await box.apply()).toEqual(outcome);
    expect(box.docker.app).toMatchObject(opensAgain);
    expect(box.docker["print-agent"].rule).toBe("unless-stopped");
    expect(box.count("sales")).toBe(2);
  });

  it("stays when something was written, without stopping it, and leaves no attempt", async () => {
    const box = await night();
    box.docker.opening = (container) => {
      hangs(container);
      box.sql(SALE);
      box.docker.stopping = () => expect.unreachable("a selling box was stopped");
    };
    expect(await box.apply()).toEqual({
      status: "not-opened",
      reason: "table sales in venue.db",
    });
    expect(box.docker.app).toMatchObject({ ...opensAgain, starts: 1 });
    expect(box.count("sales")).toBe(2);
    expect(await box.result()).toBe("upgraded");
    expect(await box.attempts()).toEqual([]);
  });

  it("keeps serving if Cloud goes silent during the backup", async () => {
    const box = await night();
    box.docker.backup = () => {
      box.docker.held = null;
      return "current";
    };
    expect(await box.apply()).toEqual({ status: "deferred", reason: "release-check-unavailable" });
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
  });

  it("defers when the stopped app cannot report its backup settings", async () => {
    const box = await night();
    box.docker.app.running = false;
    expect(await box.apply()).toEqual({ status: "deferred", reason: "backup" });
    expect(await box.waiting()).toMatchObject({ reason: "backup" });
    expect(box.docker.app.starts).toBe(0);
  });

  it("without Cloud's answer stops nothing by itself and installs for a person", async () => {
    const box = await night();
    box.docker.held = null;
    expect(await box.apply()).toEqual({ status: "deferred", reason: "release-check-unavailable" });
    expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
    expect(await box.waiting()).toMatchObject({ version: "1.2.3", reason: "cloud" });
    await box.applyByHand();
    expect(box.docker.app).toMatchObject(opensAgain);
  });

  it("keeps a version that was healthy and then stopped", async () => {
    const box = await night();
    box.docker.opened = crashes;
    expect(await box.apply()).toEqual({ status: "upgraded" });
    expect(box.docker.app).toMatchObject(opensAgain);
  });

  it("waits for a box that turned busy at the stop to open again", async () => {
    const box = await night();
    Object.assign(box.docker, { stopping: () => box.sql(SALE), returning: hangs });
    await expect(box.apply()).rejects.toThrow("not healthy");
    expect(box.docker.app).toMatchObject(oldAgain);
    expect(await box.marker()).toMatchObject({ target: "old", failure: expect.any(String) });
    expect(box.count("sales")).toBe(2);
  });

  it.each(["while it runs", "once it stopped"])("stays if it cannot compare %s", async (moment) => {
    const box = await night();
    box.docker.opening = (container) => {
      if (container.starts > 1) return;
      hangs(container);
      const lose = () => rmSync(join(box.root, "state/venue/node.db"));
      if (moment === "while it runs") lose();
      else box.docker.stopping = lose;
    };
    expect(await box.apply()).toMatchObject({ status: "not-opened" });
    expect(box.docker.app).toMatchObject(opensAgain);
  });

  it("something written while it stops: starts it again and stays", async () => {
    const box = await night();
    box.docker.opening = (container) => {
      if (container.starts > 1) return;
      hangs(container);
      box.docker.stopping = () => box.sql(SALE);
    };
    expect(await box.apply()).toEqual({
      status: "not-opened",
      reason: "table sales in venue.db",
    });
    expect(box.docker.app).toMatchObject({ ...opensAgain, starts: 2 });
    expect(box.count("sales")).toBe(2);
    expect(await box.attempts()).toEqual([]);
  });

  it.each(["apply", "applyByHand"])(
    "%s puts nothing back while a part still runs after the stop",
    async (apply) => {
      const box = await night();
      Object.assign(box.docker, { opening: hangs, stuck: "print-agent" });
      await expect(box[apply]()).rejects.toThrow("still running");
      expect(await box.marker()).toMatchObject({ phase: "committed", target: "candidate" });
      expect(box.docker.app.image).toBe("sha256:app:new");
    },
  );

  it.each([
    ["app", "hangs", hangs, "not-opened", "not healthy before the upgrade: app"],
    ["app", "stopped", crashes, "rolled-back", "did not open (stopped)"],
    ["app", "sells, stopped", sellsAnd(crashes), "not-opened", "table sales"],
    ["print-agent", "sells, hangs", sellsAnd(hangs), "not-opened", "table sales"],
    ["print-agent", "hangs", hangs, "rolled-back", "did not open (app, print-agent)"],
    ["print-agent", "opens", () => {}, "not-opened", "not healthy before the upgrade: print-agent"],
  ])("%s already unhealthy does not count (server %s)", async (part, _, opening, status, why) => {
    const box = await night();
    box.docker[part].health = "unhealthy";
    box.docker.opening = (container) => opening(container, box);
    if (part === "print-agent") box.docker.agentOpening = hangs;
    expect(await box.apply()).toEqual({ status, reason: expect.stringContaining(why) });
    expect(await box.mark()).toBe(why === "table sales" || undefined);
  });

  it("gives a part that is unhealthy early the rest of the three minutes", async () => {
    const box = await night();
    let asked = 0;
    box.docker.agentOpening = (agent) => {
      agent.health = "unhealthy";
      box.docker.down = (args) => {
        if (args[0] === "inspect" && args[1] === "print-agent-id" && ++asked === 2)
          agent.health = "healthy";
        return false;
      };
    };
    expect(await box.apply()).toEqual({ status: "upgraded" });
  });

  it("never goes back once opened, even if cleaning up failed", async () => {
    const box = await night();
    box.docker.opening = () => (box.docker.down = (args) => args.includes("rm"));
    await expect(box.apply()).rejects.toThrow("Docker daemon");
    expect(await box.marker()).toHaveProperty("finishedAt");
    box.docker.down = () => false;
    box.docker.app.running = false;
    box.docker.opening = crashes;
    await box.recover("offline-recovery");
    await box.recover();
    expect(box.docker.app.image).toBe("sha256:app:new");
    expect(await box.result()).toBe("upgraded");
    expect(await box.attempts()).toEqual([]);
  });

  it.each([
    ["it opened", () => {}, 1],
    ["it stays", crashes, 2],
  ])("stays after a power cut when saving that %s failed", async (_, opening, sales) => {
    const box = await night();
    let blocked;
    box.docker.opening = (container) => {
      if (container.starts > 1) return;
      opening(container);
      if (sales === 2) box.sql(SALE);
      const attempts = `${box.root}.upgrades`;
      blocked = join(attempts, readdirSync(attempts)[0], "attempt.json.tmp");
      mkdirSync(blocked);
    };
    await expect(box.apply()).rejects.toMatchObject({ code: "EISDIR" });
    expect(box.docker.app).toMatchObject(opensAgain);
    expect(await readdir(await box.attempt())).toContain("copies");
    expect(await box.marker()).not.toHaveProperty("finishedAt");
    rmSync(blocked, { recursive: true });
    for (const name of ["app", "print-agent"]) box.docker[name].running = false;
    box.docker.opening = opening;
    await box.recover("offline-recovery");
    await box.recover();
    expect(box.docker.app).toMatchObject({ image: "sha256:app:new", rule: "unless-stopped" });
    expect(box.count("sales")).toBe(sales);
    expect(await box.result()).toBe("upgraded");
    expect(await box.attempts()).toEqual([]);
  });

  it.each([
    ["it opens", () => {}, "sha256:app:new", "upgraded"],
    ["it does not", crashes, "sha256:app:old", "rolled-back"],
  ])("decides after a power cut while opening (%s)", async (_, opening, image, result) => {
    const box = await cutWhileOpening();
    const asked = box.calls.length;
    await box.recover("offline-recovery");
    expect(box.calls).toHaveLength(asked);
    expect(await box.marker()).not.toHaveProperty("finishedAt");
    expect(await readdir(await box.attempt())).toContain("copies");
    box.docker.opening = (container) => {
      expect(container.rule).toBe("no");
      opening(container);
    };
    await box.recover();
    expect(box.docker.app).toMatchObject({ image, running: true, rule: "unless-stopped" });
    expect(await box.result()).toBe(result);
    expect(await box.attempts()).toEqual([]);
  });

  it("starts an interrupted return again", async () => {
    const box = await cutWhileOpening();
    const env = join(box.root, ".env");
    box.docker.opening = (container) => {
      crashes(container);
      // The settings file is put back after the databases; a folder there stops that.
      rmSync(env);
      mkdirSync(join(env, "blocker"), { recursive: true });
    };
    await expect(box.recover()).rejects.toThrow();
    expect(await box.marker()).toMatchObject({ phase: "restoring" });
    rmSync(env, { recursive: true });
    box.sql("delete from sales");
    await box.recover("offline-recovery");
    expect(box.count("sales")).toBe(1);
    expect(box.docker.app.running).toBe(false);
    await box.recover();
    expect(box.docker.app).toMatchObject(oldAgain);
    expect(await box.result()).toBe("rolled-back");
    expect(await box.attempts()).toEqual([]);
  });

  describe("while a Go live is unfinished", () => {
    const unfinished = "a Go live on this box has not finished";
    const swapFile = (box) => join(box.root, "state", GO_LIVE_SWAP_FILE);
    const beginGoLive = (box, swap = "{}") => {
      mkdirSync(dirname(swapFile(box)), { recursive: true });
      writeFileSync(swapFile(box), swap);
    };
    const openedSwap = JSON.stringify({
      version: 1,
      to: "live",
      practiceNodeId: "practice-box",
      liveNodeId: "live-box",
      incoming: [
        { root: "venue", path: "venue.db" },
        { root: "venue", path: "node.db" },
        { root: "state", path: "trading.env" },
      ],
      opened: true,
    });
    const opened = (box) => beginGoLive(box, openedSwap);
    const damaged = (box) => beginGoLive(box, openedSwap.slice(0, -1));
    const unreadable = (box) => writeFileSync(dirname(swapFile(box)), "");
    const unknown = "cannot tell whether a Go live on this box has finished";

    it.each([
      ["by hand", "applyByHand", "there", beginGoLive, unfinished],
      ["at night", "apply", "there", beginGoLive, unfinished],
      ["by hand", "applyByHand", "unreadable", unreadable, unknown],
      ["at night", "apply", "unreadable", unreadable, unknown],
      ["by hand", "applyByHand", "damaged", damaged, unknown],
    ])("refuses an upgrade %s (%s) with the swap file %s", async (_, apply, _is, put, words) => {
      const box = await night();
      put(box);
      await expect(box[apply]()).rejects.toThrow(words);
      expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
      expect(box.calls.some((args) => args.includes("pull") || args.includes("stop"))).toBe(false);
      expect(await box.attempts()).toEqual([]);
    });

    it.each(["applyByHand", "apply"])(
      "begun during the download: the old version opens again and the new one is still offered (%s)",
      async (apply) => {
        const box = await night();
        box.docker.down = (args) => {
          if (args[0] === "pull") beginGoLive(box);
          return false;
        };
        expect(await box[apply]()).toMatchObject(
          apply === "apply"
            ? { status: "deferred-at-stop", reason: unfinished }
            : { target: "old", copied: false, failure: unfinished },
        );
        expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 1 });
        expect(await box.attempts()).toEqual([]);
        await expect(box.result()).rejects.toMatchObject({ code: "ENOENT" });
        expect(await box.check()).toEqual({ status: "offered", version: "1.2.3" });
      },
    );

    it("upgrades a stopped box by hand once live has opened", async () => {
      const box = await night();
      opened(box);
      for (const name of ["app", "print-agent"]) box.docker[name].running = false;
      const decline = vi.fn(() => false);
      await expect(box.applyByHand(decline)).rejects.toThrow("Waitron is not running");
      expect(decline).toHaveBeenCalledWith(
        "Waitron is not running, so it could not confirm an up-to-date backup outside this box.",
      );
      expect(box.docker.app.running).toBe(false);
      expect(box.calls.some((args) => args.includes("exec") && args.includes("app"))).toBe(false);
      await box.applyByHand(() => true);
      expect(box.docker.app).toMatchObject(opensAgain);
    });

    it("upgrades when live opened during the download", async () => {
      const box = await night();
      box.docker.down = (args) => {
        if (args[0] === "pull") opened(box);
        return false;
      };
      expect(await box.apply()).toEqual({ status: "upgraded" });
    });

    it("upgrades once only the folder is left", async () => {
      const box = await night();
      beginGoLive(box);
      rmSync(swapFile(box));
      expect(await box.apply()).toEqual({ status: "upgraded" });
    });

    it.each(["apply", "recover"])("still puts the old version back (%s)", async (how) => {
      const box = how === "recover" ? await cutWhileOpening() : await night();
      box.docker.opening = (container) => {
        beginGoLive(box);
        crashes(container);
      };
      await box[how]();
      expect(box.docker.app).toMatchObject(oldAgain);
      expect(await box.result()).toBe("rolled-back");
      expect(await box.attempts()).toEqual([]);
    });
  });

  /** A box that went back, and the files a power cut can leave after each step of putting back. */
  async function cutsWhilePuttingBack(backwards) {
    const box = await night();
    const state = join(box.root, "state");
    const venue = join(state, "venue/venue.db");
    const FOLDER = null;
    const read = () => {
      const files = new Map();
      for (const top of [box.root, `${box.root}.upgrades`])
        for (const name of readdirSync(top, { recursive: true }).sort()) {
          // SQLite makes the "-shm" file again when it opens the database.
          if (/trust|-shm$/.test(name)) continue;
          const path = join(top, name);
          const found = statSync(path);
          const plain = found.isFile() && !name.includes(".lock");
          files.set(path, found.isDirectory() ? FOLDER : plain ? readFileSync(path, "latin1") : "");
        }
      return files;
    };
    const place = (files) => {
      for (const path of read().keys()) rmSync(path, { recursive: true, force: true });
      for (const path of [...files.keys()].sort())
        if (files.get(path) === FOLDER) mkdirSync(path);
        else writeFileSync(path, files.get(path), "latin1");
      Object.assign(box.docker.app, { image: "sha256:app:new", running: false });
    };
    const data = () =>
      [...read()].filter(([path, bytes]) => bytes && /[/](state[/].*|[.]env)$/.test(path));

    box.sql("insert into box values ('one', 'primary', 'primary')", join(state, "venue/node.db"));
    // Left open, so that the list of machines is only in the write-ahead file.
    const open = new DatabaseSync(venue);
    onTestFinished(() => open.close());
    open.exec(`create table node_membership (id, document); insert into node_membership values
      (1, '{"body":{"nodes":[{"nodeId":"one","standing":"serving-primary"}]}}')`);
    const [old, now, cuts] = [data(), read(), []];
    box.docker.opening = (container) => {
      crashes(container);
      box.sql("create table extra (id)");
    };
    // What changed since the last look: a cut for each file removed, half written and written.
    const look = () => {
      const files = read();
      const cut = (path, bytes) => {
        if (bytes === undefined) now.delete(path);
        else now.set(path, bytes);
        const has = ([name, text]) => /attempt.json$/.test(name) && /"restoring"/.test(text);
        if ([...now].some(has)) cuts.push(new Map(now));
      };
      for (const path of [...now.keys()].reverse()) if (!files.has(path)) cut(path);
      const changed = [...files].filter(([path, bytes]) => now.get(path) !== bytes);
      const folders = changed.filter(([, bytes]) => bytes === FOLDER);
      const written = changed.filter(([, bytes]) => bytes !== FOLDER);
      for (const [path, bytes] of [...folders, ...(backwards ? written.reverse() : written)]) {
        // The attempt's own files appear whole, by a rename.
        if (bytes && !path.endsWith(".json")) cut(path, bytes.slice(0, bytes.length / 2));
        cut(path, bytes);
      }
    };
    const spies = "lstat open rm mkdir rename chmod chown utimes".split(" ").map((step) => {
      const real = fsPromises[step];
      return vi.spyOn(fsPromises, step).mockImplementation(async (...args) => {
        look();
        return real(...args).finally(look);
      });
    });
    const unwatch = () => {
      for (const spy of spies) spy.mockRestore();
      syncBuiltinESMExports();
    };
    onTestFinished(unwatch);
    syncBuiltinESMExports();
    expect((await box.apply()).status).toBe("rolled-back");
    unwatch();
    // Hundreds of flushes to a real disk would take most of the test's time.
    const handle = await fsPromises.open(venue);
    const sync = vi.spyOn(Object.getPrototypeOf(handle), "sync").mockResolvedValue();
    onTestFinished(() => sync.mockRestore());
    await handle.close();
    return { ...box, state, place, data, old, cuts };
  }

  it.each([false, true])(
    "goes back exactly after a power cut at any step of putting back (backwards: %s)",
    async (backwards) => {
      const box = await cutsWhilePuttingBack(backwards);
      const wrong = [];
      for (const [index, files] of box.cuts.entries()) {
        box.place(files);
        try {
          await box.recover("offline-recovery");
          expect(isDeepStrictEqual(box.data(), box.old)).toBe(true);
          await box.recover();
          expect(box.docker.app).toMatchObject(oldAgain);
        } catch (error) {
          wrong.push(`${index} of ${box.cuts.length}: ${error.message}`);
        }
      }
      expect(wrong).toEqual([]);
      expect(box.cuts.length).toBeGreaterThan(20);
    },
    120_000,
  );

  it.each([
    ["restoring", "copy"],
    ["candidate", "live folder"],
  ])("recovery in phase %s refuses a partner named only in the %s", async (phase, where) => {
    const box = await cutsWhilePuttingBack();
    box.place(box.cuts[0]);
    const attempt = await box.attempt();
    const marker = JSON.stringify({ ...(await box.marker()), phase });
    await writeFile(join(attempt, "attempt.json"), marker);
    const partner = `update node_membership set document = json_insert(document,
      '$.body.nodes[#]', json('{"nodeId":"two","standing":"serving-secondary"}'))`;
    box.sql(
      partner,
      join(where === "copy" ? join(attempt, "copies/0") : box.state, "venue/venue.db"),
    );
    const before = box.data();
    await expect(box.recover("offline-recovery")).rejects.toThrow(
      "Waitron could not check the upgrade with the other box.",
    );
    expect(isDeepStrictEqual(box.data(), before)).toBe(true);
  });

  it.each(["opening", "stopping", "starting"])(
    "decides nothing while Docker is silent (%s)",
    async (moment) => {
      const box = await night();
      box.docker.opening = (container) => {
        const silent = () => (box.docker.down = () => true);
        if (moment === "opening") return silent();
        (moment === "starting" ? sellsAnd(crashes) : crashes)(container, box);
        if (moment === "starting") box.docker.down = (args) => args.includes("up");
        box.docker.stopping = silent;
      };
      await expect(box.apply()).rejects.toThrow("Cannot connect to the Docker daemon");
      expect(await box.marker()).toMatchObject({ phase: "committed", target: "candidate" });
      expect(await box.marker()).not.toHaveProperty("finishedAt");
      expect(await readdir(await box.attempt())).toContain("copies");
      await expect(readFile(`${box.root}.upgrade-result.json`)).rejects.toThrow("ENOENT");
      Object.assign(box.docker, { down: () => false, stopping: () => {}, opening: () => {} });
      await box.recover();
      expect(await box.result()).toBe("upgraded");
      expect(await box.mark()).toBe(moment !== "opening" || undefined);
    },
  );

  it("finishes when the old version does not open either", async () => {
    const box = await night();
    Object.assign(box.docker, { opening: crashes, returning: crashes });
    expect((await box.apply()).status).toBe("rolled-back");
    expect(box.docker.app).toMatchObject({ image: "sha256:app:old", rule: "unless-stopped" });
    expect(await box.attempts()).toEqual([]);
  });

  it("an attempt an older script finished is never put back", async () => {
    const box = await cutWhileOpening();
    const { unhealthyBefore, ...older } = await box.marker();
    expect(unhealthyBefore).toEqual([]);
    await writeFile(join(await box.attempt(), "attempt.json"), JSON.stringify(older));
    box.docker.opening = crashes;
    await expect(box.recover()).rejects.toThrow("not healthy");
    expect(box.docker.app.image).toBe("sha256:app:new");
    expect(await box.marker()).toEqual(older);
  });

  describe("on the spare of a pair", () => {
    const names = (version) => JSON.stringify({ spare: true, version }) + "\n";
    const paired = "Waitron could not check the upgrade with the other box.";
    const isQuestion = (args) => args.at(-1).includes("/tmp/waitron-upgrade-spare.sock");
    const changed = { status: "deferred", reason: "offer-changed" };

    /** By day, beside an open bill, and with everything on disk that says it is not alone. */
    async function spareBox(answer) {
      const box = await night();
      vi.setSystemTime(new Date("2026-11-21T13:00:00Z"));
      await mkdir(join(box.root, "state/tls"));
      await writeFile(join(box.root, "state/tls/joined.json"), "{}");
      box.sql(`create table nodes (id); insert into nodes values ('main'), ('one');
        insert into working_orders values ('open', '2026-11-21T12:59:00.000Z', null)`);
      const node = join(box.root, "state/venue/node.db");
      box.sql("insert into box values ('one', 'mirror', 'secondary')", node);
      const baseline = "../../../packages/node-db/drizzle/0000_baseline.sql";
      const tables = readFileSync(new URL(baseline, import.meta.url), "utf8");
      box.sql(tables.match(/CREATE TABLE `node_handover_operations`[^;]+;/)[0], node);
      const operation = (state) => {
        const row = `'one', '${state}', 'destination', 'emergency', 'main', 'one', '{}', ''`;
        box.sql(
          `insert into node_handover_operations values (${row}, '${state}', '', '', '')`,
          node,
        );
      };
      REAL_CLOSED_STATES.forEach(operation);
      const copy = (name, text) => writeFileSync(join(box.root, "state/pair-copy", name), text);
      mkdirSync(join(box.root, "state/pair-copy"));
      copy("ready.json", "{}"); // What a spare's joining copy leaves, which is no switch.
      copy("placed.json", '{"source":"followed-copy"}'); // Stays after a switch nobody finished.
      box.docker.spare = () => answer;
      box.docker.backup = () => "failed";
      box.docker.offer = () => {
        throw new Error("no download");
      };
      const questions = () => box.calls.filter(isQuestion).length;
      return { ...box, questions, operation, copy, node };
    }
    const untouched = async (box) => {
      expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
      expect(box.calls.some((args) => args.includes("stop"))).toBe(false);
      expect(await box.attempts()).toEqual([]);
    };

    it.each([
      [
        "another version than its group's",
        "1.2.4",
        "1.2.2",
        { status: "offered", version: "1.2.4" },
      ],
      ["the version it runs", "1.2.3", "1.2.3", { status: "none" }],
      ["an older version", "1.2.3", "1.3.0", { status: "none" }],
      ["nothing", null, "1.2.2", { status: "none" }],
    ])("takes only what its main box names (%s)", async (_, named, installed, answer) => {
      const box = await spareBox(names(named));
      expect(await box.check(installed)).toEqual(answer);
    });

    it("reports no waiting version once its main box names none", async () => {
      const box = await spareBox(names("1.2.3"));
      await box.check();
      expect(await box.waiting()).toMatchObject({ version: "1.2.3" });
      box.docker.spare = () => names(null);
      await box.check();
      await expect(box.waiting()).rejects.toThrow("ENOENT");
    });

    it("looks by day only for a version its main box names", async () => {
      const box = await spareBox(names("1.2.3"));
      await expect(box.hours()).resolves.toBeUndefined();
      box.docker.spare = () => names(null);
      await expect(box.hours()).rejects.toThrow("outside");
      const asked = box.questions();
      vi.setSystemTime(start);
      await expect(box.hours()).resolves.toBeUndefined();
      expect(box.questions()).toBe(asked);
      await writeFile(`${box.root}.upgrade-settings.json`, "{");
      box.docker.spare = () => names("1.2.3");
      await expect(box.hours()).rejects.toThrow("unreadable");
    });

    it("needs no group offer, which only a box without a main box's word waits for", async () => {
      const box = await spareBox(names("1.2.3"));
      expect(await box.check("1.2.2", "")).toEqual({ status: "offered", version: "1.2.3" });
      box.docker.spare = () => names(null);
      expect(await box.check("1.2.2", "")).toEqual({ status: "none" });
      box.docker.spare = () => "";
      const failed = { status: "deferred", reason: "offer-download-failed" };
      expect(await box.check("1.2.2", "")).toEqual(failed);
      await expect(box.waiting()).rejects.toThrow("ENOENT");
    });

    it("refuses a version from another producer", async () => {
      const box = await spareBox(names("1.2.3"));
      box.docker.producer = (image) =>
        JSON.stringify({
          Env: [`WAITRON_PRODUCER_TAX_ID=${image}`],
          Labels: { "org.opencontainers.image.ref.name": "v1.2.3" },
        });
      expect(await box.apply()).toEqual({ status: "deferred", reason: otherProducer });
      expect(box.calls.some((args) => args.includes("trial"))).toBe(false);
      await untouched(box);
    });

    const switches = [
      ["has become the main box", (box) => box.sql("update box set mode = 'primary'", box.node)],
      ["holds a copy for a switch", (box) => box.copy("ready.json", '{"source":"followed-copy"}')],
      ["holds an unreadable copy record", (box) => box.copy("ready.json", "{")],
      ["is part way through a switch", (box) => box.operation("prepared")],
    ];

    it.each(switches)("is not closed once it %s", async (_, act) => {
      const box = await spareBox();
      box.docker.spare = () => {
        if (box.docker.app.rule === "no") act(box);
        return names("1.2.3");
      };
      expect(await box.apply()).toEqual(changed);
      await untouched(box);
    });

    it("starts again when a switch had closed it to restart it", async () => {
      const box = await spareBox();
      box.docker.spare = () => {
        if (box.docker.app.rule !== "no") return names("1.2.3");
        box.docker.app.running = false;
        return "";
      };
      expect(await box.apply()).toEqual(changed);
      expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 1 });
    });

    it.each(switches)("opens again at once if, while closing, it %s", async (_, act) => {
      const box = await spareBox(names("1.2.3"));
      let saved;
      box.docker.stopping = () => act(box);
      box.docker.returning = () =>
        (saved = readdirSync(`${box.root}.upgrades`, { recursive: true }).join());
      expect(await box.apply()).toEqual({ ...changed, status: "deferred-at-stop" });
      expect(saved).toContain("attempt.json");
      expect(saved).not.toContain("copies");
      expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 1 });
      expect(await box.attempts()).toEqual([]);
      expect(await box.check()).toEqual({ status: "offered", version: "1.2.3" });
    });

    it("does not try again a version that went back, or one Cloud has paused", async () => {
      const box = await spareBox(names("1.2.3"));
      const last = { status: "rolled-back", toVersion: "1.2.3" };
      await writeFile(`${box.root}.upgrade-result.json`, JSON.stringify(last));
      expect(await box.check()).toEqual({ status: "deferred", reason: "version-returned" });
      expect(await box.apply()).toEqual({ status: "deferred", reason: "version-returned" });
      await rm(`${box.root}.upgrade-result.json`);
      box.docker.held = true;
      expect(await box.check()).toEqual({ status: "deferred", reason: "release-unavailable" });
      expect((await box.apply()).status).toBe("deferred");
      await untouched(box);
    });

    it.each([names(null), names("1.2.4")])("downloads nothing after %s", async (answer) => {
      const box = await spareBox(answer);
      expect(await box.apply()).toEqual(changed);
      expect(box.calls.every(isQuestion)).toBe(true);
      await untouched(box);
    });

    it.each([
      "",
      "current",
      '{"spare":false}',
      '{"spare":false,"version":"1.2.3"}',
      '{"spare":"yes","version":"1.2.3"}',
      '{"spare":true}',
      names("v1.2.3"),
      names("1.2.3-rc.1"),
      names("1.2.3\n"),
      names(["1.2.3"]),
    ])("is refused as before after the answer %j", async (answer) => {
      const box = await spareBox(answer);
      vi.setSystemTime(start);
      box.docker.offer = undefined;
      expect(await box.check()).toEqual({ status: "deferred", reason: paired });
      box.sql("delete from working_orders");
      await expect(box.apply()).rejects.toThrow(paired);
      await untouched(box);
    });

    it.each([
      ["answers", '{"spare":true,"version":null}', []],
      [
        "is silent",
        '{"spare":true,"version":null,"silent":true}',
        ["The main box does not answer."],
      ],
    ])(
      "installs by hand at any time without a backup while its main box %s",
      async (_, answer, reasons) => {
        const box = await spareBox(answer);
        const confirm = vi.fn(() => false);
        if (reasons.length) await expect(box.applyByHand(confirm)).rejects.toThrow(reasons[0]);
        await untouched(box);
        confirm.mockClear().mockReturnValue(true);
        expect(await box.applyByHand(confirm)).toMatchObject({ target: "candidate", spare: true });
        expect(confirm.mock.calls.map(([reason]) => reason)).toEqual(reasons);
        expect(box.docker.app).toMatchObject(opensAgain);
        const asked = box.calls.filter((args) => args[0] === "compose" && args.includes("exec"));
        expect(asked.every(isQuestion)).toBe(true);
      },
    );

    it.each([
      ["before the installer starts", true],
      ["while the installer waits", false],
    ])("is refused by hand when its main box closes for its own upgrade %s", async (_, early) => {
      const box = await spareBox('{"spare":true,"version":null}');
      const closing = '{"spare":true,"version":null,"silent":true,"closing":true}';
      const seen = [];
      longWait.mockImplementationOnce(async (ms) => {
        seen.push(ms >= 100_000, (await box.attempts()).length);
        box.docker.spare = () => closing;
      });
      if (early) box.docker.spare = () => closing;
      const confirm = vi.fn(() => true);
      const said = vi.spyOn(process.stderr, "write").mockReturnValue(true);
      await expect(box.applyByHand(confirm)).rejects.toThrow("The main box is being upgraded.");
      const line = "Checking that the main box is not being upgraded. This takes 100 seconds.\n";
      expect(said.mock.calls.flat().includes(line)).toBe(!early);
      said.mockRestore();
      expect(seen).toEqual(early ? [] : [true, 1]);
      expect(confirm).not.toHaveBeenCalled();
      await untouched(box);
      longWait.mockReset();
    });

    it("installs by day without a backup, a quiet hour or a test sale", async () => {
      const box = await spareBox(names("1.2.3"));
      expect(await box.apply()).toEqual({ status: "upgraded" });
      expect(box.docker.app).toMatchObject(opensAgain);
      const asked = box.calls.filter((args) => args[0] === "compose" && args.includes("exec"));
      expect(asked.every(isQuestion)).toBe(true);
      expect(box.calls.some((args) => args.at(-1) === "readiness")).toBe(true);
      expect(box.calls.some((args) => args.at(-1) === "sale")).toBe(false);
      const boot = new URL("../../../apps/server/src/boot.ts", import.meta.url);
      const socket = readFileSync(boot, "utf8").match(/"([^"]+upgrade-spare\.sock)"/)?.[1];
      expect(asked[0].at(-1)).toContain(JSON.stringify(socket));
      expect(HANDOVER_CLOSED_STATES).toEqual(REAL_CLOSED_STATES);
    });

    it("still goes back by itself when the new version does not open", async () => {
      const box = await spareBox(names("1.2.3"));
      box.docker.opening = crashes;
      expect((await box.apply()).status).toBe("rolled-back");
      expect(box.docker.app).toMatchObject(oldAgain);
    });

    it("keeps the service's own time limit", async () => {
      const box = await spareBox(names("1.2.3"));
      expect(await box.apply("--elapsed=1900")).toEqual({
        status: "deferred",
        reason: "upgrade-service-time-limit",
      });
      await untouched(box);
    });

    it.each(["", '{"spare":false}', names(null), names("1.2.4")])(
      "stays open when the last answer before closing is %j",
      async (last) => {
        const box = await spareBox();
        box.docker.spare = () => (box.docker.app.rule === "no" ? last : names("1.2.3"));
        expect(await box.apply()).toEqual(changed);
        await untouched(box);
      },
    );

    async function cutAt(moment) {
      const box = await spareBox(names("1.2.3"));
      const silent = () => (box.docker.down = () => true);
      if (moment === "opening") box.docker.opening = silent;
      else box.docker.stopping = silent;
      await expect(box.apply()).rejects.toThrow("Cannot connect to the Docker daemon");
      for (const name of ["app", "print-agent"]) box.docker[name].running = false;
      Object.assign(box.docker, { down: () => false, opening: () => {}, stopping: () => {} });
      // The process a real cut ends lets go of these; this one still holds them.
      for (const lock of ["recovery.lock", "venue/venue.lock"])
        await rm(join(box.root, "state", lock), { force: true });
      return { ...box, asked: box.questions() };
    }

    it.each([
      ["closing", "sha256:app:old"],
      ["opening", "sha256:app:new"],
    ])("recovers without asking after a power cut while %s", async (moment, image) => {
      const box = await cutAt(moment);
      box.docker.spare = () => "";
      await box.recover("offline-recovery");
      await box.recover();
      expect(box.questions()).toBe(box.asked);
      expect(box.docker.app).toMatchObject({ image, running: true, rule: "unless-stopped" });
      expect(await box.attempts()).toEqual([]);
    });

    it("recovers an attempt saved without the permission as before", async () => {
      const box = await cutAt("closing");
      const { spare, ...older } = await box.marker();
      expect(spare).toBe(true);
      await writeFile(join(await box.attempt(), "attempt.json"), JSON.stringify(older));
      await expect(box.recover()).rejects.toThrow(paired);
    });
  });

  describe("on the main box of a pair", () => {
    const waits = '{"acceptingSales":false,"waitingFor":"spare"}';
    const sells = '{"acceptingSales":true}';
    const isNew = (container) => container.image === "sha256:app:new";
    const asks = (args) => args.at(-1).includes("/api/node");
    const result = async (box) =>
      JSON.parse(await readFile(`${box.root}.upgrade-result.json`, "utf8"));

    /** Cut while opening, saved with `mark`; each answer takes 100 of the 180 seconds. */
    async function opensWith(fromNew, fromOld = [], mark = { main: true }, agent) {
      const box = await cutWhileOpening();
      const attempt = await box.attempt();
      for (const state of [join(box.root, "state"), join(attempt, "copies/0")])
        box.sql(
          `create table node_membership (id, document); insert into node_membership values
          (1, '{"body":{"nodes":[{"nodeId":"one","standing":"serving-primary"},
            {"nodeId":"two","standing":"serving-secondary"}]}}')`,
          join(state, "venue/venue.db"),
        );
      const save = async (more) => {
        const marker = JSON.stringify({ ...(await box.marker()), ...more });
        await writeFile(join(attempt, "attempt.json"), marker);
      };
      await save(mark);
      box.docker.opening = () => {};
      if (agent) box.docker.agentOpening = agent;
      box.docker.node = (container) => {
        box.elapse(100_000);
        const answers = isNew(container) ? fromNew : fromOld;
        return answers.length > 1 ? answers.shift() : answers[0];
      };
      return { ...box, save };
    }

    it.each([
      ["the old one reaches it", [waits], sells, "version"],
      ["the old one waits too", [waits], waits, "spare"],
      ["its last answer said so", [waits, ""], sells, "version"],
      ["it said so late", ["", waits], sells, "version"],
      ["its first answer came after the deadline", ["", "", waits], sells, "version"],
      ["its print agent failed too", [waits], waits, undefined, hangs],
    ])("goes back when the new version waits: %s", async (_, answers, old, reason, agent) => {
      const box = await opensWith(answers, [old], undefined, agent);
      await box.recover();
      const [, path] = /path:"([^"]+)"/.exec(box.calls.find(asks).at(-1));
      const api = new URL("../../../apps/server/src/node-api.ts", import.meta.url);
      expect(readFileSync(api, "utf8")).toContain(`app.get("${path}"`);
      expect(box.docker.app).toMatchObject(oldAgain);
      const saved = await result(box);
      expect([saved.status, saved.reason]).toEqual(["rolled-back", reason]);
    });

    it.each([
      ["the spare answers in time", [waits, sells]],
      ["it never answers the question", [""]],
      ["a question was lost as it opened", [waits, "", sells]],
      ["it waits for something else", ['{"acceptingSales":false,"waitingFor":"bucket"}']],
    ])("stays on the new version when %s", async (_, answers) => {
      const box = await opensWith(answers, []);
      await box.recover();
      expect(box.docker.app).toMatchObject({ ...opensAgain, starts: 2 });
      const { status, reason, notOpened } = await result(box);
      expect([status, reason, notOpened]).toEqual(["upgraded", undefined, undefined]);
    });

    it("gives a server that hangs no extra minute to answer", async () => {
      const box = await opensWith([]);
      Object.assign(box.docker, { opening: hangs, node: () => (box.elapse(20_000), "") });
      await box.recover();
      expect(box.calls.filter(asks)).toHaveLength(1);
    });

    it("looks no further once a box without the mark has opened", async () => {
      const box = await opensWith([sells], [], {});
      const from = box.calls.length;
      await box.recover();
      const looks = ([verb, , more]) => verb === "inspect" && more === undefined;
      expect(box.calls.slice(from).filter(looks)).toEqual([]);
    });

    it.each(["as it opens", "as it stops"])("stays when it writes %s", async (when) => {
      const box = await opensWith([waits]);
      const write = () => box.sql(SALE);
      if (when === "as it opens") box.docker.opening = write;
      else box.docker.stopping = () => ((box.docker.stopping = () => {}), write());
      await box.recover();
      expect(box.docker.app).toMatchObject(opensAgain);
      expect(box.count("sales")).toBe(2);
      expect(await result(box)).toMatchObject({ status: "upgraded", notOpened: true });
    });

    it.each([
      ["one box", {}, false],
      ["a spare", { spare: true }, false],
      ["an older attempt", { unhealthyBefore: undefined }, true],
    ])("without the mark nothing new is asked, done or saved: %s", async (_, mark, older) => {
      const box = await opensWith([waits], [waits], mark);
      const before = await box.marker();
      const file = join(await box.attempt(), "attempt.json");
      const from = box.calls.length;
      let last;
      // Slow to open, so that the installer looks again after the first wait.
      if (!older) box.docker.agentOpening = (agent) => (agent.health = "unhealthy");
      box.docker.down = (args) => {
        if (args[1] === "print-agent-id") box.docker["print-agent"].health = "healthy";
        if (args.includes("rm")) last ??= JSON.parse(readFileSync(file, "utf8"));
        return false;
      };
      await box.recover();
      const steps = box.calls.slice(from).flat();
      const starts = steps.filter((word) => /^--(no-start|wait|restart=.+)$/.test(word));
      const [no, always] = ["--restart=no", "--restart=unless-stopped"];
      const reopened = ["--no-start", always, always];
      expect(starts).toEqual(
        older
          ? [always, always, "--wait"]
          : ["--no-start", no, always, "--wait", ...reopened, ...reopened],
      );
      expect(steps).not.toContain("exec");
      const finishedAt = expect.any(String);
      expect(last).toEqual({ ...before, finishedAt });
      const saved = { ...before.versions, status: "upgraded", finishedAt };
      expect(await result(box)).toEqual({ ...saved, attemptId: expect.any(String) });
      expect(box.docker.app).toMatchObject({ ...opensAgain, starts: 2 });
    });

    it.each([
      "asking the new version",
      "closing it",
      "putting back",
      "starting the old one",
      "asking the old one",
      "cleaning up",
    ])("ends the same after a power cut while %s", async (moment) => {
      const mark = { main: true, unhealthyBefore: ["print-agent"] };
      const box = await opensWith([waits], [waits], mark, hangs);
      const { docker } = box;
      const cut = () => (docker.down = () => true);
      const { node } = docker;
      const asking = moment.startsWith("asking the new");
      if (moment.startsWith("asking"))
        docker.node = (app) => (isNew(app) === asking && cut(), node(app));
      else if (moment === "closing it") docker.stopping = cut;
      else if (moment === "cleaning up") docker.down = (args) => args.includes("rm");
      else docker.down = (args) => args.includes("up") && !isNew(docker.app);
      await expect(box.recover()).rejects.toThrow("Cannot connect to the Docker daemon");
      if (moment === "putting back") {
        await box.save({ phase: "restoring", target: undefined });
        rmSync(join(box.root, "state/venue/venue.db"));
      }
      Object.assign(docker, { down: () => false, stopping: () => {}, node });
      for (const name of ["app", "print-agent"]) docker[name].running = false;
      const asked = box.calls.filter(asks).length;
      await box.recover("offline-recovery");
      await box.recover();
      expect(docker.app).toMatchObject(oldAgain);
      expect(box.count("sales")).toBe(1);
      expect(await result(box)).toMatchObject({ status: "rolled-back", reason: "spare" });
      expect(await box.attempts()).toEqual([]);
      if (moment === "cleaning up") expect(box.calls.filter(asks)).toHaveLength(asked);
    });
  });

  describe("on the main box of a pair, at night", () => {
    const paired = "Waitron could not check the upgrade with the other box.";
    const isQuestion = (args) => args.at(-1).includes("/tmp/waitron-upgrade-main.sock");
    const isTrialSale = (args) => args[0] === "run" && args.at(-1) === "sale";
    const waits = { status: "deferred", reason: "spare-not-ready" };
    const offered = { status: "offered", version: "1.2.3" };
    const chart = (serving, other) =>
      JSON.stringify({
        body: {
          nodes: [
            { nodeId: serving, standing: "serving-primary" },
            { nodeId: other, standing: "serving-secondary" },
          ],
        },
      });

    /** At night, beside a spare. `turn` is what the running Waitron holds and hears of its spare. */
    async function mainBox({ named = null, ready = false } = {}) {
      const box = await night();
      box.sql(`create table nodes (id); insert into nodes values ('one'), ('two');
        create table node_membership (id, document);
        insert into node_membership values (1, '${chart("one", "two")}')`);
      const node = join(box.root, "state/venue/node.db");
      box.sql("insert into box values ('one', 'primary', 'primary')", node);
      const baseline = "../../../packages/node-db/drizzle/0000_baseline.sql";
      const tables = readFileSync(new URL(baseline, import.meta.url), "utf8");
      box.sql(tables.match(/CREATE TABLE `node_handover_operations`[^;]+;/)[0], node);
      const operation = (state) => {
        const row = `'one', '${state}', 'source', 'controlled', 'one', 'two', '{}', ''`;
        box.sql(
          `insert into node_handover_operations values (${row}, '${state}', '', '', '')`,
          node,
        );
      };
      REAL_CLOSED_STATES.forEach(operation);
      const turn = { named, ready };
      box.docker.main = (script) => {
        turn.named = /name ([\d.]+)/.exec(script)?.[1] ?? turn.named;
        return JSON.stringify({ main: true, ...turn }) + "\n";
      };
      box.docker.node = () => '{"acceptingSales":true}';
      return { ...box, turn, node, operation, questions: () => box.calls.filter(isQuestion) };
    }
    const untouched = async (box) => {
      expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 0 });
      expect(box.calls.some((args) => args.includes("stop"))).toBe(false);
      expect(await box.attempts()).toEqual([]);
    };

    it("tries the version with a test sale on a copy without a network, and only then names it", async () => {
      const box = await mainBox();
      let time = "";
      box.docker.trialSale = async (args) => {
        const clock = args.find((arg) => arg.includes("dst=/run/waitron-box"));
        const client = createConnection(join(clock.match(/src=([^,]+)/)[1], "box.sock"));
        client.write("clock.status\n");
        for await (const chunk of client) time += chunk;
      };
      expect(await box.check()).toEqual(offered);
      expect(box.turn.named).toBeNull();
      expect(await box.apply()).toEqual(waits);
      expect(box.turn.named).toBe("1.2.3");
      await untouched(box);
      const sale = box.calls.find(isTrialSale);
      const copy = `${box.root}.upgrade-trial`;
      expect(sale[sale.indexOf("--network") + 1]).toBe("none");
      expect(sale.filter((arg) => arg === "--network")).toHaveLength(1);
      expect(sale.filter((_, at) => sale[at - 1] === "--mount")).toEqual([
        `type=bind,src=${copy}/state,dst=/var/lib/waitron/state`,
        `type=bind,src=${copy}/clock,dst=/run/waitron-box,readonly`,
      ]);
      expect(sale.some((arg) => /^(-v|--volume|--volumes-from)/.test(arg))).toBe(false);
      expect(sale.slice(-3)).toEqual(["sha256:app:new", "/app/upgrade-checks.js", "sale"]);
      const naming = box.calls.findIndex((args) => isQuestion(args) && /name 1/.test(args.at(-1)));
      expect(naming).toBeGreaterThan(box.calls.indexOf(sale));
      expect(JSON.parse(time)).toMatchObject({ ok: true, synchronised: true });
    });

    it.each(["trial", "sale"])("names nothing after a failed %s, and stays open", async (check) => {
      const box = await mainBox();
      if (check === "sale") box.docker.refuseSale = true;
      else box.docker.refuseTrial = true;
      await expect(box.apply()).rejects.toThrow(`Online migration ${check} failed`);
      expect(box.turn.named).toBeNull();
      expect(await box.waiting()).toMatchObject({ version: "1.2.3", reason: "checks" });
      await untouched(box);
    });

    it("keeps the warning about an unconfirmed backup on a night when the spare is not ready", async () => {
      const box = await mainBox({ named: "1.2.3" });
      const at = new Date(start - 86_400_000).toISOString();
      const version = "1.2.3";
      const last = { installed: "1.2.2", version, since: at, reason: "backup", failedAt: at };
      await writeFile(`${box.root}.upgrade-waiting.json`, JSON.stringify(last));
      expect(await box.check()).toEqual(waits);
      expect(await box.waiting()).toEqual(last);
    });

    it("tries nothing again while the spare is not ready, and goes on or starts over by itself", async () => {
      const box = await mainBox({ named: "1.2.3" });
      expect(await box.check()).toEqual(waits);
      expect(await box.waiting()).toMatchObject({ version: "1.2.3", reason: "spare" });
      box.turn.ready = true;
      expect(await box.check()).toEqual(offered);
      Object.assign(box.turn, { named: null, ready: false }); // Lost at a restart, or too old.
      expect(await box.check()).toEqual(offered);
      box.turn.named = "1.2.2"; // The offer has moved on.
      expect(await box.check()).toEqual(offered);
      Object.assign(box.turn, { named: null, ready: true });
      expect(await box.apply()).toEqual({ status: "upgraded" });
    });

    it("installs once its spare is ready, and asks it last of all before closing", async () => {
      const box = await mainBox({ named: "1.2.3", ready: true });
      box.sql("delete from box", box.node); // A main box that never changed its role has none saved.
      expect(await box.apply()).toEqual({ status: "upgraded" });
      expect(box.docker.app).toMatchObject(opensAgain);
      const last = box.calls.findLastIndex(isQuestion);
      const held = box.calls.findIndex((args) => args[1] === "--restart=no");
      const closing = box.calls.findIndex((args) => args[0] === "stop");
      expect(last).toBeGreaterThan(held);
      expect(closing).toBeGreaterThan(last);
      const between = box.calls.slice(last + 1, closing);
      expect(
        between.every((args) => ["inspect", "logs"].includes(args[0]) || args.includes("ps")),
      ).toBe(true);
      expect(box.questions().at(-1).at(-1)).not.toContain("name ");
      expect(box.calls.filter((args) => args.at(-1) === "sale")).toHaveLength(2);
      const boot = new URL("../../../apps/server/src/boot.ts", import.meta.url);
      const socket = readFileSync(boot, "utf8").match(/"([^"]+upgrade-main\.sock)"/)?.[1];
      expect(box.questions()[0].at(-1)).toContain(JSON.stringify(socket));
    });

    it.each([
      ["that the spare is not ready", '{"main":true,"named":"1.2.3","ready":false}'],
      ["another version", '{"main":true,"named":"1.2.4","ready":true}'],
    ])("stays open when the last answer before closing is %s", async (_, last) => {
      const box = await mainBox({ named: "1.2.3", ready: true });
      const { main } = box.docker;
      box.docker.main = (script) => (box.docker.app.rule === "no" ? last : main(script));
      expect(await box.apply()).toEqual(waits);
      await untouched(box);
    });

    it("names nothing when Waitron stopped before the trial", async () => {
      const box = await mainBox();
      const { main } = box.docker;
      box.docker.main = (script) => {
        box.docker.app.running = false;
        return main(script);
      };
      expect(await box.apply()).toEqual({ status: "deferred", reason: "backup" });
      expect(box.turn.named).toBeNull();
    });

    it("still needs its own backup, a quiet hour and the night", async () => {
      const box = await mainBox({ named: "1.2.3", ready: true });
      box.docker.backup = () => "failed";
      expect(await box.apply()).toEqual({ status: "deferred", reason: "backup" });
      box.docker.backup = undefined;
      await rm(`${box.root}.upgrade-waiting.json`);
      box.sql("insert into working_orders values ('open', '2026-11-21T03:44:00.000Z', null)");
      const busy = "venue has recent or unresolved trading activity";
      expect(await box.check()).toEqual({ status: "deferred", reason: busy });
      expect(await box.apply()).toEqual({ status: "deferred", reason: busy });
      const asked = box.questions().length;
      vi.setSystemTime(start + 8 * 3_600_000);
      expect((await box.check()).reason).toContain("outside");
      expect(box.questions()).toHaveLength(asked);
      await untouched(box);
    });

    const switches = [
      [
        "no longer the main box",
        (box) => box.sql("update box set singleton_role = 'secondary'", box.node),
      ],
      [
        "behind a chart that names the spare",
        (box) => box.sql(`update node_membership set document = '${chart("two", "one")}'`),
      ],
      ["part way through a handover", (box) => box.operation("prepared")],
    ];
    it.each(switches)("is not closed once it is %s", async (_, act) => {
      const box = await mainBox({ named: "1.2.3", ready: true });
      const { main } = box.docker;
      box.docker.main = (script) => {
        if (box.docker.app.rule === "no") act(box);
        return main(script);
      };
      expect(await box.apply()).toEqual({ status: "deferred", reason: paired });
      await untouched(box);
      expect(await box.check()).toEqual({ status: "deferred", reason: paired });
    });

    it.each(switches)("opens again at once if, while closing, it is %s", async (_, act) => {
      const box = await mainBox({ named: "1.2.3", ready: true });
      let saved;
      box.docker.stopping = () => act(box);
      box.docker.returning = () =>
        (saved = readdirSync(`${box.root}.upgrades`, { recursive: true }).join());
      expect(await box.apply()).toEqual({ status: "deferred-at-stop", reason: paired });
      expect(saved).toContain("attempt.json");
      expect(saved).not.toContain("copies");
      expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 1 });
      expect(await box.attempts()).toEqual([]);
    });

    it("starts again when it had closed itself to restart", async () => {
      const box = await mainBox({ named: "1.2.3", ready: true });
      const { main } = box.docker;
      box.docker.main = (script) => {
        if (box.docker.app.rule !== "no") return main(script);
        box.docker.app.running = false;
        return "";
      };
      expect(await box.apply()).toEqual(waits);
      expect(box.docker.app).toMatchObject({ ...oldAgain, starts: 1 });
    });

    it.each([
      "",
      "null",
      '{"main":false,"named":"1.2.3","ready":true}',
      '{"main":"yes","named":"1.2.3","ready":true}',
      '{"main":true,"named":"1.2.3","ready":"yes"}',
    ])("is refused as before after the answer %j", async (answer) => {
      const box = await mainBox();
      box.docker.main = () => answer;
      expect(await box.check()).toEqual({ status: "deferred", reason: paired });
      await expect(box.apply()).rejects.toThrow(paired);
      expect(box.calls.some(isTrialSale)).toBe(false);
      await untouched(box);
    });

    const byHand = (box, spare) => {
      const state = { spare };
      box.docker.main = (script) =>
        script.includes('"spare\\n"') ? JSON.stringify({ main: true, spare: state.spare }) : "";
      return state;
    };
    const runs = (version, finished = true) => ({ version, finished, result: null });
    const older = "The spare box does not run this version yet.";
    const unfinished = "The spare box has not finished updating.";
    const silent =
      "The spare box does not answer, so this box may wait for it before it sells again.";

    it("installs by hand by day, as one box does, once its spare runs the version", async () => {
      const box = await mainBox();
      vi.setSystemTime(start + 8 * 3_600_000);
      byHand(box, runs("1.2.3"));
      box.docker.backup = () => "failed";
      const confirm = vi.fn(() => true);
      expect(await box.applyByHand(confirm)).toMatchObject({ target: "candidate", main: true });
      expect(confirm.mock.calls).toEqual([[expect.stringContaining("up-to-date backup")]]);
      expect(box.docker.app).toMatchObject(opensAgain);
      expect(box.calls.some(isTrialSale)).toBe(false);
      expect(box.questions().some((args) => args.at(-1).includes("name "))).toBe(false);
      // `waitron.sh` gives no `--release` for the version that the box already runs.
      const again = ["prepare-fixture", "waitron.sh", "__candidate", "v1.2.3"];
      expect(await box.applyByHand(confirm, again)).toMatchObject({ target: "candidate" });
      const main = [...again.slice(0, -1), "main"];
      await expect(box.applyByHand(confirm, main)).rejects.toThrow(older);
    });

    it.each([
      ["runs an older version", runs("1.2.2"), older],
      ["runs the version but is not finished", runs("1.2.3", false), unfinished],
    ])("is refused by hand while its spare %s, before or after download", async (_, spare, why) => {
      const box = await mainBox();
      const state = byHand(box, spare);
      const confirm = vi.fn(() => true);
      await expect(box.applyByHand(confirm)).rejects.toThrow(new Error(why));
      expect(box.calls.some((args) => args.at(-1) === "trial")).toBe(false);
      state.spare = runs("1.2.3");
      box.docker.releaseCheck = () => (state.spare = spare);
      await expect(box.applyByHand(confirm)).rejects.toThrow(new Error(why));
      expect(confirm).not.toHaveBeenCalled();
      await untouched(box);
    });

    it("asks the person once about a silent spare, then stays on the new version and says that it waits", async () => {
      const box = await mainBox();
      byHand(box, null);
      await expect(box.applyByHand(() => false)).rejects.toThrow(silent);
      await untouched(box);
      box.docker.node = () => (
        box.elapse(100_000),
        '{"acceptingSales":false,"waitingFor":"spare"}'
      );
      const confirm = vi.fn(() => true);
      const result = await box.applyByHand(confirm);
      expect(result).toMatchObject({ target: "candidate", waitsForSpare: true });
      expect(result).not.toHaveProperty("notOpened");
      await expect(readFile(`${box.root}.upgrade-result.json`)).rejects.toThrow("ENOENT");
      expect(confirm.mock.calls.map(([reason]) => reason)).toEqual([silent]);
      expect(confirm.mock.calls[0][3]).toContain('type "upgrade"');
      expect(confirm.mock.calls[0][3]).not.toContain("backup");
      expect(box.docker.app).toMatchObject(opensAgain);
    });

    it("is refused by hand as before while its spare has not finished joining", async () => {
      const box = await mainBox();
      box.docker.main = () => '{"main":false}';
      await expect(box.applyByHand(() => true)).rejects.toThrow(paired);
      await untouched(box);
    });

    it("asks nothing by hand on one box", async () => {
      const box = await mainBox();
      box.sql(`delete from nodes where id = 'two'; update node_membership set document =
        '{"body":{"nodes":[{"nodeId":"one","standing":"serving-primary"}]}}'`);
      byHand(box, runs("1.2.2"));
      const result = await box.applyByHand(() => false);
      expect(result).toMatchObject({ target: "candidate" });
      expect(result.main).toBeUndefined();
      expect(box.questions()).toEqual([]);
    });

    const again = { status: "deferred", reason: "version-returned" };
    const noSpare = '{"acceptingSales":false,"waitingFor":"spare"}';
    const sells = '{"acceptingSales":true}';
    it.each([
      ["spare", "waits too", [noSpare], offered],
      ["spare", "waits at first", [noSpare, sells], offered],
      ["version", "sells", [sells], again],
    ])(
      "goes back when it cannot reach the spare; the reason is the %s if the old version %s",
      async (reason, _, old, next) => {
        const box = await mainBox({ named: "1.2.3", ready: true });
        let saved;
        let answers = [...old];
        box.docker.node = (app) => {
          box.elapse(100_000);
          if (app.image === "sha256:app:new") {
            const [attempt] = readdirSync(`${box.root}.upgrades`);
            saved = readFileSync(join(`${box.root}.upgrades`, attempt, "attempt.json"), "utf8");
          } else return answers.length > 1 ? answers.shift() : answers[0];
          return noSpare;
        };
        expect(await box.apply()).toMatchObject({ status: "rolled-back" });
        expect(JSON.parse(saved).main).toBe(true);
        expect(box.docker.app).toMatchObject(oldAgain);
        const result = JSON.parse(await readFile(`${box.root}.upgrade-result.json`, "utf8"));
        expect(result.reason).toBe(reason);
        expect(await box.check()).toEqual(again);
        expect(await box.apply()).toEqual(again);
        expect(box.docker.app.starts).toBe(1);
        vi.setSystemTime(start + 86_400_000);
        expect(await box.check()).toEqual(next);
        if (next === again) return;
        answers = [...old];
        expect(await box.apply()).toMatchObject({ status: "rolled-back" });
        expect(await box.check()).toEqual(again);
      },
    );

    it("refuses a version from another producer, and names nothing", async () => {
      const box = await mainBox();
      box.docker.producer = (image) =>
        JSON.stringify({
          Env: [`WAITRON_PRODUCER_TAX_ID=${image}`],
          Labels: { "org.opencontainers.image.ref.name": "v1.2.3" },
        });
      expect(await box.apply()).toEqual({ status: "deferred", reason: otherProducer });
      expect(box.turn.named).toBeNull();
      await untouched(box);
    });

    it.each([
      ["closing", "sha256:app:old"],
      ["opening", "sha256:app:new"],
    ])("recovers without asking after a power cut while %s", async (moment, image) => {
      const box = await mainBox({ named: "1.2.3", ready: true });
      const silent = () => (box.docker.down = () => true);
      box.docker[moment === "opening" ? "opening" : "stopping"] = silent;
      await expect(box.apply()).rejects.toThrow("Cannot connect to the Docker daemon");
      for (const name of ["app", "print-agent"]) box.docker[name].running = false;
      Object.assign(box.docker, { down: () => false, opening: () => {}, stopping: () => {} });
      // The process a real cut ends lets go of these; this one still holds them.
      for (const lock of ["recovery.lock", "venue/venue.lock"])
        await rm(join(box.root, "state", lock), { force: true });
      const asked = box.questions().length;
      box.docker.main = () => "";
      await box.recover("offline-recovery");
      await box.recover();
      expect(box.questions()).toHaveLength(asked);
      expect(box.docker.app).toMatchObject({ image, running: true, rule: "unless-stopped" });
      expect(await box.attempts()).toEqual([]);
    });
  });

  describe("on a box that shows the failure page", () => {
    const busy = "venue has recent or unresolved trading activity";
    const before = "'2026-11-21T03:40:00.000Z'";
    const later = before.replace("40", "46");
    const openBill = `insert into working_orders values ('open', ${before}, null)`;
    const offered = { status: "offered", version: "1.2.3" };
    const noBackup = { status: "deferred", reason: "backup" };
    const sick = (container) => (container.health = "unhealthy");
    const untouched = (box) =>
      expect(box.calls.filter((args) => args.includes("stop"))).toEqual([]);
    async function pageBox() {
      const box = await night();
      sick(box.docker.app);
      const backup = () => Promise.reject(new Error("no backup socket"));
      Object.assign(box.docker, { page: () => failurePage(), backup, returning: sick });
      return box;
    }

    const billPayment = `insert into bill_payments values ('pending', ${before}, null)`;
    const refund = `insert into refunds values ('pending', ${before}, null)`;
    const card = `insert into payments values ('initiated', ${before}, ${before})`;
    it.each([
      ["an open bill", openBill, () => {}, "upgraded"],
      ["a pending bill payment", billPayment, () => {}, "upgraded"],
      ["a pending refund", refund, () => {}, "upgraded"],
      ["an unfinished card payment", card, () => {}, "upgraded"],
      ["a version that stops", openBill, crashes, "rolled-back"],
      ["a version that runs unhealthy", openBill, hangs, "not-opened"],
    ])("installs at night without a backup answer: %s", async (_, left, opening, status) => {
      const box = await pageBox();
      box.sql(left);
      box.docker.opening = opening;
      expect(await box.check()).toEqual(offered);
      expect(await box.apply()).toMatchObject({ status });
      expect(box.docker.app).toMatchObject(status === "rolled-back" ? oldAgain : opensAgain);
      if (status === "rolled-back")
        expect(await box.check()).toEqual({ status: "deferred", reason: "version-returned" });
    });

    it.each([
      ["the time-confirmation page", () => "<!doctype html>"],
      ["a page after altered protections", () => failurePage({ refused: true })],
      ["an unhealthy server", () => failurePage({ level: "normal" })],
      ["no answer", () => crashes()],
    ])("%s keeps the backup and open-bill waits", async (_, page) => {
      const box = await pageBox();
      box.docker.page = page;
      box.sql(openBill);
      expect(await box.check()).toEqual({ status: "deferred", reason: busy });
      expect(await box.apply()).toEqual({ status: "deferred", reason: busy });
      box.sql("delete from working_orders");
      expect(await box.apply()).toEqual(noBackup);
      untouched(box);
      expect(await box.check()).toEqual(noBackup);
      box.docker.page = () => failurePage(); // Tonight's failed backup does not hold a page box.
      expect(await box.check()).toEqual(offered);
    });

    const trades = (sql) => (box) => (box.docker.stopping = () => box.sql(sql));
    const ends = (hook, when) => (box) => {
      const { [hook]: real, app } = box.docker;
      let asked = 0;
      box.docker[hook] = (args) => {
        if (when(args, ++asked)) app.running = false;
        return real(args);
      };
    };
    const opens = ({ docker }) => (docker.page = () => ((docker.page = undefined), failurePage()));
    it.each([
      ["opening before the stop", opens, "deferred"],
      ["an earlier-dated sale", trades(`insert into sales values (${before})`)],
      ["a payment", trades(`insert into payments values ('captured', ${later}, ${later})`)],
      ["a new bill", trades(`insert into working_orders values ('open', ${later}, null)`)],
      ["the page ending unrestarted", ends("down", (args) => args[1] === "--restart=no")],
      ["the page ending before the last health look", ends("page", (_, asked) => asked === 2)],
    ])("left alone for %s, is offered it again", async (_, act, status = "deferred-at-stop") => {
      const box = await pageBox();
      act(box);
      expect(await box.apply()).toMatchObject({ status });
      expect(box.docker.app).toMatchObject({ ...oldAgain, health: "unhealthy" });
      expect(await box.attempts()).toEqual([]);
      vi.setSystemTime(start + 86_400_000);
      expect(await box.check()).toEqual(offered);
    });

    it("installs nothing when the box's own copy cannot be put back", async () => {
      const box = await pageBox();
      box.docker.opening = () => expect.unreachable("the new version was opened");
      box.docker.stopping = () => writeFileSync(join(box.root, "state/venue/node.db"), "");
      const reason = "The saved copy cannot be put back: venue/node.db (it is empty)";
      expect(await box.apply()).toEqual({ status: "rolled-back", reason });
      expect(box.docker.app).toMatchObject(oldAgain);
      expect(box.count("sales")).toBe(1);
    });

    const paused = '{"version":1,"revision":1,"automatic":false,"start":"03:00","end":"05:00"}';
    const spare = "create table nodes (id); insert into nodes values (1), (2)";
    it.each([
      ["the hours", () => vi.setSystemTime(start + 8 * 3_600_000), "outside the offered upgrade"],
      ["the switch", (box) => writeFileSync(`${box.root}.upgrade-settings.json`, paused), "paused"],
      ["Cloud's pause", ({ docker }) => (docker.held = true), "release-unavailable"],
      ["a spare", (box) => box.sql(spare), "the upgrade with the other box"],
      ["a missing table", (box) => box.sql("drop table working_orders"), "no such table"],
    ])("still waits for %s", async (_, act, why) => {
      const box = await pageBox();
      act(box);
      const reason = expect.stringContaining(why);
      expect(await box.check()).toEqual({ status: "deferred", reason });
      const refused = await box.apply().catch((error) => ({ reason: error.message }));
      expect(refused).toMatchObject({ reason });
      untouched(box);
    });

    it("lets a person install the repaired version by day", async () => {
      const box = await pageBox();
      vi.setSystemTime(start + 8 * 3_600_000);
      box.sql(openBill);
      await expect(box.applyByHand(() => false)).rejects.toThrow("could not confirm");
      untouched(box);
      const confirm = vi.fn(() => true);
      expect(await box.applyByHand(confirm)).toMatchObject({ target: "candidate" });
      expect(confirm).toHaveBeenCalledOnce();
      expect(box.docker.app).toMatchObject(opensAgain);
      expect(await box.attempts()).toEqual([]);
      box.docker.app.image = "sha256:app:old";
      box.docker.opening = hangs;
      expect(await box.applyByHand(confirm)).toMatchObject({
        target: "old",
        failure: "the new version did not open (app)",
      });
      expect(box.docker.app).toMatchObject(oldAgain);
      expect(await box.attempts()).toEqual([]);
      expect(await box.result()).toBe("rolled-back");
      box.docker.opening = () => {};
      expect(await box.applyByHand(confirm)).toMatchObject({ target: "candidate" });
      await expect(box.result()).rejects.toMatchObject({ code: "ENOENT" });
    });
  });
});
