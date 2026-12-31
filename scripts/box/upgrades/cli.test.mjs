import { expect, it, onTestFinished, vi } from "vitest";
import * as fs from "node:fs/promises";
import { join, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, URL } from "node:url";
import { createHash } from "node:crypto";
import { offerTrustFixture } from "./offers.test-support.mjs";
import { confirmUpgrade, recheckOfferedUpgrade, runUpgradeCli, runUpgradeCliMain } from "./cli.mjs";

async function fixture() {
  const root = await fs.mkdtemp(join(tmpdir(), "upgrade-cli-"));
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
  const box = join(root, "box");
  await fs.mkdir(box);
  return { root, box, directory: join(root, "box.upgrades", "attempt") };
}

it("reports the retained manual refusal read-only, including from the installed executable", async () => {
  const f = await fixture();
  await fs.mkdir(f.directory, { recursive: true });
  const marker = {
    mode: "manual",
    phase: "awaiting-choice",
    copied: true,
    paths: ["/live/state"],
    images: { old: { app: "sha256:old" }, candidate: { app: "sha256:new" } },
    failure: "sale refused",
  };
  const text = JSON.stringify(marker);
  await fs.writeFile(join(f.directory, "attempt.json"), text);
  const forbidden = async () => {
    throw new Error("status must not call Docker");
  };
  expect(await runUpgradeCli(["status", f.box], { run: forbidden })).toEqual(marker);
  expect(await runUpgradeCli(["apply-offered-upgrade", f.box], { run: forbidden })).toEqual({
    status: "deferred",
    reason: "upgrade-pending",
  });
  const invoked = await promisify(execFile)(process.execPath, [
    new URL("./cli.mjs", import.meta.url).pathname,
    "status",
    f.box,
  ]);
  expect(JSON.parse(invoked.stdout)).toEqual(marker);
  expect(await fs.readFile(join(f.directory, "attempt.json"), "utf8")).toBe(text);
  expect(await fs.readdir(f.root)).toEqual(["box", "box.upgrades"]);
});

it("leaves an unknown nonempty attempt held for inspection before apply, restore or keep", async () => {
  const f = await fixture();
  await fs.mkdir(f.directory, { recursive: true });
  await fs.writeFile(join(f.directory, "evidence"), "retain");
  for (const verb of ["status", "apply", "restore", "keep"]) {
    await expect(
      runUpgradeCli([verb, f.box, ...(verb === "apply" ? ["must-not-run"] : [])]),
    ).rejects.toThrow("upgrade attempt has no readable marker");
  }
  expect(await fs.readFile(join(f.directory, "evidence"), "utf8")).toBe("retain");
});

it("reports no attempt without creating files and refuses an unsupported choice", async () => {
  const f = await fixture();
  expect(await runUpgradeCli(["status", f.box])).toBeNull();
  expect(await fs.readdir(f.root)).toEqual(["box"]);
  await expect(runUpgradeCli(["discard", f.box])).rejects.toThrow(
    "Expected apply, status, restore, keep or offline-recovery",
  );
  await expect(runUpgradeCli(["apply", f.box])).rejects.toThrow(
    "apply requires the candidate preparation command",
  );
  await fs.writeFile(`${f.box}.upgrades`, "not a directory");
  await expect(runUpgradeCli(["status", f.box])).rejects.toMatchObject({ code: "ENOTDIR" });
});

it("refuses offline recovery with Docker running before removing a check tree", async () => {
  const f = await fixture();
  await fs.mkdir(join(f.directory, "check"), { recursive: true });
  await fs.writeFile(join(f.directory, "check", "retained"), "still mounted");
  await fs.writeFile(
    join(f.directory, "attempt.json"),
    JSON.stringify({
      mode: "manual",
      phase: "awaiting-choice",
      copied: true,
      paths: ["/live/state"],
      images: { old: { app: "sha256:old" }, candidate: { app: "sha256:new" } },
    }),
  );
  await expect(
    runUpgradeCli(["offline-recovery", f.box], {
      run: async () => ({ stdout: "active\nactive\n" }),
    }),
  ).rejects.toThrow("Docker must be stopped before offline recovery");
  expect(await fs.readFile(join(f.directory, "check", "retained"), "utf8")).toBe("still mounted");
});

it("clears an empty interrupted attempt through existing recovery without contacting Docker", async () => {
  const f = await fixture();
  await fs.mkdir(f.directory, { recursive: true });
  const run = async () => {
    throw new Error("an empty attempt needs no Docker call");
  };
  expect(await runUpgradeCli(["status", f.box], { run })).toBeNull();
  expect(await fs.readdir(f.directory)).toEqual([]);
  expect(await runUpgradeCli(["restore", f.box], { run })).toBeNull();
  await expect(fs.access(f.directory)).rejects.toMatchObject({ code: "ENOENT" });
});

it.each(["recover", "offline-recovery"])(
  "recovers a folder holding only the unfinished record (%s)",
  async (verb) => {
    const f = await fixture();
    await fs.mkdir(f.directory, { recursive: true });
    await fs.writeFile(join(f.directory, "attempt.json.tmp"), '{"mode":');
    const run = async () => {
      throw new Error("an unfinished record needs no Docker call");
    };
    expect(await runUpgradeCli([verb, f.box], { run })).toBeNull();
    expect(await fs.readdir(`${f.box}.upgrades`)).toEqual([]);
  },
);

it("clears an empty interrupted attempt before an offered upgrade instead of deferring for it", async () => {
  const f = await fixture();
  await fs.mkdir(f.directory, { recursive: true });
  const run = async () => {
    throw new Error("reached Docker");
  };
  await expect(
    runUpgradeCli(["apply-offered-upgrade", f.box, "1.2.2", "1.2.3", "/trust", "prepare"], { run }),
  ).rejects.toThrow("reached Docker");
  await expect(fs.access(f.directory)).rejects.toMatchObject({ code: "ENOENT" });
});

it("holds an interrupted manual candidate on startup without choosing restore or keep", async () => {
  const f = await fixture();
  const state = join(f.box, "state");
  await fs.mkdir(state);
  await fs.mkdir(f.directory, { recursive: true });
  await fs.writeFile(
    join(f.directory, "attempt.json"),
    JSON.stringify({
      mode: "manual",
      phase: "candidate",
      copied: true,
      paths: [state],
      images: { old: { app: "sha256:old" }, candidate: { app: "sha256:new" } },
    }),
  );
  const calls = [];
  const result = await runUpgradeCli(["recover", f.box], {
    run: async (file, args) => {
      calls.push([file, ...args]);
      if (args[0] === "inspect")
        throw Object.assign(new Error("missing check container"), {
          code: 1,
          stderr: "No such container",
        });
      return { stdout: "" };
    },
  });
  expect(result).toMatchObject({ phase: "awaiting-choice", failure: "checks interrupted" });
  expect(JSON.parse(await fs.readFile(join(f.directory, "attempt.json"), "utf8"))).toEqual(result);
  expect(calls.some((args) => args.includes("stop"))).toBe(true);
  expect(calls.some((args) => args.includes("up"))).toBe(false);
  await expect(
    runUpgradeCli(["apply", f.box, "must-not-run"], {
      run: async () => {
        throw new Error("pending Apply must run nothing");
      },
    }),
  ).rejects.toThrow("upgrade pending");
  await fs.mkdir(join(f.directory, "check"));
  await fs.writeFile(join(f.directory, "check", "partial"), "disposable");
  const bin = join(f.root, "bin");
  await fs.mkdir(bin);
  await fs.writeFile(join(bin, "systemctl"), "#!/bin/sh\nprintf 'inactive\\ninactive\\n'\n", {
    mode: 0o700,
  });
  vi.stubEnv("PATH", bin + delimiter + process.env.PATH);
  onTestFinished(() => vi.unstubAllEnvs());
  expect(await runUpgradeCli(["offline-recovery", f.box])).toEqual(result);
  await expect(fs.access(join(f.directory, "check"))).rejects.toMatchObject({ code: "ENOENT" });
});

const offerVerb = "check-upgrade-offer";
const deferred = (reason) => ({ status: "deferred", reason });

it("hides held offers, remembers their serial and asks again before stopping", async () => {
  const asked = [];
  const f = await offerFixture((args) => {
    asked.push(args.at(-1));
    expect(args).toContain("type=volume,src=test_state,dst=/var/lib/waitron/state,readonly");
    expect(args).toContain("WAITRON_CLOUD_ORIGIN=https://cloud.test");
    expect(args.slice(-4, -1)).toEqual([
      "installed-image",
      "/app/upgrade-checks.js",
      "release-held",
    ]);
    return {
      stdout: JSON.stringify([
        { name: "release-held", ok: true, details: args.at(-1) === "1.2.3" || asked.length === 3 },
      ]),
    };
  });
  expect(await f.check(f.offer(4, "1.2.3"))).toEqual({ status: "none" });
  expect(await f.check(f.offer(3, "1.2.4"))).toEqual(deferred("invalid-offer"));
  const next = f.offer(5, "1.2.4");
  expect(await f.check(next)).toEqual({ status: "offered", version: "1.2.4" });
  await expect(
    recheckOfferedUpgrade(f.box, "1.2.3-rc.1", "1.2.4", f.link, (cmd, args) =>
      cmd === "curl" ? { stdout: next } : f.run(cmd, args),
    ),
  ).rejects.toThrow("release-unavailable");
  expect(asked).toEqual(["1.2.3", "1.2.4", "1.2.4"]);
  expect(await runUpgradeCli(["release-held", f.box, "1.2.3"], { run: f.run })).toBe(true);
});
const cloudReply = (details, stderr) => ({
  stdout: JSON.stringify([{ name: "release-held", ok: true, details }]),
  stderr,
});
const cloudAddress = { WAITRON_CLOUD_ORIGIN: "https://cloud.test" };
async function offerFixture(onCheck = () => cloudReply(false), environment = cloudAddress) {
  const { root, box } = await fixture();
  const state = join(root, "state");
  const { trust, link, offer } = await offerTrustFixture(root, "box-one");
  await fs.mkdir(state);
  await fs.writeFile(join(state, "trading.env"), 'WAITRON_NODE_ID="box-one"\n');
  const run = async (command, args) => {
    if (args[0] === "run") return onCheck(args);
    if (args.includes("ps")) return { stdout: "app-id" };
    if (args[0] === "inspect") return { stdout: "installed-image" };
    if (args[0] === "rm") return { stdout: "" };
    if (command === "docker" && args.includes("config"))
      return {
        stdout: JSON.stringify({
          services: { app: { environment } },
          volumes: { state: { name: "test_state" } },
        }),
      };
    if (command === "docker" && args.join(" ") === "volume inspect test_state")
      return { stdout: JSON.stringify([{ Mountpoint: state }]) };
    throw new Error(`unexpected command ${command} ${args.join(" ")}`);
  };
  const check = async (bytes, version = "1.2.3-rc.1", trustDirectory = link) => {
    const stagedOffer = join(root, "offer");
    await fs.writeFile(stagedOffer, bytes);
    return runUpgradeCli([offerVerb, box, version, trustDirectory, stagedOffer], { run });
  };
  return { box, check, link, offer, run, state, trust, record: `${box}.upgrade-offer.json` };
}

async function installVenueZone(state) {
  await fs.mkdir(join(state, "venue"));
  const database = new DatabaseSync(join(state, "venue/venue.db"));
  try {
    database.exec(`create table settings (module text, version integer, doc text);
      insert into settings values ('business_day', 1, '{"timeZone":"Europe/Madrid"}');`);
  } finally {
    database.close();
  }
}

async function quietNight(result = null, onCheck, environment) {
  const f = await offerFixture(onCheck, environment);
  await installVenueZone(f.state);
  const database = new DatabaseSync(join(f.state, "venue/venue.db"));
  database.exec(`create table payments (state, created_at, updated_at);
    create table working_orders (status, opened_at, settled_at);
    create table sales (issued_at);
    create table bill_payments (state, created_at, received_at);
    create table refunds (state, created_at, completed_at);`);
  database.close();
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => vi.useRealTimers());
  vi.setSystemTime(new Date("2026-11-21T02:30:00Z"));
  await fs.writeFile(
    `${f.box}.upgrade-result.json`,
    typeof result === "string" ? result : JSON.stringify(result),
  );
  const run = (command, args) =>
    args.includes("{{.State.Running}}") ? { stdout: "true\n" } : f.run(command, args);
  let serial = 3;
  const check = async (version, verb = "check-offered-upgrade", installed = "1.2.2", output) => {
    const stagedOffer = join(f.box, "..", "offer");
    await fs.writeFile(stagedOffer, f.offer(++serial, version));
    const args = [verb, f.box, installed, f.link, stagedOffer];
    return output ? runUpgradeCliMain(args, { ...output, run }) : runUpgradeCli(args, { run });
  };
  return Object.assign(check, {
    box: f.box,
    permissionPath: `${f.box}.upgrade-permission.json`,
    closeBill() {
      const venue = new DatabaseSync(join(f.state, "venue/venue.db"));
      venue.exec("delete from working_orders");
      venue.close();
    },
    openBill() {
      const venue = new DatabaseSync(join(f.state, "venue/venue.db"));
      venue.exec("insert into working_orders values ('open', '2026-11-20T19:00:00.000Z', null)");
      venue.close();
    },
    settings: (saved) =>
      fs.writeFile(
        `${f.box}.upgrade-settings.json`,
        JSON.stringify({ version: 1, revision: 1, ...saved }),
      ),
    waitingPath: `${f.box}.upgrade-waiting.json`,
    waiting: async () =>
      JSON.parse(await fs.readFile(`${f.box}.upgrade-waiting.json`, "utf8").catch(() => "null")),
  });
}
const wentBack = { fromVersion: "1.2.2", toVersion: "1.2.3", status: "rolled-back" };

it("defers a version that went back on this box", async () => {
  const check = await quietNight(wentBack);
  expect(await check("1.2.3")).toEqual(deferred("version-returned"));
});

it.each([
  ["spare", "2026-11-21T02:20:00.000Z", deferred("version-returned")],
  ["spare", "2026-11-21T01:00:00.000Z", { status: "offered", version: "1.2.3" }],
  ["version", "2026-11-21T01:00:00.000Z", deferred("version-returned")],
])("tries again once a night only for the spare (%s, %s)", async (reason, finishedAt, answer) => {
  const check = await quietNight({ ...wentBack, reason, finishedAt });
  expect(await check("1.2.3")).toEqual(answer);
});

it("offers a newer version after one went back", async () => {
  const check = await quietNight(wentBack);
  expect(await check("1.2.4")).toEqual({ status: "offered", version: "1.2.4" });
});

it("offers again after an upgrade that succeeded", async () => {
  const check = await quietNight({ ...wentBack, status: "upgraded" });
  expect(await check("1.2.3")).toEqual({ status: "offered", version: "1.2.3" });
});

it("a later version is offered after one that stayed", async () => {
  const check = await quietNight({ ...wentBack, status: "upgraded" });
  expect(await check("1.2.4", undefined, "1.2.3")).toEqual({ status: "offered", version: "1.2.4" });
});

it.each(['{"status":', "null"])("an unreadable result blocks nothing (%s)", async (result) => {
  const check = await quietNight(result);
  expect(await check("1.2.3")).toEqual({ status: "offered", version: "1.2.3" });
});

it("check-upgrade-offer still names a version that went back", async () => {
  const check = await quietNight(wentBack);
  expect(await check("1.2.3", offerVerb)).toEqual({ status: "offered", version: "1.2.3" });
});

const firstNight = "2026-11-21T02:30:00.000Z";
const tradingActivity = "venue has recent or unresolved trading activity";
const waits = (reason, rest) => ({
  installed: "1.2.2",
  version: "1.2.3",
  since: firstNight,
  reason,
  ...rest,
});
async function busyNight(onCheck) {
  const check = await quietNight(null, onCheck);
  check.openBill();
  expect(await check("1.2.3")).toEqual(deferred(tradingActivity));
  expect(await check.waiting()).not.toBeNull();
  return check;
}

it("a busy night records the version, the first night and the reason", async () => {
  const check = await busyNight();
  expect(await check.waiting()).toEqual(waits("busy"));
});

it("a second night keeps the first date and changes the reason", async () => {
  const check = await busyNight();
  await check.settings({ automatic: false, start: "03:00", end: "05:00" });
  vi.setSystemTime(new Date("2026-11-22T02:30:00Z"));
  expect(await check("1.2.3")).toEqual(deferred("automatic upgrades are paused"));
  expect(await check.waiting()).toEqual(waits("off"));
});

it("a newer version keeps the first date", async () => {
  const check = await busyNight();
  vi.setSystemTime(new Date("2026-11-22T02:30:00Z"));
  await check("1.2.4");
  expect(await check.waiting()).toEqual(waits("busy", { version: "1.2.4" }));
});

it("skips the rest of a failed backup window across midnight and retries the next night", async () => {
  const check = await quietNight();
  await check.settings({ automatic: true, start: "23:00", end: "04:00" });
  const failed = waits("backup", {
    since: "2026-11-18T22:30:00.000Z",
    failedAt: "2026-11-20T22:30:00.000Z",
  });
  await fs.writeFile(check.waitingPath, JSON.stringify(failed));
  expect(await check("1.2.3")).toEqual(deferred("backup"));
  expect(await check.waiting()).toEqual(failed);
  vi.setSystemTime(new Date("2026-11-21T22:30:00Z"));
  expect(await check("1.2.3")).toEqual({ status: "offered", version: "1.2.3" });
  expect(await check.waiting()).toEqual(failed);
  await check("none");
  expect(await check.waiting()).toBeNull();
});

const permission = { version: "1.2.3", personId: "manager", at: firstNight };

it("accepts only the waiting version, keeps the first manager and allows withdrawal", async () => {
  const check = await quietNight();
  const decide = (allow, version = "1.2.3", personId = "manager") =>
    runUpgradeCli(["upgrade-permission", check.box, JSON.stringify({ version, personId, allow })]);
  await fs.writeFile(check.waitingPath, JSON.stringify(waits("busy")));
  expect(await decide(true)).toEqual({ ok: false, reason: "offer_changed" });
  await fs.writeFile(check.waitingPath, JSON.stringify(waits("backup", { failedAt: firstNight })));
  expect(await decide(true, "1.2.4")).toEqual({ ok: false, reason: "offer_changed" });
  expect(await decide(true)).toEqual({ ok: true, changed: true });
  vi.setSystemTime(new Date("2026-11-22T02:00:00Z"));
  expect(await decide(true, "1.2.3", "second")).toEqual({ ok: true, changed: false });
  expect(JSON.parse(await fs.readFile(check.permissionPath, "utf8"))).toEqual(permission);
  expect(await decide(false)).toEqual({ ok: true, changed: true });
  await expect(fs.stat(check.permissionPath)).rejects.toMatchObject({ code: "ENOENT" });
  await check.settings({ automatic: false, start: "03:00", end: "05:00" });
  expect(await decide(true)).toEqual({ ok: false, reason: "settings_invalid" });
  await fs.writeFile(check.box + ".upgrade-result.json", JSON.stringify(wentBack));
  expect(await decide(true)).toEqual({ ok: false, reason: "offer_changed" });
});

async function allowedNight(result) {
  const check = await quietNight(result);
  await fs.writeFile(check.waitingPath, JSON.stringify(waits("backup", { failedAt: firstNight })));
  await fs.writeFile(check.permissionPath, JSON.stringify(permission));
  return check;
}

it.each([
  ["withdrawn", "none", null],
  ["replaced", "1.2.4", null],
  ["returned", "1.2.3", wentBack],
])(
  "ends permission even during the failed window when the offer is %s",
  async (_, version, result) => {
    const check = await allowedNight(result);
    await check(version);
    await expect(fs.stat(check.permissionPath)).rejects.toMatchObject({ code: "ENOENT" });
    if (version === "1.2.4")
      expect(await check.waiting()).toEqual(waits("backup", { version, failedAt: firstNight }));
    if (result) expect((await check.waiting())?.failedAt).toBeUndefined();
  },
);

it.each([
  [false, "03:00", "05:00"],
  [true, null, null],
])("ends permission on saving automatic %s with start %s", async (automatic, start, end) => {
  const check = await allowedNight();
  const edit = JSON.stringify({ revision: 0, automatic, start, end });
  expect(await runUpgradeCli(["save-upgrade-settings", check.box, edit])).toMatchObject({
    ok: true,
  });
  await expect(fs.stat(check.permissionPath)).rejects.toMatchObject({ code: "ENOENT" });
});

it("keeps permission and the backup failure through an open bill and retries at 03:30", async () => {
  const check = await allowedNight();
  vi.setSystemTime(new Date("2026-11-22T02:00:00Z"));
  check.openBill();
  expect(await check("1.2.3")).toEqual(deferred(tradingActivity));
  expect(await check.waiting()).toEqual(waits("busy", { failedAt: firstNight }));
  check.closeBill();
  vi.setSystemTime(new Date("2026-11-22T02:30:00Z"));
  expect(await check("1.2.3")).toEqual({ status: "offered", version: "1.2.3" });
  expect(JSON.parse(await fs.readFile(check.permissionPath, "utf8"))).toEqual(permission);
  expect((await check.waiting()).failedAt).toBe(firstNight);
});

it("keeps a backup warning on a busy night but replaces it when upgrades are off", async () => {
  const check = await quietNight();
  const failed = waits("backup", { failedAt: firstNight });
  await fs.writeFile(check.waitingPath, JSON.stringify(failed));
  vi.setSystemTime(new Date("2026-11-22T02:30:00Z"));
  check.openBill();
  expect(await check("1.2.3")).toEqual(deferred(tradingActivity));
  expect(await check.waiting()).toEqual(failed);
  await check.settings({ automatic: false, start: "03:00", end: "05:00" });
  expect(await check("1.2.3")).toEqual(deferred("automatic upgrades are paused"));
  expect(await check.waiting()).toEqual(waits("off"));
});

it("the last tick of the night keeps the reason", async () => {
  const check = await busyNight();
  vi.setSystemTime(new Date("2026-11-21T03:45:00Z"));
  const late = deferred("outside the offered upgrade start window in the venue time zone");
  expect(await check("1.2.3")).toEqual(late);
  expect(await check.waiting()).toEqual(waits("busy"));
  await fs.rm(check.waitingPath);
  expect(await check("1.2.3")).toEqual(late);
  expect(await check.waiting()).toBeNull();
});

it("a check that begins before the hours stays refused when its lookup would end inside them", async () => {
  const lookup = vi.fn(() => {
    vi.setSystemTime(new Date("2026-11-21T02:00:01Z"));
    return { stdout: JSON.stringify([{ name: "release-held", ok: true, details: false }]) };
  });
  const check = await quietNight(null, lookup);
  vi.setSystemTime(new Date("2026-11-21T01:59:59Z"));
  expect(await check("1.2.3")).toEqual(
    deferred("outside the offered upgrade start window in the venue time zone"),
  );
  expect(lookup).not.toHaveBeenCalled();
});

it("nothing offered removes the record", async () => {
  const check = await busyNight();
  expect(await check("none")).toEqual(deferred(tradingActivity));
  expect(await check.waiting()).toBeNull();
});

it("a release we paused removes the record", async () => {
  const check = await busyNight((args) => ({
    stdout: JSON.stringify([{ name: "release-held", ok: true, details: args.at(-1) === "1.2.4" }]),
  }));
  expect(await check("1.2.4")).toEqual(deferred(tradingActivity));
  expect(await check.waiting()).toBeNull();
});

const silent = () => cloudReply(null, "Cloud release check unavailable: cloud.unavailable\n");
const installedCheck = "Installed release check unavailable: ";

it("keeps the backup warning when Cloud does not answer the next night", async () => {
  const check = await quietNight(null, silent);
  const failed = waits("backup", { failedAt: firstNight });
  await fs.writeFile(check.waitingPath, JSON.stringify(failed));
  vi.setSystemTime(new Date("2026-11-22T02:30:00Z"));
  expect(await check("1.2.3")).toEqual(deferred("release-check-unavailable"));
  expect(await check.waiting()).toEqual(failed);
});

it("a night without Cloud's answer defers and keeps the first night and the reason", async () => {
  const check = await quietNight(null, silent);
  for (let night = 0; night < 14; night++) {
    vi.setSystemTime(Date.parse(firstNight) + night * 86_400_000);
    expect(await check("1.2.3")).toEqual(deferred("release-check-unavailable"));
    expect(await check.waiting()).toEqual(waits("cloud"));
  }
  expect(await check("1.2.3", offerVerb)).toEqual({ status: "offered", version: "1.2.3" });
});

it("trading and a version that went back keep their reason without Cloud's answer", async () => {
  expect(await (await quietNight(wentBack, silent))("1.2.3")).toEqual(deferred("version-returned"));
  expect(await (await busyNight(silent)).waiting()).toEqual(waits("busy"));
});

it("release-held records the waiting version only for an automatic install", async () => {
  const f = await offerFixture(silent);
  const waiting = `${f.box}.upgrade-waiting.json`;
  const ask = (...args) => runUpgradeCli(["release-held", f.box, "1.2.3", ...args], { run: f.run });
  const before = JSON.stringify(waits("busy", { version: "1.2.1" }));
  await fs.writeFile(waiting, before);
  expect(await ask()).toBeNull();
  expect(await fs.readFile(waiting, "utf8")).toBe(before);
  expect(await ask("1.2.2")).toBeNull();
  expect(JSON.parse(await fs.readFile(waiting, "utf8"))).toMatchObject({ reason: "cloud" });
});

const olderLine = "Cloud release check unavailable";
const setting = "box-setting-marker";
const ended = (stderr, rest) => ({ stderr: `${stderr}invalid spec: ${setting}\n`, ...rest });
it.each([
  ["Cloud silent", silent, null, "Cloud release check unavailable: cloud.unavailable"],
  ["older image, Cloud silent", () => cloudReply(false, olderLine + "\n"), false, olderLine],
  ["not paused", () => cloudReply(false, `${setting}\n`), false, null],
  ["a warning without JSON", () => ({ stdout: "", stderr: olderLine + "\n" }), null, olderLine],
  ["no JSON", () => ({ stdout: setting }), null, installedCheck + "unexpected answer"],
  ["another answer", () => cloudReply("true"), null, installedCheck + "unexpected answer"],
  [
    "a line of another shape",
    () => cloudReply(null, `${olderLine}: ${setting} /run/box\n`),
    null,
    installedCheck + "unexpected answer",
  ],
  [
    "docker run fails",
    ended("", { code: 125 }),
    null,
    installedCheck + "docker run ended with 125",
  ],
  [
    "docker is killed",
    ended("", { signal: "SIGKILL" }),
    null,
    installedCheck + "docker run ended with SIGKILL",
  ],
  [
    "docker compose fails",
    ended("", { code: 1, verb: "compose" }),
    null,
    installedCheck + "docker compose ended with 1",
  ],
  ["a warning, then a failure", ended(olderLine + "\n", { code: 1 }), null, olderLine],
  [
    "time-out",
    ended("", { code: "ABORT_ERR", aborted: true }),
    null,
    installedCheck + "no answer within 60 seconds",
  ],
])(
  "prints why there was no answer, never the box's settings (%s)",
  async (_, reply, held, line) => {
    const written = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const limit = vi.spyOn(globalThis.AbortSignal, "timeout");
    if (reply.aborted) limit.mockReturnValue(globalThis.AbortSignal.abort());
    onTestFinished(() => vi.restoreAllMocks());
    const f = await offerFixture(typeof reply === "function" ? reply : undefined);
    const removed = [];
    const run = (command, args) => {
      if (args[0] === "rm") removed.push(args);
      if (typeof reply === "function" || args[0] !== (reply.verb ?? "run"))
        return f.run(command, args);
      throw Object.assign(new Error(`Command failed: docker ${args.join(" ")} ${setting}`), reply);
    };
    expect(await runUpgradeCli(["release-held", f.box, "1.2.3"], { run })).toBe(held);
    expect(written.mock.calls).toEqual(line === null ? [] : [[line + "\n"]]);
    const container = ["rm", "--force", expect.stringMatching(/^waitron-release-/)];
    expect(removed).toEqual(reply.aborted ? [container] : []);
  },
);

it.each([[{}], [{ WAITRON_CLOUD_ORIGIN: "" }]])(
  "a box without a Cloud address asks nobody and installs as usual (%j)",
  async (environment) => {
    const written = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    onTestFinished(() => written.mockRestore());
    const container = vi.fn(silent);
    const check = await quietNight(null, container, environment);
    expect(await check("1.2.3")).toEqual({ status: "offered", version: "1.2.3" });
    const f = await offerFixture(container, environment);
    expect(await runUpgradeCli(["release-held", f.box, "1.2.3"], { run: f.run })).toBe(false);
    expect(container).not.toHaveBeenCalled();
    expect(written).not.toHaveBeenCalled();
  },
);

it("another installed version starts the date again", async () => {
  const check = await busyNight();
  vi.setSystemTime(new Date("2026-11-22T02:30:00Z"));
  await check("1.2.4", undefined, "1.2.3");
  expect(await check.waiting()).toEqual(
    waits("busy", { installed: "1.2.3", version: "1.2.4", since: "2026-11-22T02:30:00.000Z" }),
  );
});

it("cleared hours give the reason off", async () => {
  const check = await quietNight();
  await check.settings({ automatic: true, start: null, end: null });
  expect(await check("1.2.3")).toEqual(deferred("automatic upgrade hours are cleared"));
  expect(await check.waiting()).toEqual(waits("off"));
});

it("an open bill does not hide that a version is offered", async () => {
  const check = await quietNight();
  check.openBill();
  const output = { stdout: { write: vi.fn() }, stderr: { write: vi.fn() } };
  expect(await check("1.2.3", undefined, undefined, output)).toBe(75);
  expect(output.stdout.write).toHaveBeenCalledExactlyOnceWith(
    JSON.stringify(deferred(tradingActivity)) + "\n",
  );
  expect(await check.waiting()).toMatchObject({ version: "1.2.3" });
});

it("a record that cannot be written stops no upgrade", async () => {
  const check = await quietNight();
  await fs.mkdir(check.waitingPath);
  expect(await check("1.2.3")).toEqual({ status: "offered", version: "1.2.3" });
  expect(await check("none")).toEqual({ status: "none" });
});

it.each([
  '{"installed":',
  "null",
  '{"installed":"1.2.2","version":"1.2.3"}',
  '{"installed":"1.2.2","version":"1.2.3","since":"2026","reason":"busy"}',
])("a malformed record counts as none (%s)", async (bytes) => {
  const check = await quietNight();
  await fs.writeFile(check.waitingPath, bytes);
  expect(await check("1.2.3")).toEqual({ status: "offered", version: "1.2.3" });
  expect(await check.waiting()).toEqual(waits("other"));
});

it.each([
  ["none", "03:29:00", "offer-changed"],
  ["1.2.4", "03:29:00", "offer-changed"],
  ["1.2.3", "03:30:01", "outside the offered upgrade start window"],
  ["1.2.3", "03:30:00", null],
  ["1.2.3", "03:29:00", "version-returned", {}],
  ["1.2.3", "03:29:00", "version-returned", { reason: "spare", finishedAt: "2026-11-21T03:00Z" }],
  ["1.2.3", "03:29:00", null, { reason: "spare", finishedAt: "2026-11-20T03:00Z" }],
])("rechecks target %s at %s UTC: %s after %j", async (target, time, reason, last) => {
  const f = await offerFixture();
  if (last)
    await fs.writeFile(`${f.box}.upgrade-result.json`, JSON.stringify({ ...wentBack, ...last }));
  await f.check(f.offer(4, "1.2.3"));
  await fs.mkdir(join(`${f.box}.upgrades`, "preparing"), { recursive: true });
  await installVenueZone(f.state);
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => vi.useRealTimers());
  vi.setSystemTime(new Date(`2026-11-21T${time}Z`));
  const bytes = f.offer(5, target);
  const run = (command, args) => (command === "curl" ? { stdout: bytes } : f.run(command, args));
  const recheck = recheckOfferedUpgrade(f.box, "1.2.3-rc.1", "1.2.3", f.link, run);
  if (reason) await expect(recheck).rejects.toThrow(reason);
  else await expect(recheck).resolves.toBeUndefined();
  expect(JSON.parse(await fs.readFile(f.record, "utf8"))).toEqual({
    serial: 5,
    digest: createHash("sha256").update(bytes).digest("hex"),
  });
});

it.each([
  [false, "03:00", "05:00", "automatic upgrades are paused"],
  [true, null, null, "automatic upgrade hours are cleared"],
])(
  "rechecks saved settings while an offered release is being prepared (%s, %s–%s)",
  async (automatic, start, end, reason) => {
    let reply = () => cloudReply(false);
    const f = await offerFixture(() => reply());
    await fs.mkdir(join(`${f.box}.upgrades`, "preparing"), { recursive: true });
    await installVenueZone(f.state);
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => vi.useRealTimers());
    vi.setSystemTime(new Date("2026-11-21T02:30:00Z"));
    const run = (command, args) =>
      command === "curl" ? { stdout: f.offer(5, "1.2.3") } : f.run(command, args);
    const recheck = () => recheckOfferedUpgrade(f.box, "1.2.3-rc.1", "1.2.3", f.link, run);
    await expect(recheck()).resolves.toBeUndefined();
    await fs.writeFile(
      `${f.box}.upgrade-settings.json`,
      JSON.stringify({
        version: 1,
        revision: 1,
        automatic,
        start,
        end,
      }),
    );
    await expect(recheck()).rejects.toThrow(reason);
    reply = silent;
    await expect(recheck()).rejects.toThrow(reason);
  },
);

it("checks the installed box's signed offer and remembers a newer pause across calls", async () => {
  const f = await offerFixture();
  const offered = f.offer(4, "1.2.3");
  const paused = f.offer(5, "none");
  expect(await f.check(offered)).toEqual({ status: "offered", version: "1.2.3" });
  expect(JSON.parse(await fs.readFile(f.record, "utf8"))).toEqual({
    serial: 4,
    digest: createHash("sha256").update(offered).digest("hex"),
  });
  expect(await f.check(paused)).toEqual({ status: "none" });
  expect(await f.check(offered)).toEqual(deferred("invalid-offer"));
  expect(JSON.parse(await fs.readFile(f.record, "utf8"))).toEqual({
    serial: 5,
    digest: createHash("sha256").update(paused).digest("hex"),
  });
});

it("defers on a held attempt without running recovery or writing over the evidence", async () => {
  const f = await fixture();
  await fs.mkdir(f.directory, { recursive: true });
  const marker = JSON.stringify({
    mode: "manual",
    phase: "awaiting-choice",
    copied: true,
    paths: ["/live/state"],
    images: { old: { app: "sha256:old" }, candidate: { app: "sha256:new" } },
  });
  await fs.writeFile(join(f.directory, "attempt.json"), marker);
  const result = await promisify(execFile)(process.execPath, [
    fileURLToPath(new URL("./cli.mjs", import.meta.url)),
    offerVerb,
    f.box,
    "1.2.3",
    f.root,
  ]).catch((error) => error);
  expect(result.code).toBe(75);
  expect(result.stdout).toBe(JSON.stringify(deferred("upgrade-pending")) + "\n");
  expect(await fs.readdir(f.directory)).toEqual(["attempt.json"]);
  expect(await fs.readFile(join(f.directory, "attempt.json"), "utf8")).toBe(marker);
});

it.each([
  [offerVerb, { status: "offered", version: "1.2.3" }],
  ["check-offered-upgrade", deferred("upgrade check skipped: could not read the venue time zone")],
])("%s goes past an empty interrupted attempt and leaves it in place", async (verb, expected) => {
  const f = await offerFixture();
  const attempt = join(`${f.box}.upgrades`, "attempt");
  await fs.mkdir(attempt, { recursive: true });
  const stagedOffer = join(f.box, "..", "offer");
  await fs.writeFile(stagedOffer, f.offer(4, "1.2.3"));
  expect(
    await runUpgradeCli([verb, f.box, "1.2.3-rc.1", f.link, stagedOffer], { run: f.run }),
  ).toEqual(expected);
  expect(await fs.readdir(attempt)).toEqual([]);
});

it.each([
  ["missing box ID", "box-id-unavailable", (f) => fs.rm(join(f.state, "trading.env"))],
  ["missing key", "trust-unavailable", (f) => fs.rm(join(f.trust, "spare.pem"))],
  ["bad replay state", "offer-state-unreadable", (f) => fs.writeFile(f.record, '{"serial":5}')],
  ["truncated replay state", "offer-state-unreadable", (f) => fs.writeFile(f.record, '{"serial":')],
  ["failed persistence", "offer-state-unwritable", (f) => fs.mkdir(`${f.record}.tmp`)],
])("defers for %s", async (_name, reason, arrange) => {
  const f = await offerFixture();
  await arrange(f);
  expect(await f.check(f.offer(1, "1.2.3"))).toEqual(deferred(reason));
});

it("defers on an unnumbered version even when the signed list has no offer", async () => {
  const f = await offerFixture();
  expect(await f.check(f.offer(1, "none"), "main")).toEqual(
    deferred("installed-version-unavailable"),
  );
});

it.each([22, 63])("refuses to stage anything when curl exits %i", async (code) => {
  const { box } = await fixture();
  const run = vi.fn(() => {
    throw Object.assign(new Error("curl failed"), { code });
  });
  expect(await runUpgradeCli(["download-upgrade-offer", box], { run })).toBeNull();
  expect(run).toHaveBeenCalledExactlyOnceWith(
    "curl",
    [
      "-q",
      "-fsSL",
      "--proto",
      "=https",
      "--proto-redir",
      "=https",
      "--connect-timeout",
      "15",
      "--max-time",
      "60",
      "--max-filesize",
      "16384",
      "https://github.com/clintongormley/waitron/releases/download/upgrade-offer/waitron-offer.json",
    ],
    undefined,
    { encoding: "buffer", maxBuffer: 16384 },
  );
});

it("refuses the legacy trust directory even when it contains matching keys", async () => {
  const f = await offerFixture();
  expect(await f.check(f.offer(1, "1.2.3"), "1.2.3-rc.1", f.trust)).toEqual(
    deferred("trust-unavailable"),
  );
});

it("writes one JSON line or an error and returns the command's exit code", async () => {
  const { box } = await fixture();
  const stdout = { write: vi.fn() };
  const stderr = { write: vi.fn() };
  const output = { stdout, stderr };
  expect(await runUpgradeCliMain(["status", box], output)).toBe(0);
  expect(stdout.write).toHaveBeenCalledExactlyOnceWith("null\n");
  expect(stderr.write).not.toHaveBeenCalled();

  stdout.write.mockClear();
  expect(await runUpgradeCliMain(["discard", box], output)).toBe(1);
  expect(stdout.write).not.toHaveBeenCalled();
  expect(stderr.write).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Expected apply"));
});

it("admits only the venue-local window and skips a missing, invalid or unreadable zone", async () => {
  const { root, box } = await fixture();
  const state = join(root, "state");
  await fs.mkdir(join(state, "venue"), { recursive: true });
  const database = new DatabaseSync(join(state, "venue/venue.db"));
  onTestFinished(() => database.close());
  database.exec("create table settings (module text, version integer, doc text)");
  const insert = database.prepare("insert into settings values ('business_day', 1, ?)");
  insert.run(JSON.stringify({ timeZone: "Europe/Madrid" }));

  const run = async (file, args) => {
    if (file === "docker" && args.includes("config"))
      return { stdout: '{"volumes":{"state":{"name":"test_state"}}}' };
    if (file === "docker" && args.join(" ") === "volume inspect test_state")
      return { stdout: JSON.stringify([{ Mountpoint: state }]) };
    throw new Error(`unexpected command: ${file} ${args.join(" ")}`);
  };
  const stdout = { write: vi.fn() };
  const stderr = { write: vi.fn() };
  const check = () => runUpgradeCliMain(["check-upgrade-window", box], { run, stdout, stderr });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("TZ", "UTC");
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  for (const [hour, status] of [
    ["01:59:59", 1],
    ["02:00:00", 0],
    ["03:59:59", 0],
    ["04:00:00", 1],
  ]) {
    vi.setSystemTime(new Date(`2026-11-21T${hour}Z`));
    stderr.write.mockClear();
    expect(await check()).toBe(status);
    if (status === 0) expect(stderr.write).not.toHaveBeenCalled();
    else expect(stderr.write).toHaveBeenCalledWith(expect.stringContaining("outside"));
  }
  vi.setSystemTime(new Date("2026-11-21T02:30:00Z"));
  for (const timeZone of [" Europe/Madrid ", "+01:00", "\u221201:00", 3]) {
    database.exec("delete from settings");
    insert.run(JSON.stringify({ timeZone }));
    expect(await check()).toBe(1);
    expect(stderr.write).toHaveBeenLastCalledWith(expect.stringContaining("invalid"));
  }
  database.exec("delete from settings");
  expect(await check()).toBe(1);
  expect(stderr.write).toHaveBeenLastCalledWith(expect.stringContaining("missing"));
  database.exec("drop table settings");
  expect(await check()).toBe(1);
  expect(stderr.write).toHaveBeenLastCalledWith(expect.stringContaining("could not read"));
  expect(stdout.write).not.toHaveBeenCalled();
});

it("saves editable hours, rejects a stale edit and reads the cleared window after restart", async () => {
  const { box } = await fixture();
  const read = () => runUpgradeCli(["read-upgrade-settings", box]);
  const save = (revision, automatic, start, end) =>
    runUpgradeCli([
      "save-upgrade-settings",
      box,
      JSON.stringify({ revision, automatic, start, end }),
    ]);
  expect(await read()).toEqual({
    ok: true,
    result: { version: 1, revision: 0, automatic: true, start: "03:00", end: "05:00" },
  });
  expect(await save(0, false, "23:30", "00:30")).toEqual({
    ok: true,
    result: { version: 1, revision: 1, automatic: false, start: "23:30", end: "00:30" },
  });
  expect(await save(1, true, "23:30", "00:29")).toEqual({ ok: false, reason: "settings_invalid" });
  expect(await save(1, true, "23:30", null)).toEqual({ ok: false, reason: "settings_invalid" });
  expect(await save(0, true, null, null)).toEqual({ ok: false, reason: "settings_stale" });
  expect(await read()).toMatchObject({ result: { revision: 1, automatic: false, start: "23:30" } });
  const cleared = {
    ok: true,
    result: { version: 1, revision: 2, automatic: true, start: null, end: null },
  };
  expect(await save(1, true, null, null)).toEqual(cleared);
  const { stdout } = await promisify(execFile)(process.execPath, [
    new URL("./cli.mjs", import.meta.url).pathname,
    "read-upgrade-settings",
    box,
  ]);
  expect(JSON.parse(stdout)).toEqual(cleared);
});

it.each([
  ["no edit", []],
  ["malformed JSON", ["{"]],
  ["an invalid revision", ['{"revision":"0","automatic":true,"start":null,"end":null}']],
])("refuses a settings save with %s without creating a file", async (_label, edit) => {
  const { box } = await fixture();
  expect(await runUpgradeCli(["save-upgrade-settings", box, ...edit])).toEqual({
    ok: false,
    reason: "settings_invalid",
  });
  await expect(fs.stat(`${box}.upgrade-settings.json`)).rejects.toMatchObject({ code: "ENOENT" });
});

it.each([
  '{"version":',
  '{"version":2,"revision":0,"automatic":true,"start":"03:00","end":"05:00"}',
])("leaves unreadable settings in place (%s)", async (bytes) => {
  const { box } = await fixture();
  const file = `${box}.upgrade-settings.json`;
  await fs.writeFile(file, bytes);
  const window = runUpgradeCli(["check-upgrade-window", box], {
    run: async () => {
      throw new Error("unexpected venue lookup");
    },
  });
  await expect(window).rejects.toThrow("the saved upgrade settings are unreadable");
  const stdout = { write: vi.fn() };
  const stderr = { write: vi.fn() };
  expect(await runUpgradeCliMain(["read-upgrade-settings", box], { stdout, stderr })).toBe(1);
  expect(stdout.write).toHaveBeenCalledExactlyOnceWith('{"ok":false,"reason":"host_failed"}\n');
  expect(
    await runUpgradeCli([
      "save-upgrade-settings",
      box,
      '{"revision":0,"automatic":true,"start":"03:00","end":"05:00"}',
    ]),
  ).toEqual({ ok: false, reason: "host_failed" });
  expect(await fs.readFile(file, "utf8")).toBe(bytes);
});

it.each([
  ["23:30", "01:30", "2026-10-29T22:29:59Z", false],
  ["23:30", "01:30", "2026-10-29T22:30:00Z", true],
  ["23:30", "01:30", "2026-10-30T00:29:59Z", true],
  ["23:30", "01:30", "2026-10-30T00:30:00Z", false],
  ["23:30", "01:30", "2026-12-31T23:50:00Z", true],
  ["23:30", "01:30", "2028-02-29T00:00:00Z", true],
  ["01:30", "04:00", "2026-03-29T01:30:00Z", true],
  ["01:30", "04:00", "2026-10-25T02:30:00Z", true],
  ["02:30", "05:00", "2026-03-29T02:00:00Z", false],
  ["01:00", "02:30", "2026-03-29T00:30:00Z", false],
  ["02:30", "05:00", "2026-10-25T03:00:00Z", false],
  ["01:00", "02:30", "2026-10-25T00:00:00Z", false],
  ["23:00", "02:30", "2026-03-28T23:30:00Z", false],
  ["23:00", "02:30", "2026-10-24T23:30:00Z", false],
  [null, null, "2026-11-21T02:30:00Z", true],
  [null, null, "2026-11-21T01:30:00Z", false],
])("checks offers with saved hours %s–%s at %s", async (start, end, time, allowed) => {
  const f = await offerFixture();
  await installVenueZone(f.state);
  await fs.writeFile(
    `${f.box}.upgrade-settings.json`,
    JSON.stringify({
      version: 1,
      revision: 1,
      automatic: false,
      start,
      end,
    }),
  );
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => vi.useRealTimers());
  vi.setSystemTime(new Date(time));
  const check = runUpgradeCli(["check-upgrade-window", f.box], { run: f.run });
  if (allowed) await expect(check).resolves.toBeUndefined();
  else await expect(check).rejects.toThrow("outside");
});

it.each([
  [false, "upgrade", false],
  [true, "yes", false],
  [true, "upgrade", true],
])("requires typed upgrade on a terminal (tty %s, answer %s)", async (isTTY, answer, expected) => {
  const { PassThrough } = await import("node:stream");
  const input = new PassThrough();
  input.isTTY = isTTY;
  let text = "";
  const output = { write: (chunk) => (text += chunk) };
  input.write(expected ? "\n" : "upgrade\n");
  const choice = confirmUpgrade("Backup failed.", "upgrade", { stdin: input, stderr: output });
  input.end(answer + "\n");
  if (expected) expect(await choice).toBe(true);
  else await expect(choice).rejects.toThrow(isTTY ? "not confirmed" : "no terminal to confirm at");
  expect(text).toContain("Backup failed.");
  if (isTTY) expect(text).toContain('type "upgrade" within 60 seconds');
});

it.each(["keep", "no"])(
  "asks once for an explicit keep after a failed check (%s)",
  async (answer) => {
    const { PassThrough } = await import("node:stream");
    const input = new PassThrough();
    input.isTTY = true;
    let text = "";
    input.write("keep\n");
    const choice = confirmUpgrade("The new version did not pass its check.", "keep", {
      stdin: input,
      stderr: { write: (chunk) => (text += chunk) },
    });
    input.end(answer + "\n");
    if (answer === "keep") expect(await choice).toBe(true);
    else await expect(choice).rejects.toThrow("Keep was not confirmed");
    expect(text.match(/type "keep"/g)).toHaveLength(1);
    expect(text).not.toContain("sales");
  },
);

it("asks in the words given to it", async () => {
  const { PassThrough } = await import("node:stream");
  const input = Object.assign(new PassThrough(), { isTTY: true });
  let text = "";
  const output = { write: (chunk) => (text += chunk) };
  const choice = confirmUpgrade("No answer.", undefined, { stdin: input, stderr: output }, "Go? ");
  input.end("upgrade\n");
  expect(await choice).toBe(true);
  expect(text).toBe("No answer.\nGo? ");
});

it("refuses a silent terminal after one minute", async () => {
  const { PassThrough } = await import("node:stream");
  const input = new PassThrough();
  input.isTTY = true;
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const choice = confirmUpgrade("Backup failed.", "upgrade", {
    stdin: input,
    stderr: new PassThrough(),
  });
  const refused = expect(choice).rejects.toThrow("not confirmed");
  await vi.advanceTimersByTimeAsync(60_000);
  input.end("upgrade\n");
  await refused;
});
