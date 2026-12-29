import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { passingChecks } from "./checks.mjs";
import { readNotes } from "./notes.mjs";
import { runTrial, settleTrial } from "./services.mjs";
import { readState, writeState } from "./state.mjs";

let folder, paths;
const at = "2026-12-29T09:00:00.000Z";
const now = () => new Date(at);
const open = {
  schema: 1,
  state: "trial",
  step: null,
  date: "2026-12-25",
  system: "b",
  reason: null,
  passed: ["disk:chip", "network", "clock", "docker", "container:app", "waitron"],
  at: "2026-12-29T08:55:00.000Z",
};
const put = (name, line) =>
  writeFileSync(join(paths.boot, name), `# GRUB Environment Block\n${line}`.padEnd(1024, "#"));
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
      now,
      limitMs: 10_000,
      steady: () => seconds * 1000,
      sleep: async () => meanwhile(++seconds),
    });
  };
  const accepted = async () => {
    expect(await readNotes(paths)).toMatchObject({ usual: "b", mark: null });
    expect(await readState(paths)).toEqual({ ...open, state: "updated", at });
  };
  const returned = async (reason) => {
    expect(await readNotes(paths)).toMatchObject({ usual: "a", mark: "b" });
    expect(await readState(paths)).toEqual({ ...open, reason, at });
  };

  it("accepts only when every check that passed before passes again", async () => {
    let passing = open.passed.slice(0, 5);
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
    ["disk", "disk:chip"],
    ["network", "network"],
    ["container", "container:app"],
    ["waitron", "waitron"],
  ])("goes back and records the check that failed: %s", async (reason, name) => {
    const passing = open.passed.filter((check) => check !== name);
    await expect(trial(async () => passing)).rejects.toMatchObject({ reason });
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
    expect(await readState(paths)).toEqual(open);
    rmSync(temporary, { recursive: true });
    await settleTrial({ paths, now });
    await accepted();
  });

  it("a power cut before the mark is removed keeps the closed record", async () => {
    const mark = join(paths.boot, "trial");
    await expect(
      trial(async () => {
        rmSync(mark);
        mkdirSync(mark);
        return open.passed;
      }),
    ).rejects.toThrow();
    expect(await readState(paths)).toMatchObject({ state: "updated" });
    rmSync(mark, { recursive: true });
    writeFileSync(mark, "b\n");
    await settleTrial({ paths, now: () => new Date("2026-12-30T09:00:00.000Z") });
    await accepted();
  });

  it("waits for the boot part, and writes nothing under it before", async () => {
    rmSync(paths.boot, { recursive: true });
    mkdirSync(paths.boot);
    await expect(trial(async () => open.passed)).rejects.toMatchObject({ reason: "start" });
    expect(existsSync(join(paths.boot, "usual.env"))).toBe(false);
    expect(await readState(paths)).toEqual({ ...open, reason: "start", at });
  });

  it("a trial with a failing mount returns: /opt never comes", async () => {
    rmSync(join(folder, "opt"), { recursive: true });
    await expect(trial(async () => open.passed)).rejects.toMatchObject({ reason: "start" });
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
      // Without it, each later start of any service would start the ended trial again.
      "RemainAfterExit=yes",
      "WantedBy=sysinit.target",
    ])
      expect(unit.split("\n")).toContain(line);
    expect(unit).not.toMatch(/^(After|Requires|RequiresMountsFor)=/m);
  });
});

describe("the start after a trial", () => {
  const settle = () => settleTrial({ paths, now });
  const settled = async (state) => {
    expect(await readNotes(paths)).toMatchObject({ once: null, mark: null });
    expect(existsSync(join(paths.boot, "trial"))).toBe(false);
    expect(await readState(paths)).toEqual(state);
  };

  it("the usual system blanks a once.env that the menu could not", async () => {
    runs("a");
    put("once.env", "once=b\n");
    await settle();
    await settled({ ...open, state: "failed", at });
  });

  it("the old system reports the trial's reason", async () => {
    runs("a");
    await writeState(paths, { ...open, reason: "network" });
    await settle();
    await settled({ ...open, state: "failed", reason: "network", at });
  });

  it("finishes an update that a power cut stopped after usual.env named the new system", async () => {
    put("usual.env", "usual=b\n");
    await settle();
    await settled({ ...open, state: "updated", at });
  });

  it("runs again after a power cut before it closed the record", async () => {
    runs("a");
    await writeState(paths, { ...open, reason: "network" });
    mkdirSync(`${paths.state}.tmp`);
    await expect(settle()).rejects.toMatchObject({ code: "EISDIR" });
    expect(await readNotes(paths)).toMatchObject({ mark: "b" });
    rmSync(`${paths.state}.tmp`, { recursive: true });
    await settle();
    await settled({ ...open, state: "failed", reason: "network", at });
  });

  it("runs again after a power cut before it removed the mark, and keeps the first result", async () => {
    runs("a");
    const closed = { ...open, state: "failed", reason: "network" };
    await writeState(paths, closed);
    put("once.env", "once=b\n");
    await settle();
    await settled(closed);
  });

  it("the new system started by a damaged usual.env is not an accepted update", async () => {
    put("usual.env", "usual=\n");
    await settle();
    await settled({ ...open, state: "failed", at });
  });

  it("keeps a copy ready when a power cut came before the trial was recorded", async () => {
    runs("a");
    await writeState(paths, { ...open, state: "ready", passed: null });
    await settle();
    await settled({ ...open, state: "ready", passed: null });
  });

  it("ends a trial whose record is gone", async () => {
    runs("a");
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
    box = { opening: "chip", type: 1, state: 100, address: "192.0.2.7", synced: "yes" };
    box.containers = "app:healthy\nprint-agent:healthy\nmailpit:\n";
  });
  const command = async (name, args) => {
    const answer = () => {
      const line = [name, ...args].join(" ");
      if (box.fails && line.startsWith(box.fails)) return null;
      if (name === "timedatectl") return `${box.synced}\n`;
      if (name === "busctl" && args.includes("GetDevices")) return '{"data":[["/docker0","/net"]]}';
      if (name === "busctl" && args.includes("DeviceType"))
        return args.includes("/docker0")
          ? device("docker0", 13, 100, "/bridge")
          : device("enp1s0", box.type, box.state, "/ip4");
      if (name === "busctl" && args.includes("AddressData"))
        return JSON.stringify({ data: [{ address: { data: box.address } }] });
      return line.includes(" ps ") ? box.containers : "";
    };
    const stdout = answer();
    return stdout === null ? { status: 1, stdout: "" } : { status: 0, stdout };
  };
  const passing = () => passingChecks({ command, openedBy: async () => box.opening });
  const all = [
    "disk:chip",
    "network",
    "clock",
    "docker",
    "container:app",
    "container:print-agent",
    "container:mailpit",
    "waitron",
  ];

  it("names every check that passes", async () => {
    expect(await passing()).toEqual(all);
    box.type = 2;
    expect(await passing()).toEqual(all);
  });

  it.each([
    ["the disk after the master key", { opening: "master" }, ["disk:chip"]],
    ["a cable that is out", { state: 20 }, ["network"]],
    ["an address the box gave itself", { address: "169.254.1.2" }, ["network"]],
    ["no network service", { fails: "busctl" }, ["network"]],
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

  it("a disk that is not locked passes as before, and a locked one never as not locked", async () => {
    box.opening = "bootstrap";
    expect((await passing())[0]).toBe("disk:bootstrap");
  });
});
