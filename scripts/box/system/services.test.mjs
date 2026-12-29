import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { passingChecks } from "./checks.mjs";
import { readNotes } from "./notes.mjs";
import { runTrial, settleTrial } from "./services.mjs";
import { readState, writeState } from "./state.mjs";
import { grubNote, recorded, systemState } from "./state.test-support.mjs";

const unlessRoot = it.skipIf(process.getuid() === 0);
let folder, paths;
const open = systemState({
  state: "trial",
  passed: ["disk:chip", "network:cable", "network:wifi", "clock", "container:app", "waitron"],
});
const put = (name, line) => writeFileSync(join(paths.boot, name), grubNote(line));
const runs = (system) => writeFileSync(paths.cmdline, `quiet rd.waitron.system=${system}\n`);

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "waitron-services-"));
  paths = {
    boot: join(folder, "boot"),
    cmdline: join(folder, "cmdline"),
    state: join(folder, "opt/state.json"),
  };
  mkdirSync(paths.boot);
  mkdirSync(join(folder, "opt"));
  runs("b");
  put("usual.env", "usual=a\n");
  put("once.env", "");
  writeFileSync(join(paths.boot, "trial"), "b\n");
  await writeState(paths, open);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("the trial", () => {
  /** Each wait takes a second of a ten-second limit, and `meanwhile` is what the box does in it. */
  const trial = (checks, meanwhile = () => {}) => {
    let seconds = 0;
    return runTrial({
      paths,
      checks,
      limitMs: 10_000,
      steady: () => seconds * 1000,
      sleep: async () => meanwhile(++seconds),
    });
  };
  const accepted = async () => {
    expect(await readNotes(paths)).toMatchObject({ usual: "b", mark: null });
    expect(await readState(paths)).toEqual(recorded({ ...open, state: "updated" }));
  };
  const returned = async (reason) => {
    expect(await readNotes(paths)).toMatchObject({ usual: "a", mark: "b" });
    expect(await readState(paths)).toEqual(recorded({ ...open, reason }));
  };

  it("accepts only when every check that passed before passes again", async () => {
    let passing = open.passed.slice(0, -1);
    const usual = [];
    await trial(
      async () => passing,
      async (second) => {
        usual.push((await readNotes(paths)).usual);
        if (second === 3) passing = open.passed;
      },
    );
    expect(usual).toEqual(["a", "a", "a"]);
    await accepted();
  });

  it.each([
    ["container", "container:app"],
    ["network", "network:wifi"],
  ])("goes back and records the check that failed: %s", async (reason, name) => {
    const passing = open.passed.filter((check) => check !== name);
    await expect(trial(async () => passing)).rejects.toThrow("the trial failed");
    await returned(reason);
  });

  it("a check that already failed before does not fail the trial", async () => {
    const passed = open.passed.filter((name) => name !== "clock");
    await writeState(paths, { ...open, passed });
    await trial(async () => passed);
    expect(await readState(paths)).toMatchObject({ state: "updated" });
  });

  it("a trial whose /opt is mounted late is not failed", async () => {
    const text = readFileSync(paths.state);
    rmSync(join(folder, "opt"), { recursive: true });
    await trial(
      async () => open.passed,
      (second) => {
        if (second !== 9) return;
        mkdirSync(join(folder, "opt"));
        writeFileSync(paths.state, text);
      },
    );
    await accepted();
  });

  it("a power cut before the record is closed leaves the mark, and the next start accepts", async () => {
    const temporary = `${paths.state}.tmp`;
    await expect(
      trial(async () => {
        mkdirSync(temporary);
        return open.passed;
      }),
    ).rejects.toMatchObject({ code: "EISDIR" });
    expect(await readNotes(paths)).toMatchObject({ usual: "b", mark: "b" });
    expect(await readState(paths)).toEqual(recorded(open));
    rmSync(temporary, { recursive: true });
    await settleTrial({ paths });
    await accepted();
  });

  unlessRoot("a power cut before the mark is removed keeps the closed record", async () => {
    await expect(
      trial(async () => {
        chmodSync(paths.boot, 0o500);
        return open.passed;
      }),
    ).rejects.toThrow();
    expect(await readState(paths)).toMatchObject({ state: "updated" });
    chmodSync(paths.boot, 0o700);
    expect(await readNotes(paths)).toMatchObject({ mark: "b" });
    await settleTrial({ paths });
    await accepted();
  });

  it("a trial with a failing mount returns: /boot never comes, and nothing is written under it", async () => {
    rmSync(paths.boot, { recursive: true });
    mkdirSync(paths.boot);
    await expect(trial(async () => open.passed)).rejects.toThrow("the trial failed: start");
    expect(existsSync(join(paths.boot, "usual.env"))).toBe(false);
    expect(await readState(paths)).toEqual(recorded({ ...open, reason: "start" }));
  });

  it("a trial with a failing mount returns: /opt never comes", async () => {
    rmSync(join(folder, "opt"), { recursive: true });
    await expect(trial(async () => open.passed)).rejects.toThrow("the trial failed: start");
    expect(await readNotes(paths)).toMatchObject({ usual: "a", mark: "b" });
  });

  it("a trial with a failing mount returns: the service still starts, and restarts the box", () => {
    const unit = readFileSync(resolve("deploy/box/waitron-system-trial.service"), "utf8");
    for (const line of [
      "DefaultDependencies=no",
      "IgnoreOnIsolate=yes",
      "ConditionPathExists=/run/waitron-trial",
      "FailureAction=reboot-force",
      "TimeoutStartSec=600",
      "RemainAfterExit=yes",
      "WantedBy=sysinit.target",
    ])
      expect(unit.split("\n")).toContain(line);
    expect(unit).not.toMatch(/^(After|Requires|RequiresMountsFor)=/m);
  });
});

describe("the start after a trial", () => {
  const settle = () => settleTrial({ paths });
  const settled = async (state) => {
    expect(await readNotes(paths)).toMatchObject({ mark: null });
    expect(readFileSync(join(paths.boot, "once.env"), "utf8")).toBe(grubNote());
    expect(existsSync(join(paths.boot, "trial"))).toBe(false);
    expect(await readState(paths)).toEqual(recorded(state));
  };
  const failed = { state: "failed", reason: "network" };

  it.each([
    [
      "the usual system blanks a once.env that the menu could not, and reports the trial's reason",
      ["a", "a", { reason: "network" }],
      failed,
    ],
    [
      "finishes an update that a power cut stopped after usual.env named the new system",
      ["b", "b", {}],
      { state: "updated" },
    ],
    [
      "runs again after a power cut before it removed the mark, and keeps the first result",
      ["a", "a", failed],
      failed,
    ],
    [
      "the new system started by a damaged usual.env is not an accepted update",
      ["b", "", {}],
      { state: "failed" },
    ],
    [
      "keeps a copy ready when a power cut came before the trial was recorded",
      ["a", "a", { state: "ready", passed: null }],
      { state: "ready", passed: null },
    ],
  ])("%s", async (_, [running, usual, record], result) => {
    runs(running);
    put("usual.env", `usual=${usual}\n`);
    put("once.env", "once=b\n");
    await writeState(paths, { ...open, ...record });
    await settle();
    await settled({ ...open, ...result });
  });

  it("runs again after a power cut before it closed the record", async () => {
    runs("a");
    mkdirSync(`${paths.state}.tmp`);
    await expect(settle()).rejects.toMatchObject({ code: "EISDIR" });
    expect(await readNotes(paths)).toMatchObject({ mark: "b" });
    rmSync(`${paths.state}.tmp`, { recursive: true });
    await settle();
    await settled({ ...open, state: "failed" });
  });

  it("ends a trial whose mark is gone, on every start but a trial's", async () => {
    runs("a");
    rmSync(join(paths.boot, "trial"));
    await settle();
    await settled({ ...open, state: "failed" });
    const unit = readFileSync(resolve("deploy/box/waitron-system-settle.service"), "utf8");
    expect(unit.match(/^Condition.*$/gm)).toEqual(["ConditionPathExists=!/run/waitron-trial"]);
  });

  it("ends a trial although somebody left folders where its notes were", async () => {
    runs("a");
    for (const note of ["usual.env", "once.env", "trial"].map((name) => join(paths.boot, name))) {
      rmSync(note);
      mkdirSync(note);
    }
    await settle();
    await settled({ ...open, state: "failed" });
  });

  it("changes nothing when there is no trial to end", async () => {
    rmSync(join(paths.boot, "trial"));
    put("once.env", "once=b\n");
    await writeState(paths, { ...open, state: "ready" });
    const before = readFileSync(paths.state, "utf8");
    await settle();
    expect(readFileSync(paths.state, "utf8")).toBe(before);
    expect(readFileSync(join(paths.boot, "once.env"), "utf8")).toBe(grubNote("once=b\n"));
  });

  it("ends a trial whose record is gone", async () => {
    rmSync(paths.state);
    await settle();
    await settled(null);
  });
});

describe("the checks", () => {
  const device = (name, type, state, ip4) =>
    [type, state, name, ip4, "/", "/"].map((data) => JSON.stringify({ data })).join("\n");
  let box;
  beforeEach(() => {
    box = { opening: "chip", state: 100, address: "192.0.2.7", wifi: "192.0.2.8", synced: "yes" };
    box.containers = "app:healthy\nprint-agent:healthy\nmailpit:\n";
  });
  const run = async (name, args) => {
    const line = [name, ...args].join(" ");
    if (box.fails && line.startsWith(box.fails) && line.includes(box.unread ?? ""))
      throw new Error("failed");
    if (name === "timedatectl") return `${box.synced}\n`;
    if (name === "busctl" && args.includes("GetDevices"))
      return '{"data":[["/docker0","/net","/net2","/wifi"]]}';
    if (name === "busctl" && args.includes("DeviceType")) {
      if (args.includes("/docker0")) return device("docker0", 13, 100, "/bridge");
      if (args.includes("/wifi")) return device("wlp2s0", 2, 100, "/wifi4");
      return device("enp1s0", 1, box.state, "/ip4");
    }
    const data = args.includes("/wifi4") ? box.wifi : box.address;
    if (args.includes("AddressData")) return JSON.stringify({ data: [{ address: { data } }] });
    return line.includes(" ps ") ? box.containers : "";
  };
  const passing = () => passingChecks({ run, openedBy: async () => box.opening });
  const all = [
    "disk:chip",
    "network:cable",
    "network:wifi",
    "clock",
    "docker",
    "container:app",
    "container:print-agent",
    "container:mailpit",
    "waitron",
  ];

  it("names every check that passes", async () => {
    expect(await passing()).toEqual(all);
    box.opening = "bootstrap"; // A disk that is not locked.
    expect(await passing()).toEqual(["disk:bootstrap", ...all.slice(1)]);
  });

  it.each([
    ["the disk after the master key", { opening: "master" }, ["disk:chip"]],
    ["a cable that is out", { state: 20 }, ["network:cable"]],
    ["an address the box gave itself", { wifi: "169.254.1.2" }, ["network:wifi"]],
    ["a Wi-Fi that cannot be read", { fails: "busctl", unread: "/wifi4" }, ["network:wifi"]],
    ["no network service", { fails: "busctl" }, ["network:cable", "network:wifi"]],
    ["the clock", { synced: "no" }, ["clock"]],
    ["Waitron", { fails: "curl" }, ["waitron"]],
    ["Docker", { fails: "docker" }, all.filter((name) => /^(docker|container)/.test(name))],
    [
      "a container that is not healthy",
      { containers: "app:healthy\nprint-agent:starting\nmailpit:\n" },
      ["container:print-agent"],
    ],
  ])("leaves out %s", async (_, change, missing) => {
    Object.assign(box, change);
    expect(await passing()).toEqual(all.filter((name) => !missing.includes(name)));
  });
});
