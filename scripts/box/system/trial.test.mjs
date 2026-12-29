import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearOnce, readNotes, removeMark, writeMark, writeOnce, writeUsual } from "./notes.mjs";
import { readState, writeState } from "./state.mjs";
import { restartIntoCopy } from "./trial.mjs";

let folder, paths;
const note = (line) => `# GRUB Environment Block\n${line}`.padEnd(1024, "#");
const boot = (name) => join(folder, "boot", name);
const put = (path, text) => {
  mkdirSync(join(folder, path, ".."), { recursive: true });
  writeFileSync(join(folder, path), text);
};
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "waitron-trial-"));
  paths = {
    boot: join(folder, "boot"),
    cmdline: join(folder, "cmdline"),
    root: join(folder, "root"),
    run: join(folder, "run"),
    state: join(folder, "state.json"),
  };
  mkdirSync(paths.run);
  put("cmdline", "BOOT_IMAGE=/a/vmlinuz quiet rd.waitron.system=a\n");
  put("boot/usual.env", note("usual=a\n"));
  put("boot/once.env", note(""));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("the start notes", () => {
  it("changes the start notes in place", async () => {
    const files = ["usual.env", "once.env"].map(boot);
    const before = files.map((file) => statSync(file).ino);
    await writeUsual(paths, "b");
    await writeOnce(paths, "a");
    expect(files.map((file) => statSync(file).ino)).toEqual(before);
    expect(files.map((file) => readFileSync(file, "utf8"))).toEqual([
      note("usual=b\n"),
      note("once=a\n"),
    ]);
    await clearOnce(paths);
    expect(statSync(files[1]).ino).toBe(before[1]);
    expect(readFileSync(files[1], "utf8")).toBe(note(""));
  });

  it.each([
    ["missing", undefined],
    ["short", "damaged"],
    ["long", "x".repeat(5000)],
  ])("writes a whole note over one that is %s", async (_, text) => {
    rmSync(boot("usual.env"));
    if (text) put("boot/usual.env", text);
    await writeUsual(paths, "b");
    expect(readFileSync(boot("usual.env"), "utf8")).toBe(note("usual=b\n"));
  });

  it("never writes through a link on the boot part, which anybody can change", async () => {
    put("private", "private");
    rmSync(boot("usual.env"));
    symlinkSync(join(folder, "private"), boot("usual.env"));
    await expect(writeUsual(paths, "a")).rejects.toMatchObject({ code: "ELOOP" });
    expect(readFileSync(join(folder, "private"), "utf8")).toBe("private");
  });

  it.each([
    ["a trial", "b", note("usual=a\n"), "b\n", { usual: "a", mark: "b", trial: true }],
    ["the usual system", "a", note("usual=a\n"), "b\n", { usual: "a", mark: "b", trial: false }],
    ["an accepted trial", "b", note("usual=b\n"), "b\n", { usual: "b", mark: "b", trial: false }],
    ["no mark", "b", note("usual=a\n"), null, { usual: "a", mark: null, trial: false }],
    ["a damaged mark", "b", note("usual=a\n"), "b", { usual: "a", mark: null, trial: false }],
    ["no usual note", "b", null, "b\n", { usual: null, mark: "b", trial: false }],
    ["no header", "b", "usual=a\n", "b\n", { usual: null, mark: "b", trial: false }],
    ["an unknown name", "b", note("usual=c\n"), "b\n", { usual: null, mark: "b", trial: false }],
    ["two names", "b", note("usual=a\nusual=b\n"), "b\n", { usual: null, mark: "b", trial: false }],
  ])("reads the notes with %s", async (_, running, usual, mark, expected) => {
    put("cmdline", `quiet rd.waitron.system=${running}\n`);
    rmSync(boot("usual.env"));
    if (usual) put("boot/usual.env", usual);
    if (mark) put("boot/trial", mark);
    put("boot/once.env", note("once=b\n"));
    expect(await readNotes(paths)).toEqual({ running, once: "b", ...expected });
  });

  it("writes and removes the trial's mark", async () => {
    await writeMark(paths, "b");
    expect(readFileSync(boot("trial"), "utf8")).toBe("b\n");
    await removeMark(paths);
    await removeMark(paths);
    expect(existsSync(boot("trial"))).toBe(false);
  });
});

describe("the restart step", () => {
  const date = "2026-12-25";
  const ready = {
    schema: 1,
    state: "ready",
    step: null,
    date,
    system: "b",
    reason: null,
    passed: null,
    at: "2026-12-26T02:00:00.000Z",
  };
  const at = "2026-12-29T09:00:00.000Z";
  const wifi = "etc/NetworkManager/system-connections";
  let calls;
  beforeEach(async () => {
    calls = [];
    put(`root/${wifi}/new.nmconnection`, "new");
    put("root/var/lib/bluetooth/adapter", "paired");
    put(`copy/${wifi}/forgotten.nmconnection`, "old");
    put("copy/var/lib/bluetooth/forgotten", "old");
    await writeState(paths, ready);
  });
  /** Stands in for the box's commands; `fails` names the one that does not work. */
  const restart = (options = {}, fails) =>
    restartIntoCopy(
      { date },
      {
        paths,
        now: () => new Date(at),
        locked: (work) => work(),
        upgradeWaiting: async () => false,
        checks: async () => ["disk", "docker"],
        command: async (name, args) => {
          calls.push([name, ...args].join(" "));
          if (name === fails) return { status: 1, stdout: "" };
          if (name === "findmnt") return { status: 0, stdout: "/dev/mapper/data[/@rootfs-a]\n" };
          if (name === "mount") {
            rmSync(args[3], { recursive: true });
            symlinkSync(join(folder, "copy"), args[3]);
          }
          if (name === "umount") {
            rmSync(args[0]);
            mkdirSync(args[0]);
          }
          if (name === "cp") {
            mkdirSync(args[2]);
            writeFileSync(join(args[2], "copied"), args[1]);
          }
          if (name === "systemctl")
            calls.push(JSON.stringify([await readNotes(paths), await readState(paths)]));
          return { status: 0, stdout: "" };
        },
        ...options,
      },
    );
  const noTrial = async (state) => {
    expect(await readNotes(paths)).toMatchObject({ running: "a", once: null, mark: null });
    expect(await readState(paths)).toEqual(state);
  };

  it("opens the trial and restarts, with today's Wi-Fi and Bluetooth settings in the copy", async () => {
    await restart();
    expect(calls.slice(-2)).toEqual([
      "systemctl reboot",
      JSON.stringify([
        { running: "a", usual: "a", once: "b", mark: "b", trial: false },
        { ...ready, state: "trial", passed: ["disk", "docker"], at },
      ]),
    ]);
    for (const path of [wifi, "var/lib/bluetooth"])
      expect(readFileSync(join(folder, "copy", path, "copied"), "utf8")).toBe(
        join(paths.root, path),
      );
    expect(existsSync(join(folder, "copy", wifi, "forgotten.nmconnection"))).toBe(false);
  });

  it("restarts on a box that never used Bluetooth", async () => {
    rmSync(join(paths.root, "var/lib/bluetooth"), { recursive: true });
    await restart();
    expect(existsSync(join(folder, "copy/var/lib/bluetooth"))).toBe(false);
  });

  it("a disk that is not locked gets no chip key in the restart step", async () => {
    await restart();
    const names = calls.slice(0, -1).map((call) => call.split(" ")[0]);
    expect(names).toEqual(["findmnt", "mount", "cp", "cp", "umount", "sync", "systemctl"]);
  });

  it("the restart step repairs a damaged usual.env first", async () => {
    put("boot/usual.env", "damaged");
    let repaired;
    await restart({
      checks: async () => {
        repaired = readFileSync(boot("usual.env"), "utf8");
        return [];
      },
    });
    expect(repaired).toBe(note("usual=a\n"));
  });

  it.each(["findmnt", "mount", "cp", "umount", "sync", "systemctl"])(
    "a restart step that fails leaves no trial open: %s",
    async (name) => {
      await expect(restart({}, name)).rejects.toMatchObject({ reason: "restart" });
      await noTrial({ ...ready, state: "failed", reason: "restart", at });
    },
  );

  it("a restart step that fails leaves no trial open: the checks", async () => {
    const checks = () => Promise.reject(new Error("no answer"));
    await expect(restart({ checks })).rejects.toMatchObject({ reason: "restart" });
    await noTrial({ ...ready, state: "failed", reason: "restart", at });
  });

  it("keeps the trial's mark while the start-once note cannot be blanked", async () => {
    const command = async (name) => {
      if (name === "findmnt") return { status: 0, stdout: "/dev/mapper/data[/@rootfs-a]\n" };
      if (name !== "sync") return { status: 0, stdout: "" };
      rmSync(boot("once.env"));
      mkdirSync(boot("once.env"));
      return { status: 1, stdout: "" };
    };
    await expect(restart({ command })).rejects.toThrow();
    expect(lstatSync(boot("trial")).isFile()).toBe(true);
    expect(await readState(paths)).toMatchObject({ state: "trial" });
  });

  it("refuses to restart into a copy of another date", async () => {
    await writeState(paths, { ...ready, date: "2026-11-25" });
    await expect(restart()).rejects.toMatchObject({ reason: "not-ready" });
    expect(calls).toEqual([]);
    await noTrial({ ...ready, date: "2026-11-25" });
  });

  it.each([
    ["nothing is prepared", () => rmSync(paths.state), {}, "not-ready"],
    ["a trial is open", () => writeState(paths, { ...ready, state: "trial" }), {}, "not-ready"],
    [
      "the copy is the running system",
      () => writeState(paths, { ...ready, system: "a" }),
      {},
      "not-ready",
    ],
    ["a Waitron upgrade waits", () => {}, { upgradeWaiting: async () => true }, "upgrade-waiting"],
  ])("refuses to restart while %s, and changes nothing", async (_, prepare, options, reason) => {
    await prepare();
    const before = await readState(paths);
    await expect(restart(options)).rejects.toMatchObject({ reason });
    expect(calls).toEqual([]);
    await noTrial(before);
  });

  it("does everything under the lock", async () => {
    const locked = () => Promise.reject(new Error("busy"));
    await expect(restart({ locked })).rejects.toThrow("busy");
    expect(calls).toEqual([]);
    await noTrial(ready);
  });
});
