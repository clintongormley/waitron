import { Buffer } from "node:buffer";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { classifyDisk } from "./disk-state.mjs";
import { readInstallerHardware } from "./installer-hardware.mjs";

const registers = [5, 7, 8, 9, 15].map((i) => `    ${i} : 0x${"ab".repeat(32)}`).join("\n");
const good = { status: 0, stdout: `  sha256:\n${registers}\n` };
const flag = (value) => Buffer.from([6, 0, 0, 0, value]);
function observe(result = good, secure = flag(1), setup = flag(0)) {
  return readInstallerHardware({
    run: async (command, args, secret, options) => {
      if (
        command !== "tpm2_pcrread" ||
        args.join(" ") !== "-T device:/dev/tpmrm0 sha256:5,7,8,9,15" ||
        secret ||
        options.timeoutMs !== 15000
      )
        throw Error("wrong chip query");
      return result;
    },
    read: async (file) => {
      const prefix = "/sys/firmware/efi/efivars/";
      const suffix = "-8be4df61-93ca-11d2-aa0d-00e098032b8c";
      const bytes =
        file === prefix + "SecureBoot" + suffix
          ? secure
          : file === prefix + "SetupMode" + suffix
            ? setup
            : null;
      if (!bytes) throw Error("unavailable");
      return bytes;
    },
  });
}
it("accepts all five registers and Secure Boot in user mode", async () => {
  expect(await observe()).toEqual({ tpm: "enabled", secureBoot: "user-mode" });
});
it.each([
  { ...good, status: 1 },
  { ...good, stdout: good.stdout + "  16 : 0x" + "00".repeat(32) + "\n" },
  { ...good, status: null },
  { ...good, stdout: good.stdout.replace("15 :", "5 :") },
  { ...good, stdout: good.stdout.slice(0, -3) },
  { ...good, stdout: good.stdout.replace("sha256", "sha1") },
])("rejects unsuccessful or incomplete chip readings %#", async (result) => {
  expect((await observe(result)).tpm).toBe("unknown");
});
it.each([
  [flag(0), flag(0), "off"],
  [flag(1), flag(1), "setup-mode"],
  [null, flag(0), "unknown"],
  [flag(1), null, "unknown"],
  [flag(2), flag(0), "unknown"],
  [flag(1), flag(0).subarray(1), "unknown"],
  [Buffer.concat([flag(1), flag(1)]), flag(0), "unknown"],
])("requires both complete firmware flags %#", async (secure, setup, expected) => {
  expect((await observe(good, secure, setup)).secureBoot).toBe(expected);
});
it("reports the missing chip first when both checks fail", async () => {
  const hardware = await observe({ status: 1, stdout: "" }, null, null);
  expect(classifyDisk({ ...hardware, disks: [] }).hardware).toBe("no-tpm");
});

it.each([
  [good, 1, "ready"],
  [good, 0, "secure-boot-off"],
  [{ status: 1, stdout: "" }, 1, "no-tpm"],
])("prints only the installer decision for case %#", async (chip, secure, expected) => {
  const originalArgv = process.argv;
  const output = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  try {
    process.argv = [process.execPath, resolve("scripts/box/installer-hardware.mjs")];
    vi.resetModules();
    vi.doMock("./disk-start.mjs", () => ({ runDiskCommand: async () => chip }));
    vi.doMock("node:fs/promises", () => ({
      readFile: async (file) => flag(file.includes("/SecureBoot-") ? secure : 0),
    }));
    await import("./installer-hardware.mjs");
    expect(output.mock.calls).toEqual([[expected + "\n"]]);
  } finally {
    process.argv = originalArgv;
    output.mockRestore();
    vi.doUnmock("./disk-start.mjs");
    vi.doUnmock("node:fs/promises");
    vi.resetModules();
  }
});
