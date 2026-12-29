import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatHostRequest } from "../host-protocol.mjs";
import { readState, writeState } from "./state.mjs";
import { recorded, systemState } from "./state.test-support.mjs";
import { handleSystemRequest } from "./system-host.mjs";

const scratch = mkdtempSync(join(tmpdir(), "waitron-system-host-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
// A real lock on the open file `$2`: macOS has no flock command.
writeFileSync(
  join(scratch, "flock"),
  `#!/bin/bash
[ -z "\${HELD:-}" ] || exit 1
exec perl -MFcntl=:flock -e 'open(my $f, ">&=", $ARGV[0]) or die; exit !flock($f, LOCK_EX|LOCK_NB)' "$2"
`,
  { mode: 0o700 },
);

const PREPARE = "waitron-system-update@prepare.service";
const RESTART = "waitron-system-update@restart.service";
const person = { source: "person", person: "p1" };
const SELLS = ["disk:chip", "container:app", "waitron"];

let root, paths, units, started, log;
beforeEach(() => {
  root = mkdtempSync(join(scratch, "box-"));
  for (const folder of ["boot", "upgrades"]) mkdirSync(join(root, folder));
  paths = {
    boot: join(root, "boot"),
    cmdline: join(root, "cmdline"),
    state: join(root, "state.json"),
    lock: join(root, "lock"),
    upgrades: join(root, "upgrades"),
    systemDate: join(root, "system"),
    request: join(root, "day"),
  };
  writeFileSync(paths.cmdline, "quiet rd.waitron.system=a\n");
  writeFileSync(paths.systemDate, "2026-12-01\n");
  vi.stubEnv("PATH", `${scratch}:${process.env.PATH}`);
  units = {};
  started = [];
  log = vi.fn();
});
afterEach(() => vi.unstubAllEnvs());

const day = () => (existsSync(paths.request) ? readFileSync(paths.request, "utf8") : null);
const run = (command, args) => {
  expect(command).toBe("systemctl");
  if (args[0] === "show") return units[args.at(-1)] ?? "ActiveState=inactive\nJob=\n";
  started.push([args, day()]);
  return "";
};
const ask = async (verb, { date = "2026-12-25", checks = async () => SELLS, ...box } = {}) => {
  const fields = verb === "system.read" ? {} : { date };
  const line = formatHostRequest({ verb, fields, actor: person });
  return JSON.parse(await handleSystemRequest(line, { paths, run, checks, log, ...box }));
};
const refused = (reason) => ({ ok: false, reason });

describe("reading the system's state", () => {
  const idle = {
    ok: true,
    date: "2026-12-01",
    state: "idle",
    step: null,
    target: null,
    reason: null,
    wentBack: false,
    at: null,
  };
  const read = async (change, service) => {
    if (change) await writeState(paths, systemState(change));
    if (service) units[service] = "ActiveState=activating\nJob=\n";
    const reply = await ask("system.read");
    return reply.at === null ? reply : { ...reply, at: "recorded" };
  };
  const shown = (change) => ({ ...idle, target: "2026-12-25", at: "recorded", ...change });

  it("is idle when nothing is recorded", async () => {
    expect(await read()).toEqual(idle);
    expect(log.mock.calls).toEqual([
      [{ verb: "system.read", actor: person, permission: "system.manage" }],
    ]);
  });

  it("names the step while the preparation runs, and a preparation whose service is gone reads as idle", async () => {
    const preparing = { state: "preparing", step: "fetch" };
    expect(await read(preparing, PREPARE)).toEqual(shown(preparing));
    units = {};
    expect(await read()).toEqual(idle);
  });

  const trial = { state: "trial", step: "key", passed: SELLS };
  it.each([
    ["ready", { step: "key" }, { state: "ready" }],
    ["ready, with its restart begun", {}, { state: "restarting" }, RESTART],
    ["on its way into the copy", trial, { state: "restarting" }],
    ["the copy checks itself", { ...trial, system: "a" }, { state: "checking" }],
    ["updated", { ...trial, state: "updated" }, { state: "updated" }],
    ["a step failed", { state: "failed", reason: "fetch" }, { state: "failed", reason: "fetch" }],
    [
      "the trial failed",
      { ...trial, state: "failed", reason: "network" },
      { state: "failed", reason: "network", wentBack: true },
    ],
  ])("%s", async (_name, change, expected, service) => {
    expect(await read(change, service)).toEqual(shown(expected));
  });
});

describe("preparing", () => {
  it("answers before the copy is made, with the day written before the service starts", async () => {
    await writeState(paths, systemState({ state: "failed", reason: "fetch" }));
    expect(await ask("system.prepare")).toEqual({ ok: true });
    expect(started).toEqual([[["start", "--no-block", PREPARE], "2026-12-25\n"]]);
    // So the next read does not show the last result again before the service records its own.
    expect(await readState(paths)).toEqual(
      recorded(systemState({ state: "preparing", step: "copy" })),
    );
  });

  it("reads as preparing before its service has recorded anything, whatever was recorded before", async () => {
    await writeState(paths, systemState({ state: "failed", reason: "fetch", date: "2026-12-20" }));
    await ask("system.prepare");
    units[PREPARE] = "ActiveState=inactive\nJob=812\n";
    expect(await ask("system.read")).toMatchObject({
      state: "preparing",
      step: "copy",
      target: "2026-12-25",
      reason: null,
    });
  });

  it.each([
    ["the preparation runs", () => (units[PREPARE] = "ActiveState=activating\nJob=\n")],
    ["the preparation is about to run", () => (units[PREPARE] = "Job=812\nActiveState=inactive\n")],
    ["the restart runs", () => (units[RESTART] = "ActiveState=activating\nJob=\n")],
    ["something else holds the lock", () => vi.stubEnv("HELD", "1")],
    ["a trial is recorded", () => writeState(paths, systemState({ state: "trial", passed: [] }))],
    ["a trial left its mark", () => writeFileSync(join(paths.boot, "trial"), "b\n")],
  ])("is refused, and changes nothing, while %s", async (_name, begin) => {
    writeFileSync(paths.request, "2026-12-20\n");
    await begin();
    const before = await readState(paths);
    expect(await ask("system.prepare")).toEqual(refused("busy"));
    expect(started).toEqual([]);
    expect(day()).toBe("2026-12-20\n");
    expect(await readState(paths)).toEqual(before);
  });
});

describe("restarting into the copy", () => {
  beforeEach(() => writeState(paths, systemState()));

  it("starts the restart for that day, and leaves the record to it", async () => {
    expect(await ask("system.restart")).toEqual({ ok: true });
    expect(started).toEqual([[["start", "--no-block", RESTART], "2026-12-25\n"]]);
    expect(await readState(paths)).toEqual(recorded(systemState()));
  });

  it.each([
    ["busy", { begin: () => (units[PREPARE] = "ActiveState=activating\nJob=\n") }],
    ["busy", { begin: () => vi.stubEnv("HELD", "1") }],
    ["upgrade_pending", { begin: () => writeFileSync(join(paths.upgrades, "attempt"), "") }],
    ["not_ready", { date: "2026-12-24" }],
    ["not_ready", { begin: () => writeState(paths, systemState({ state: "failed" })) }],
    ["not_running", { checks: async () => ["disk:chip", "container:app"] }],
    ["not_running", { checks: async () => ["disk:chip", "waitron"] }],
  ])("is refused as %s, and changes nothing: %j", async (reason, { begin, ...box }) => {
    await begin?.();
    const before = await readState(paths);
    expect(await ask("system.restart", box)).toEqual(refused(reason));
    expect(started).toEqual([]);
    expect(day()).toBeNull();
    expect(await readState(paths)).toEqual(before);
  });
});

it("answers what it cannot do as failed, and what it does not know as unknown", async () => {
  const run = () => {
    throw new Error("no systemd");
  };
  expect(await ask("system.prepare", { run })).toEqual(refused("host_failed"));
  const line = formatHostRequest({ verb: "network.read", fields: {}, actor: person });
  expect(JSON.parse(await handleSystemRequest(line, { paths }))).toEqual(
    refused("unknown_request"),
  );
  expect(JSON.parse(await handleSystemRequest("system.read", { paths }))).toEqual(
    refused("request_invalid"),
  );
});
