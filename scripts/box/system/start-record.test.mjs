import { Buffer } from "node:buffer";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashFile, otherSystemRegisters } from "./start-record.mjs";

// Real starts of one emulated PC; the registers were read from its chip after each start.
const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));
const recordedHashes = JSON.parse(readFileSync(join(fixtures, "file-hashes.json"), "utf8"));

const installer = readFileSync(
  new URL("../../../deploy/box/install-dev.sh", import.meta.url),
  "utf8",
);
it.each(["efi/EFI/BOOT/grub.cfg", "a/start.cfg"])(
  "the installer still writes the recorded %s",
  (path) => {
    const written = installer
      .split(`cat > "$root/boot/${path}" <<CONFIG\n`)[1]
      .split("CONFIG\n")[0];
    const recorded = readFileSync(join(fixtures, "boot", path), "utf8");
    expect(written.replace(/(?<!\\)\$\w*uuid\b/g, "ID").replaceAll("\\$", "$")).toBe(
      recorded.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "ID"),
    );
  },
);

describe("the start record", () => {
  let folder, bootRoot, hashes;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "waitron-start-record-"));
    cpSync(fixtures, folder, { recursive: true });
    bootRoot = join(folder, "boot");
    hashes = { ...recordedHashes };
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const start = (system) => ({
    recordPath: join(folder, `record-${system}.bin`),
    registersPath: join(folder, `registers-${system}`),
    bootRoot,
    hashFile: async (path) => hashes[relative(bootRoot, path)] ?? hashFile(path),
  });
  const chip = (system) =>
    Object.fromEntries(
      [8, 9].map((register) => [
        register,
        readFileSync(join(fixtures, `registers-${system}`, String(register)), "utf8")
          .trim()
          .toLowerCase(),
      ]),
    );
  const edit = (path, change) => {
    const file = join(folder, path);
    const before = readFileSync(file, "latin1");
    const after = change(before);
    expect(after).not.toBe(before);
    writeFileSync(file, after, "latin1");
  };
  const refusal = (reason) => ({ code: "start_record.refused", reason });

  it.each([
    ["a", "b"],
    ["b", "a"],
  ])("works out the other system's registers: from %s, those of %s", async (running, other) => {
    await expect(otherSystemRegisters(start(running))).resolves.toEqual({
      system: other,
      registers: chip(other),
    });
  });

  it("the sum covers /boot/b/start.cfg", async () => {
    edit("boot/b/start.cfg", (text) => text.replace(" nowatchdog ", " "));
    const { registers } = await otherSystemRegisters(start("a"));
    for (const register of [8, 9]) {
      expect(registers[register]).toMatch(/^[0-9a-f]{64}$/);
      expect(registers[register]).not.toBe(chip("b")[register]);
    }
  });

  it("gives other registers to a start of a disk that is not locked", async () => {
    edit("boot/b/start.cfg", (text) => text.replace("\n", " rd.waitron.not-locked\n"));
    const { registers } = await otherSystemRegisters(start("a"));
    expect(registers[8]).toMatch(/^[0-9a-f]{64}$/);
    expect(registers[8]).not.toBe(chip("b")[8]);
  });

  it.each(["b/vmlinuz", "b/initrd.img"])("the sum covers /boot/%s", async (file) => {
    hashes[file] = "0".repeat(64);
    const { registers } = await otherSystemRegisters(start("a"));
    expect(registers[8]).toBe(chip("b")[8]);
    expect(registers[9]).not.toBe(chip("b")[9]);
  });

  it.each([
    ["a menu command", "grub_cmd: unset once", "grub_cmd: unset oops"],
    ["a file", "/EFI/BOOT/grub.cfg", "/EFI/BOOT/grub.pf2"],
    ["a command of the started system", "grub_cmd: boot", "grub_cmd: halt"],
    ["one of Linux's own", "LOADED_IMAGE::LoadOptions", "LOADED_IMAGE::OtherThings"],
  ])("refuses a record with an entry it does not know: %s", async (_, known, unknown) => {
    edit("record-a.bin", (record) => record.replace(known, unknown));
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("unknown-entry"));
  });

  it("refuses a record with an entry after the start's last one", async () => {
    const record = readFileSync(join(folder, "record-a.bin"));
    const label = record.lastIndexOf("Linux initrd\0");
    const entry = record.subarray(
      record.lastIndexOf(Buffer.from([9, 0, 0, 0, 6, 0, 0, 0]), label),
      label + 13,
    );
    writeFileSync(join(folder, "record-a.bin"), Buffer.concat([record, entry]));
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("unknown-entry"));
  });

  it("refuses a record in which neither system was started", async () => {
    const record = readFileSync(join(folder, "record-a.bin"));
    writeFileSync(join(folder, "record-a.bin"), record.subarray(0, 32 + record.readUInt32LE(28)));
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("unknown-entry"));
  });

  it.each(["a/vmlinuz", "a/initrd.img"])(
    "refuses when a file changed since the start: %s",
    async (file) => {
      hashes[file] = "0".repeat(64);
      await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("changed"));
    },
  );

  it.each([
    ["efi/EFI/BOOT/grub.cfg", "reboot", "halt"],
    ["a/start.cfg", " quiet ", " "],
  ])("refuses when a file changed since the start: %s", async (file, was, is) => {
    edit(join("boot", file), (text) => text.replace(was, is));
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("changed"));
  });

  it("refuses a command whose hash is not that of its text", async () => {
    edit("record-a.bin", (record) => record.replace("--set=root 6fd9", "--set=root 6fd8"));
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("changed"));
  });

  it.each([8, 9])("refuses when the chip's register %s is not the record's", async (register) => {
    writeFileSync(join(folder, "registers-a", String(register)), `${"0".repeat(64)}\n`);
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("registers"));
  });

  it.each([
    ["another variable", "panic=30", "panic=$once"],
    ["a longer variable name", "system=$start", "system=$start_x"],
    ["a quoted option", " quiet ", ' "quiet" '],
    ["a further command", "linux ", "set x=1\nlinux "],
  ])("refuses the other system's start.cfg when it holds %s", async (_, was, is) => {
    edit("boot/b/start.cfg", (text) => text.replace(was, () => is));
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("start-cfg"));
  });

  it.each([
    ["is cut short", (record) => record.slice(0, -5)],
    ["has another layout", (record) => record.replace("Spec ID Event03", "Spec ID Event02")],
    ["starts in another register", (record) => `\x01${record.slice(1)}`],
    ["starts with another type of entry", (record) => record.replace("\x03", "\x04")],
    [
      "states a longer Linux text",
      (record) => record.replace("\x0d\0\0\0Linux", "\x0e\0\0\0Linux"),
    ],
    [
      "states a shorter Linux text",
      (record) => record.replace("\x0d\0\0\0Linux", "\x0c\0\0\0Linux"),
    ],
    [
      "holds a Linux entry too short to state a length",
      (record) =>
        record.replace(
          "\x15\0\0\0\xec\x22\x3b\x8f\x0d\0\0\0Linux initrd\0",
          "\x04\0\0\0\xec\x22\x3b\x8f",
        ),
    ],
    ["holds no SHA-256", (record) => record.replace("\x0b\0\x20\0", "\x12\0\x20\0")],
  ])("refuses a record that %s", async (_, change) => {
    edit("record-a.bin", change);
    await expect(otherSystemRegisters(start("a"))).rejects.toMatchObject(refusal("unreadable"));
  });
});
