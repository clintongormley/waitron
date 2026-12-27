import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { classifyDisk } from "./disk-state.mjs";
import { runDiskCommand } from "./disk-start.mjs";

async function readChip(run) {
  try {
    const { status, stdout } = await run(
      "tpm2_pcrread",
      ["-T", "device:/dev/tpmrm0", "sha256:5,7,8,9,15"],
      undefined,
      { timeoutMs: 15000 },
    );
    const [bank, ...rows] = stdout.trim().split("\n");
    if (
      status === 0 &&
      bank === "sha256:" &&
      rows.length === 5 &&
      [5, 7, 8, 9, 15].every(
        (index, i) => rows[i].trim().match(/^(\d+)\s*:\s*0x[0-9a-f]{64}$/i)?.[1] === String(index),
      )
    )
      return "enabled";
  } catch {
    return "unknown";
  }
  return "unknown";
}

async function readFirmware(read) {
  async function flag(name) {
    const bytes = await read(
      `/sys/firmware/efi/efivars/${name}-8be4df61-93ca-11d2-aa0d-00e098032b8c`,
    );
    // efivarfs prefixes the one-byte value with four bytes of attributes.
    if (bytes.length !== 5 || bytes[4] > 1) throw Error("invalid firmware flag");
    return bytes[4];
  }
  try {
    const secure = await flag("SecureBoot");
    if (await flag("SetupMode")) return "setup-mode";
    return secure ? "user-mode" : "off";
  } catch {
    return "unknown";
  }
}

export async function readInstallerHardware({ run = runDiskCommand, read = readFile } = {}) {
  return { tpm: await readChip(run), secureBoot: await readFirmware(read) };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hardware = await readInstallerHardware();
  process.stdout.write((classifyDisk({ ...hardware, disks: [] }).hardware ?? "ready") + "\n");
}
