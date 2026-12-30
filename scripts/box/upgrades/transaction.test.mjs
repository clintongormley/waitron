import * as fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { delimiter, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { applyUpgrade, recoverUpgrade, upgradeStatus, writeFileDurable } from "./transaction.mjs";
import { VENUE_LOCK_FILE } from "../../../packages/store/src/venue-lock.js";
import {
  IDENTITY_CHANGE_FILE,
  PAIR_STORE_DIR,
  RECOVERY_LOCK_FILE,
  START_REPORTS_FILE,
  VENUE_DIR_NAME,
} from "../../../packages/store/src/state-layout.js";

const gnuCopy =
  process.platform === "darwin"
    ? execFileSync("which", ["gcp"], { encoding: "utf8" }).trim()
    : null;

async function fixture() {
  const root = await fs.mkdtemp(join(tmpdir(), "waitron-upgrade-transaction-"));
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
  if (gnuCopy !== null) {
    const bin = join(root, "bin");
    await fs.mkdir(bin);
    await fs.symlink(gnuCopy, join(bin, "cp"));
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    onTestFinished(() => vi.unstubAllEnvs());
  }
  const state = join(root, "state");
  const config = join(root, ".env");
  await fs.mkdir(state);
  await fs.writeFile(join(state, "venue.db"), "old venue");
  await fs.writeFile(config, "old config", { mode: 0o600 });
  const directory = join(root, "attempt");
  const events = [];
  const host = {
    abortPreparation: async () => undefined,
    async prepareImages() {
      // No `unhealthyBefore`: automatic attempts here behave like those an older script began.
      events.push("pin images");
      return { old: { app: "sha256:old" }, candidate: { app: "sha256:new" } };
    },
    async stop() {
      events.push("stop");
    },
    async installCandidate(images) {
      events.push(["install", images]);
      await fs.writeFile(join(state, "venue.db"), "candidate venue");
      await fs.writeFile(config, "candidate config");
    },
    async checkCandidate() {
      return [{ name: "sale", ok: true }];
    },
    async resume(images) {
      events.push({
        resume: images,
        marker: await upgradeStatus(directory),
        venue: await fs.readFile(join(state, "venue.db"), "utf8"),
        config: await fs.readFile(config, "utf8"),
      });
    },
    async cleanup(images) {
      events.push(["cleanup", images]);
    },
  };
  const input = { directory, paths: [state, config], host };
  return { ...input, input, root, state, config, events };
}

function offered(f) {
  return {
    ...f.input,
    mode: "automatic",
    resultPath: join(f.root, "box.upgrade-result.json"),
    versions: { fromVersion: "1.2.2", toVersion: "1.2.3" },
  };
}

it("checks permission after marking installation busy and before stopping", async () => {
  const f = await fixture();
  f.host.checkBackupPermission = async () => {
    expect(await upgradeStatus(f.directory)).toMatchObject({ phase: "copying" });
    throw new Error("withdrawn");
  };
  await expect(applyUpgrade(offered(f))).rejects.toThrow("withdrawn");
  expect(f.events).toEqual(["pin images"]);
  expect(await upgradeStatus(f.directory)).toBeNull();
});

it.each([
  ["successful candidate", "upgraded", "candidate", true],
  ["failed checks", "rolled-back", "old", true],
  ["partial stopped copy", "rolled-back", "old", false],
])("retains the offered upgrade result after a %s", async (scenario, status, target, copied) => {
  const f = await fixture();
  const input = offered(f);
  const at = "2026-11-21T03:42:00.000Z";
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => vi.useRealTimers());
  vi.setSystemTime(new Date(at));
  if (scenario === "failed checks")
    f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  if (scenario === "partial stopped copy") input.paths.push(join(f.root, "missing"));

  const result = await applyUpgrade(input);

  expect(result).toMatchObject({ target, copied });
  expect(JSON.parse(await fs.readFile(input.resultPath, "utf8"))).toEqual({
    attemptId: "attempt",
    finishedAt: at,
    fromVersion: "1.2.2",
    toVersion: "1.2.3",
    status,
  });
  expect(await fs.readdir(f.directory)).toEqual(["attempt.json"]);
});

it("records a healthy recovery once even when cleanup is retried", async () => {
  const f = await fixture();
  const input = offered(f);
  const resume = f.host.resume;
  const cleanup = f.host.cleanup;
  f.host.resume = async () => false;
  await applyUpgrade(input);
  await expect(fs.access(input.resultPath)).rejects.toMatchObject({ code: "ENOENT" });

  f.host.resume = resume;
  f.host.cleanup = async () => {
    throw new Error("cleanup interrupted");
  };
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => vi.useRealTimers());
  vi.setSystemTime(new Date("2026-11-21T03:50:00.000Z"));
  await expect(recoverUpgrade(input)).rejects.toThrow("cleanup interrupted");

  f.host.cleanup = cleanup;
  vi.setSystemTime(new Date("2026-11-21T03:55:00.000Z"));
  await recoverUpgrade(input);
  expect(JSON.parse(await fs.readFile(input.resultPath, "utf8"))).toEqual({
    attemptId: "attempt",
    finishedAt: "2026-11-21T03:50:00.000Z",
    fromVersion: "1.2.2",
    toVersion: "1.2.3",
    status: "upgraded",
  });
});

it.each(["late busy stop", "marker without versions"])(
  "keeps the previous result on a %s",
  async (scenario) => {
    const f = await fixture();
    const input = offered(f);
    const previous = '{"attemptId":"previous"}\n';
    await fs.writeFile(input.resultPath, previous);
    if (scenario === "late busy stop") {
      f.host.stop = async () => {
        throw new Error("venue has recent trading activity");
      };
      expect(await applyUpgrade(input)).toMatchObject({ target: "old", copied: false });
    } else {
      f.host.resume = async () => false;
      await applyUpgrade({ ...input, versions: undefined });
      f.host.resume = async () => undefined;
      expect(await recoverUpgrade(input)).not.toHaveProperty("finishedAt");
    }
    expect(await fs.readFile(input.resultPath, "utf8")).toBe(previous);
  },
);

it("cleans up after a healthy reopen even when the result cannot be saved", async () => {
  const f = await fixture();
  const input = offered(f);
  await fs.mkdir(input.resultPath);
  const log = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  onTestFinished(() => log.mockRestore());

  expect(await applyUpgrade(input)).toMatchObject({ target: "candidate" });

  expect(log).toHaveBeenCalledWith(
    expect.stringContaining("could not save offered upgrade result"),
  );
  expect(f.events.at(-1)).toEqual([
    "cleanup",
    { old: { app: "sha256:old" }, candidate: { app: "sha256:new" } },
  ]);
});

it("records completion before reopening the candidate and removes its recovery copies", async () => {
  const f = await fixture();
  const result = await applyUpgrade({ ...f.input, mode: "manual" });

  expect(result).toMatchObject({ phase: "committed", target: "candidate" });
  expect(f.events[0]).toBe("pin images");
  expect(f.events[1]).toBe("stop");
  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:new" },
    venue: "candidate venue",
    config: "candidate config",
    marker: { phase: "committed", target: "candidate" },
  });
  expect(await fs.readdir(f.directory)).toEqual(["attempt.json"]);
});

it.each(["test release", "copy failed"])(
  "preserves the overnight result after a manual %s",
  async (why) => {
    const f = await fixture();
    const input = { ...offered(f), mode: "manual" };
    const images = await f.host.prepareImages();
    f.host.prepareImages = async () => ({ ...images, hasVenue: true });
    if (why === "test release") input.versions.toVersion = "1.2.4-rc.1";
    else input.paths.push(join(f.root, "missing"));
    f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
    await fs.writeFile(input.resultPath, "previous");
    expect(await applyUpgrade(input)).toMatchObject({ target: "old", restored: true });
    expect(await fs.readFile(input.resultPath, "utf8")).toBe("previous");
  },
);

it("automatically restores a configured box after a failed manual check", async () => {
  const f = await fixture();
  const images = await f.host.prepareImages();
  f.host.prepareImages = async () => ({ ...images, hasVenue: true });
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  expect(await applyUpgrade({ ...f.input, mode: "manual" })).toMatchObject({
    target: "old",
    restored: true,
    checks: [{ name: "sale", ok: false }],
  });
  expect(await fs.readFile(f.config, "utf8")).toBe("old config");
});

it.each(["recover", "keep", "lost copy"])("interrupted configured upgrade: %s", async (action) => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  const held = await applyUpgrade({ ...f.input, mode: "manual" });
  await writeFileDurable(join(f.directory, "attempt.json"), {
    ...held,
    phase: "candidate",
    hasVenue: true,
    unhealthyBefore: [],
  });
  f.host.start = () => f.events.push("started");
  if (action === "lost copy") {
    await fs.rm(join(f.directory, "copies/1"));
    await expect(recoverUpgrade(f.input)).rejects.toThrow("copies/1");
    const input = { ...f.input, choice: "keep" };
    await expect(recoverUpgrade({ ...input, confirmKeep: () => false })).rejects.toThrow(
      "not confirmed",
    );
    f.host.resume = () => {
      throw new Error("kept version is unhealthy");
    };
    expect(await recoverUpgrade({ ...input, confirmKeep: () => true })).toMatchObject({
      target: "candidate",
    });
    expect(f.events.slice(-2)).toEqual(["started", ["cleanup", held.images]]);
  } else {
    if (action === "keep")
      await expect(recoverUpgrade({ ...f.input, choice: "keep" })).rejects.toThrow(
        "can be restored",
      );
    expect(await recoverUpgrade(f.input)).toMatchObject({
      target: "old",
      failure: "checks interrupted",
    });
  }
});

it("keeps a failed manual candidate held across a new invocation until restore is chosen", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];

  const result = await applyUpgrade({ ...f.input, mode: "manual" });
  expect(result).toMatchObject({ phase: "awaiting-choice", checks: [{ name: "sale", ok: false }] });
  expect(f.events.filter((event) => event.resume)).toEqual([]);
  expect(await recoverUpgrade(f.input)).toEqual(result);
  expect(f.events.filter((event) => event.resume)).toEqual([]);
  await recoverUpgrade({ ...f.input, choice: "restore" });

  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:old" },
    venue: "old venue",
    config: "old config",
    marker: { phase: "committed", target: "old" },
  });
  expect(await fs.readdir(f.directory)).toEqual(["attempt.json"]);
});

it("restores automatically when candidate checks fail", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => {
    throw new Error("listener refused");
  };

  const result = await applyUpgrade({ ...f.input, mode: "automatic" });

  expect(result).toMatchObject({ phase: "committed", target: "old", failure: "listener refused" });
  // deploy/box/upgrade-restart.sh searches for this exact text.
  const saved = await fs.readFile(join(f.directory, "attempt.json"), "utf8");
  expect(saved).toContain('"mode":"automatic"');
  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:old" },
    venue: "old venue",
    config: "old config",
  });
});

it("returns to the old service without copying or installing after an unconfirmed drain", async () => {
  const f = await fixture();
  f.host.stop = async () => {
    throw new Error("shutdown deadline without completion");
  };

  const result = await applyUpgrade({ ...f.input, mode: "manual" });

  expect(result).toMatchObject({ phase: "committed", target: "old", copied: false });
  expect(f.events.filter((event) => Array.isArray(event) && event[0] === "install")).toEqual([]);
  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:old" },
    venue: "old venue",
    config: "old config",
  });
});

it("never restores after completion even if reopening the candidate failed", async () => {
  const f = await fixture();
  const resume = f.host.resume;
  f.host.resume = async () => {
    throw new Error("service start failed");
  };
  await expect(applyUpgrade({ ...f.input, mode: "manual" })).rejects.toThrow(
    "service start failed",
  );
  // deploy/waitron.sh searches for these three pieces, written without spaces.
  const text = await fs.readFile(join(f.directory, "attempt.json"), "utf8");
  expect(text).toMatch(/"mode":"manual","phase":"committed".*"target":"candidate"/);
  await fs.writeFile(join(f.state, "venue.db"), "later business data");
  f.host.resume = resume;

  await recoverUpgrade({ ...f.input, choice: "restore" });

  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:new" },
    venue: "later business data",
    marker: { phase: "committed", target: "candidate" },
  });
});

it("records a manual keep before reopening without replacing failed checks with a pass", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });

  await recoverUpgrade({ ...f.input, choice: "keep" });

  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:new" },
    venue: "candidate venue",
    marker: { phase: "committed", target: "candidate", checks: [{ name: "sale", ok: false }] },
  });
});

it("an interrupted restore starts again from the intact saved copy before Keep", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });
  await fs.rm(f.config);
  await fs.mkdir(f.config);
  await fs.writeFile(join(f.config, "blocker"), "interrupted config replacement");

  await expect(recoverUpgrade({ ...f.input, choice: "restore" })).rejects.toThrow();
  expect(await upgradeStatus(f.directory)).toMatchObject({ phase: "restoring" });
  expect(f.events.filter((event) => event.resume)).toEqual([]);
  expect(await fs.readFile(join(f.directory, "copies", "0", "venue.db"), "utf8")).toBe("old venue");
  await fs.rm(f.config, { recursive: true });
  await fs.writeFile(join(f.state, "venue.db"), "half restored");
  await fs.writeFile(join(f.state, "partial-restored-entry"), "discard on restart");

  await recoverUpgrade({ ...f.input, choice: "keep" });

  await expect(fs.stat(join(f.state, "partial-restored-entry"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:old" },
    venue: "old venue",
    config: "old config",
  });
});

it.each(["manual", "automatic"])(
  "recovers %s interruption before checks completed",
  async (mode) => {
    const f = await fixture();
    f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
    await applyUpgrade({ ...f.input, mode: "manual" });
    const marker = await upgradeStatus(f.directory);
    await fs.writeFile(
      join(f.directory, "attempt.json"),
      JSON.stringify({
        ...marker,
        mode,
        phase: "candidate",
        checks: null,
        failure: null,
      }),
    );

    const result = await recoverUpgrade(
      mode === "automatic" ? { ...f.input, choice: "keep" } : f.input,
    );

    if (mode === "manual") {
      expect(result).toMatchObject({ phase: "awaiting-choice", failure: "checks interrupted" });
      expect(f.events.filter((event) => event.resume)).toEqual([]);
      await recoverUpgrade({ ...f.input, choice: "restore" });
    }
    expect(f.events.find((event) => event.resume)).toMatchObject({
      resume: { app: "sha256:old" },
      venue: "old venue",
    });
  },
);

it("uses the untouched old data after an incomplete copy, and refuses keep", async () => {
  const f = await fixture();
  f.input.paths.push(join(f.root, "missing-volume"));
  const result = await applyUpgrade({ ...f.input, mode: "manual" });
  expect(result).toMatchObject({ phase: "awaiting-choice", copied: false });
  await expect(recoverUpgrade({ ...f.input, choice: "keep" })).rejects.toThrow(
    "candidate was not installed",
  );

  await recoverUpgrade({ ...f.input, choice: "restore" });

  expect(f.events.find((event) => event.resume)).toMatchObject({
    resume: { app: "sha256:old" },
    venue: "old venue",
    config: "old config",
  });
});

it("refuses a malformed marker without reopening, restoring or deleting its copies", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });
  const marker = await upgradeStatus(f.directory);
  await fs.writeFile(
    join(f.directory, "attempt.json"),
    JSON.stringify({ ...marker, phase: "unknown" }),
  );

  await expect(recoverUpgrade({ ...f.input, choice: "restore" })).rejects.toThrow(
    "invalid upgrade marker",
  );
  expect(f.events.filter((event) => event.resume)).toEqual([]);
  expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("candidate venue");
  expect(await fs.readFile(join(f.directory, "copies", "0", "venue.db"), "utf8")).toBe("old venue");
});

it.each([[], [{ name: "sale" }]])("does not reopen on incomplete checks %j", async (checks) => {
  const f = await fixture();
  f.host.checkCandidate = async () => checks;

  expect(await applyUpgrade({ ...f.input, mode: "manual" })).toMatchObject({
    phase: "awaiting-choice",
  });
  expect(f.events.filter((event) => event.resume)).toEqual([]);
});

it("flushes the completion file and its parent before cleanup or business service", async () => {
  const f = await fixture();
  const handle = await fs.open(f.config, "r");
  const prototype = Object.getPrototypeOf(handle);
  const sync = prototype.sync;
  await handle.close();
  const observations = [];
  const spy = vi.spyOn(prototype, "sync").mockImplementation(async function () {
    const stat = await this.stat();
    let stagedPhase = null;
    try {
      stagedPhase = JSON.parse(
        await fs.readFile(join(f.directory, "attempt.json.tmp"), "utf8"),
      ).phase;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    observations.push({ inode: stat.ino, stagedPhase, marker: await upgradeStatus(f.directory) });
    return sync.call(this);
  });
  onTestFinished(() => spy.mockRestore());
  f.host.cleanup = async () => observations.push({ cleanup: true });

  await applyUpgrade({ ...f.input, mode: "manual" });

  const inode = (await fs.stat(join(f.directory, "attempt.json"))).ino;
  const fileFlush = observations.findIndex(
    (o) => o.inode === inode && o.stagedPhase === "committed",
  );
  const parentFlush = observations.findIndex((o) => o.marker?.phase === "committed");
  expect(fileFlush).toBeGreaterThanOrEqual(0);
  expect(parentFlush).toBeGreaterThan(fileFlush);
  expect(observations.findIndex((o) => o.cleanup)).toBeGreaterThan(parentFlush);
});

it.each(["file", "folder"])(
  "holds on a refused completion %s flush and never restores a recorded commit",
  async (where) => {
    const f = await fixture();
    const handle = await fs.open(f.config, "r");
    const prototype = Object.getPrototypeOf(handle);
    const sync = prototype.sync;
    await handle.close();
    const spy = vi.spyOn(prototype, "sync").mockImplementation(async function () {
      let temporary;
      try {
        temporary = JSON.parse(await fs.readFile(join(f.directory, "attempt.json.tmp"), "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      const marker = await upgradeStatus(f.directory);
      if (
        (where === "file" && (await this.stat()).isFile() && temporary?.phase === "committed") ||
        (where === "folder" && marker?.phase === "committed")
      )
        throw new Error("completion flush refused");
      return sync.call(this);
    });
    onTestFinished(() => spy.mockRestore());

    await expect(applyUpgrade({ ...f.input, mode: "automatic" })).rejects.toThrow(
      "completion flush refused",
    );
    expect(f.events.filter((event) => event.resume)).toEqual([]);
    expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("candidate venue");
    expect(await fs.readFile(join(f.directory, "copies", "0", "venue.db"), "utf8")).toBe(
      "old venue",
    );
    spy.mockRestore();
    await recoverUpgrade(f.input);
    expect(f.events.find((event) => event.resume)).toMatchObject({
      resume: { app: where === "file" ? "sha256:old" : "sha256:new" },
      venue: where === "file" ? "old venue" : "candidate venue",
    });
  },
);

it("leaves no attempt behind when image preparation fails before writers stop", async () => {
  const f = await fixture();
  const prepare = f.host.prepareImages;
  f.host.prepareImages = async () => {
    throw new Error("pull failed");
  };

  await expect(applyUpgrade({ ...f.input, mode: "manual" })).rejects.toThrow("pull failed");
  expect(await upgradeStatus(f.directory)).toBeNull();
  expect(f.events).toEqual([]);
  f.host.prepareImages = prepare;
  expect(await applyUpgrade({ ...f.input, mode: "manual" })).toMatchObject({ phase: "committed" });
});

it("refuses another attempt and invalid choices without losing the held copy", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });

  await expect(applyUpgrade({ ...f.input, mode: "manual" })).rejects.toMatchObject({
    code: "EEXIST",
  });
  await expect(recoverUpgrade({ ...f.input, choice: "anything" })).rejects.toThrow(
    "invalid upgrade choice",
  );
  expect(f.events.filter((event) => event.resume)).toEqual([]);
  expect(await fs.readFile(join(f.directory, "copies", "0", "venue.db"), "utf8")).toBe("old venue");
});

it("rejects an invalid mode before allocating an attempt", async () => {
  const f = await fixture();
  await expect(applyUpgrade({ ...f.input, mode: "unknown" })).rejects.toThrow(
    "invalid upgrade mode",
  );
  expect(await recoverUpgrade(f.input)).toBeNull();
  expect(f.events).toEqual([]);
});

it.each([[], ["relative-state"]])(
  "refuses invalid paths %j before stopping or installing",
  async (paths) => {
    const f = await fixture();
    await expect(applyUpgrade({ ...f.input, paths, mode: "manual" })).rejects.toThrow(
      "invalid upgrade marker",
    );
    expect(f.events).toEqual([]);
    expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("old venue");
    expect(await upgradeStatus(f.directory)).toBeNull();
    await expect(fs.stat(f.directory)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it.each([{}, "sha256:old", ["sha256:old"]])(
  "refuses malformed image maps %j before stopping",
  async (old) => {
    const f = await fixture();
    f.host.prepareImages = async () => ({ old, candidate: { app: "sha256:new" } });
    await expect(applyUpgrade({ ...f.input, mode: "manual" })).rejects.toThrow(
      "invalid upgrade marker",
    );
    expect(f.events).toEqual([]);
    expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("old venue");
    expect(await upgradeStatus(f.directory)).toBeNull();
    await expect(fs.stat(f.directory)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it("retains image pins through a failed reopen and cleans them only after a successful one", async () => {
  const f = await fixture();
  const resume = f.host.resume;
  f.host.resume = async () => {
    throw new Error("start failed");
  };
  await expect(applyUpgrade({ ...f.input, mode: "manual" })).rejects.toThrow("start failed");
  expect(f.events.filter((e) => Array.isArray(e) && e[0] === "cleanup")).toEqual([]);
  f.host.resume = resume;
  await recoverUpgrade(f.input);
  expect(f.events.findIndex((e) => e.resume)).toBeLessThan(
    f.events.findIndex((e) => Array.isArray(e) && e[0] === "cleanup"),
  );
});

it.each([null, "listener refused"])(
  "restores automatically and retains a non-Error failure %j",
  async (failure) => {
    const f = await fixture();
    f.host.checkCandidate = async () => {
      throw failure;
    };
    expect(await applyUpgrade({ ...f.input, mode: "automatic" })).toMatchObject({
      phase: "committed",
      target: "old",
      failure: String(failure),
    });
    expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("old venue");
  },
);

it("keeps incomplete-check evidence when Keep follows an interrupted candidate", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });
  const marker = await upgradeStatus(f.directory);
  await fs.writeFile(
    join(f.directory, "attempt.json"),
    JSON.stringify({
      ...marker,
      phase: "candidate",
      checks: null,
      failure: null,
    }),
  );
  expect(await recoverUpgrade({ ...f.input, choice: "keep" })).toMatchObject({
    phase: "committed",
    target: "candidate",
    checks: null,
    failure: "checks interrupted",
  });
});

it("removes only an empty unpublished attempt directory during recovery", async () => {
  const f = await fixture();
  await fs.mkdir(f.directory);
  expect(await recoverUpgrade(f.input)).toBeNull();
  await expect(fs.stat(f.directory)).rejects.toMatchObject({ code: "ENOENT" });
  await fs.mkdir(f.directory);
  await fs.writeFile(join(f.directory, "unknown"), "do not discard");
  await expect(recoverUpgrade(f.input)).rejects.toMatchObject({ code: "ENOTEMPTY" });
  expect(await fs.readFile(join(f.directory, "unknown"), "utf8")).toBe("do not discard");
});

it("restores data without unlinking or replacing the host's retained lock files", async () => {
  const f = await fixture();
  const venue = join(f.state, VENUE_DIR_NAME);
  await fs.mkdir(venue, { mode: 0o750 });
  await fs.chmod(f.state, 0o700);
  await fs.writeFile(join(venue, "venue.db"), "old nested venue");
  const paths = [join(venue, VENUE_LOCK_FILE), join(f.state, RECOVERY_LOCK_FILE)];
  for (const path of paths) await fs.writeFile(path, "original lock bytes");
  const inodes = await Promise.all(paths.map(async (path) => (await fs.stat(path)).ino));
  f.host.installCandidate = async () =>
    fs.writeFile(join(venue, "venue.db"), "candidate nested venue");
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });
  for (const path of paths) await fs.writeFile(path, "retained lock bytes");
  await fs.chmod(f.state, 0o755);
  await fs.chmod(venue, 0o777);
  await recoverUpgrade({ ...f.input, choice: "restore" });
  for (const [index, path] of paths.entries()) {
    expect((await fs.stat(path)).ino).toBe(inodes[index]);
    expect(await fs.readFile(path, "utf8")).toBe("retained lock bytes");
  }
  expect(await fs.readFile(join(venue, "venue.db"), "utf8")).toBe("old nested venue");
  expect((await fs.stat(f.state)).mode & 0o777).toBe(0o700);
  expect((await fs.stat(venue)).mode & 0o777).toBe(0o750);
});

it("keeps the report of the new version's failed start", async () => {
  const f = await fixture();
  const reports = join(f.state, START_REPORTS_FILE);
  await fs.writeFile(reports, "old report");
  f.host.checkCandidate = async () => {
    await fs.writeFile(reports, "new report");
    return [{ name: "sale", ok: false }];
  };
  await applyUpgrade({ ...f.input, mode: "automatic" });
  expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("old venue");
  expect(await fs.readFile(reports, "utf8")).toBe("new report");
});

it("keeps the sales a spare received while the new version was tried", async () => {
  const f = await fixture();
  const received = join(f.state, PAIR_STORE_DIR, "data", "sales.ltx");
  await fs.mkdir(dirname(received), { recursive: true });
  await fs.writeFile(received, "received before");
  const later = join(dirname(received), "later.ltx");
  f.host.checkCandidate = async () => {
    await fs.writeFile(later, "received during the trial");
    return [{ name: "sale", ok: false }];
  };
  await applyUpgrade({ ...f.input, mode: "automatic" });
  expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("old venue");
  expect(await fs.readFile(received, "utf8")).toBe("received before");
  expect(await fs.readFile(later, "utf8")).toBe("received during the trial");
});

it("going back on a box that is not a spare makes no folder for received sales", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "automatic" });
  expect(await fs.readdir(f.state)).toEqual(["venue.db"]);
});

it("keeps a new venue lock but removes candidate data when the old copy had no venue folder", async () => {
  const f = await fixture();
  const venue = join(f.state, VENUE_DIR_NAME);
  f.host.installCandidate = async () => {
    await fs.mkdir(venue);
    await fs.writeFile(join(venue, VENUE_LOCK_FILE), "new lock bytes");
    await fs.writeFile(join(venue, "venue.db"), "candidate only");
  };
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });
  const inode = (await fs.stat(join(venue, VENUE_LOCK_FILE))).ino;
  await recoverUpgrade({ ...f.input, choice: "restore" });
  expect((await fs.stat(join(venue, VENUE_LOCK_FILE))).ino).toBe(inode);
  expect(await fs.readFile(join(venue, VENUE_LOCK_FILE), "utf8")).toBe("new lock bytes");
  await expect(fs.stat(join(venue, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("leaves a truncated attempt and candidate bytes held for inspection", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });
  await fs.writeFile(join(f.directory, "attempt.json"), "{");
  await expect(recoverUpgrade({ ...f.input, choice: "restore" })).rejects.toBeInstanceOf(
    SyntaxError,
  );
  expect(f.events.filter((event) => event.resume)).toEqual([]);
  expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("candidate venue");
});

it("retains copies and image pins when boot recovery defers reopening until Docker starts", async () => {
  const f = await fixture();
  f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
  await applyUpgrade({ ...f.input, mode: "manual" });
  f.host.resume = async () => false;
  await recoverUpgrade({ ...f.input, choice: "restore" });
  expect(await fs.readFile(join(f.directory, "copies", "0", "venue.db"), "utf8")).toBe("old venue");
  expect(f.events.some((event) => Array.isArray(event) && event[0] === "cleanup")).toBe(false);
  expect(await upgradeStatus(f.directory)).toMatchObject({ phase: "committed", target: "old" });
  f.host.resume = async () => true;
  await recoverUpgrade(f.input);
  expect(await fs.readdir(f.directory)).toEqual(["attempt.json"]);
  expect(f.events.at(-1)[0]).toBe("cleanup");
});

it.each(["prepare", "marker"])(
  "repairs policies without stopping writers after a pre-marker %s failure",
  async (where) => {
    const f = await fixture();
    const prepare = f.host.prepareImages;
    f.host.prepareImages = async () => {
      const images = await prepare();
      if (where === "prepare") throw new Error("partial policy update");
      await fs.symlink(join(f.root, "missing", "marker"), join(f.directory, "attempt.json.tmp"));
      return images;
    };
    f.host.abortPreparation = async () => {
      f.events.push("restore policies");
    };
    await expect(applyUpgrade({ ...f.input, mode: "manual" })).rejects.toMatchObject(
      where === "prepare" ? { message: "partial policy update" } : { code: "ENOENT" },
    );
    expect(f.events).toEqual(["pin images", "restore policies"]);
    expect(await fs.readFile(join(f.state, "venue.db"), "utf8")).toBe("old venue");
    await expect(fs.stat(f.directory)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

describe("an attempt that changes the producer", () => {
  const REFUSAL =
    "This upgrade changes the software producer, so it cannot be kept. " +
    "Run `waitron.sh restore` to put the previous version back, then try the upgrade again.";
  const tree = async (folder) =>
    Object.fromEntries(
      await Promise.all(
        (await fs.readdir(folder)).map(async (name) => [
          name,
          await fs.readFile(join(folder, name), "utf8"),
        ]),
      ),
    );

  async function noted(checkCandidate) {
    const f = await fixture();
    const stop = f.host.stop;
    f.host.stop = async () => {
      await stop();
      await fs.writeFile(join(f.directory, IDENTITY_CHANGE_FILE), "{}\n");
    };
    f.host.checkCandidate = checkCandidate ?? (async () => [{ name: "sale", ok: false }]);
    return { ...f, live: join(f.state, IDENTITY_CHANGE_FILE) };
  }

  it("cannot be kept after a failed check, and is left held for Restore", async () => {
    const f = await noted();
    const before = await tree(f.state);
    const held = await applyUpgrade({ ...f.input, mode: "manual" });
    const events = f.events.length;
    const failed = await tree(f.state);

    await expect(recoverUpgrade({ ...f.input, choice: "keep" })).rejects.toThrow(
      expect.objectContaining({ message: REFUSAL }),
    );

    expect(f.events).toHaveLength(events);
    expect(await upgradeStatus(f.directory)).toEqual(held);
    expect(await tree(f.state)).toEqual(failed);
    await recoverUpgrade({ ...f.input, choice: "restore" });
    expect(await tree(f.state)).toEqual(before);
    expect(f.events.find((event) => event.resume)).toMatchObject({ resume: { app: "sha256:old" } });
  });

  it("cannot be kept when its note cannot be read", async () => {
    const f = await noted();
    await applyUpgrade({ ...f.input, mode: "manual" });
    await fs.rm(join(f.directory, IDENTITY_CHANGE_FILE));
    await fs.mkdir(join(f.directory, IDENTITY_CHANGE_FILE));
    await expect(recoverUpgrade({ ...f.input, choice: "keep" })).rejects.toMatchObject({
      code: "EISDIR",
    });
    expect(f.events.filter((event) => event.resume)).toEqual([]);
  });

  it("can be kept as before when only the live state holds an earlier upgrade's note", async () => {
    const f = await fixture();
    f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
    await fs.writeFile(join(f.state, IDENTITY_CHANGE_FILE), "earlier");
    await applyUpgrade({ ...f.input, mode: "manual" });
    expect(await recoverUpgrade({ ...f.input, choice: "keep" })).toMatchObject({
      phase: "committed",
      target: "candidate",
    });
    expect(await fs.readFile(join(f.state, IDENTITY_CHANGE_FILE), "utf8")).toBe("earlier");
  });

  it.each(["manual", "automatic"])(
    "stopped after its live note and before it was recorded complete, is put back without the note (%s)",
    async (mode) => {
      const f = await noted(async () => {
        await fs.writeFile(f.live, "{}\n");
        await fs.mkdir(join(f.directory, "attempt.json.tmp"));
        return [{ name: "sale", ok: true }];
      });
      const before = await tree(f.state);
      await expect(applyUpgrade({ ...f.input, mode })).rejects.toMatchObject({ code: "EISDIR" });
      await fs.rmdir(join(f.directory, "attempt.json.tmp"));
      expect(await upgradeStatus(f.directory)).toMatchObject({ phase: "candidate", copied: true });
      expect(await fs.readdir(f.state)).toContain(IDENTITY_CHANGE_FILE);

      let result = await recoverUpgrade(f.input);
      if (mode === "manual") {
        expect(result).toMatchObject({ phase: "awaiting-choice", failure: "checks interrupted" });
        await expect(recoverUpgrade({ ...f.input, choice: "keep" })).rejects.toThrow(REFUSAL);
        expect(f.events.filter((event) => event.resume)).toEqual([]);
        result = await recoverUpgrade({ ...f.input, choice: "restore" });
      }

      expect(result).toMatchObject({ phase: "committed", target: "old" });
      expect(await tree(f.state)).toEqual(before);
    },
  );
});

it.each([
  ["link", (outside, temporary) => fs.symlink(outside, temporary)],
  ["file", (outside, temporary) => fs.link(outside, temporary)],
])(
  "refuses a %s left under an owned folder's temporary name after clearing it",
  async (_, plant) => {
    const f = await fixture();
    const outside = join(f.root, "outside");
    const path = join(f.state, IDENTITY_CHANGE_FILE);
    await fs.writeFile(outside, "outside");
    const { rm } = fs.default;
    const spy = vi.spyOn(fs.default, "rm").mockImplementation(async (...args) => {
      await rm(...args);
      if (args[0] === `${path}.tmp`) await plant(outside, args[0]);
    });
    onTestFinished(() => {
      spy.mockRestore();
      syncBuiltinESMExports();
    });
    syncBuiltinESMExports();

    await expect(writeFileDurable(path, "note", await fs.stat(f.state))).rejects.toMatchObject({
      code: "EEXIST",
    });

    expect(await fs.readFile(outside, "utf8")).toBe("outside");
    await expect(fs.lstat(path)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

describe("before the copy goes back", () => {
  const row = (path) => {
    const db = new DatabaseSync(path, { readOnly: true });
    const { name } = db.prepare("select name from kept").get();
    db.close();
    return name;
  };

  /** A set-up box whose upgrade waits for a choice; its rows are only in the write-ahead files. */
  async function waiting() {
    const f = await fixture();
    const live = (name) => join(f.state, name);
    await fs.mkdir(live("venue"));
    await fs.writeFile(live("trading.env"), "WAITRON_NODE_ID=one\n");
    const files = [live("venue/venue.db"), live("venue/node.db")];
    const open = files.map((path) => new DatabaseSync(path));
    onTestFinished(() => open.forEach((db) => db.close()));
    for (const db of open) {
      db.exec("pragma journal_mode = wal; pragma wal_autocheckpoint = 0");
      db.exec("create table kept (name text); insert into kept values ('old')");
    }
    f.host.checkCandidate = async () => [{ name: "sale", ok: false }];
    await applyUpgrade({ ...f.input, mode: "manual" });
    for (const db of open) db.exec("update kept set name = 'candidate'");
    const restore = () => recoverUpgrade({ ...f.input, choice: "restore" });
    const rows = () => files.map(row);
    return { ...f, live, copies: join(f.directory, "copies"), restore, rows };
  }

  // With its write-ahead file, a zeroed database can still be whole.
  const zeroed = async (path) => {
    await fs.writeFile(path, "\0".repeat(4096));
    await fs.rm(`${path}-wal`);
  };

  it.each([
    ["0/trading.env", "is missing", fs.rm],
    ["0/venue/venue.db", "is missing", fs.rm],
    ["0/venue/node.db", "is missing", fs.rm],
    ["0/venue/venue.db", "is empty", (path) => fs.writeFile(path, "")],
    ["0/venue/venue.db", "is all zeros with no write-ahead file", zeroed],
    ["1", "is missing", fs.rm],
  ])("copies/%s %s: nothing live changes until the copy is whole", async (name, _what, harm) => {
    const f = await waiting();
    const marker = await fs.readFile(join(f.directory, "attempt.json"), "utf8");
    const aside = join(f.root, "aside");
    await fs.cp(f.copies, aside, { recursive: true });
    await harm(join(f.copies, name));

    await expect(f.restore()).rejects.toThrow(name === "1" ? "copies/1" : name.slice(2));
    expect(f.rows()).toEqual(["candidate", "candidate"]);
    expect(await fs.readFile(f.live("venue.db"), "utf8")).toBe("candidate venue");
    expect(await fs.readFile(join(f.directory, "attempt.json"), "utf8")).toBe(marker);

    await fs.rm(f.copies, { recursive: true });
    await fs.cp(aside, f.copies, { recursive: true });
    expect(await f.restore()).toMatchObject({ phase: "committed", target: "old" });
    expect(f.rows()).toEqual(["old", "old"]);
  });

  it("names the lost database when a restarted restore cannot stop the box either", async () => {
    const f = await waiting();
    const marker = { ...(await upgradeStatus(f.directory)), phase: "restoring" };
    await fs.writeFile(join(f.directory, "attempt.json"), JSON.stringify(marker));
    for (const lost of [f.live("trading.env"), f.live("venue/venue.db")]) await fs.rm(lost);
    await fs.rm(join(f.copies, "0/venue/venue.db"));
    f.host.stop = async () => Promise.reject(new Error("unable to open database file"));

    await expect(recoverUpgrade(f.input)).rejects.toThrow("venue/venue.db");
    expect(row(f.live("venue/node.db"))).toBe("candidate");
  });
});
