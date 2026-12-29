import {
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
import { clearOnce, readNotes, writeMark, writeOnce, writeUsual } from "./notes.mjs";
import { grubNote as note } from "./state.test-support.mjs";

let folder, paths;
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
  };
  put("cmdline", "BOOT_IMAGE=/a/vmlinuz quiet rd.waitron.system=a\n");
  put("boot/usual.env", note("usual=a\n"));
  put("boot/once.env", note());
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
    expect(readFileSync(files[1], "utf8")).toBe(note());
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

  it("replaces a link on the boot part, which anybody can change, and never writes through it", async () => {
    put("private", "private");
    rmSync(boot("usual.env"));
    symlinkSync(join(folder, "private"), boot("usual.env"));
    await writeUsual(paths, "a");
    expect(readFileSync(boot("usual.env"), "utf8")).toBe(note("usual=a\n"));
    symlinkSync(join(folder, "private"), boot("trial.tmp"));
    mkdirSync(boot("trial"));
    await writeMark(paths, "b");
    expect(readFileSync(boot("trial"), "utf8")).toBe("b\n");
    expect(readFileSync(join(folder, "private"), "utf8")).toBe("private");
  });

  it.each([
    ["a trial", note("usual=a\n"), "b\n", { usual: "a", mark: "b" }],
    ["no notes", null, null, { usual: null, mark: null }],
    ["a damaged mark", note("usual=a\n"), "x", { usual: "a", mark: "x" }],
    ["no header", "usual=a\n", null, { usual: null, mark: null }],
    ["an unknown name", note("usual=c\n"), null, { usual: null, mark: null }],
    ["two names", note("usual=a\nusual=b\n"), null, { usual: null, mark: null }],
  ])("reads the notes with %s", async (_, usual, mark, expected) => {
    rmSync(boot("usual.env"));
    if (usual) put("boot/usual.env", usual);
    if (mark) put("boot/trial", mark);
    expect(await readNotes(paths)).toEqual({ running: "a", ...expected });
  });
});
