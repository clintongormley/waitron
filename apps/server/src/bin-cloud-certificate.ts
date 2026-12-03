import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createStaffCsr, installStaffCertificate } from "./cloud-remote.js";

export async function runCloudCertificate(
  args: readonly string[],
  error: (message: string) => void,
): Promise<number> {
  const [command, stateDir, hostname, file, ...extra] = args;
  if (
    !stateDir ||
    !hostname ||
    !file ||
    extra.length ||
    (command !== "csr" && command !== "install")
  ) {
    error("Usage: bin-cloud-certificate csr|install STATE_DIR HOSTNAME FILE");
    return 1;
  }
  try {
    if (command === "csr") {
      const csr = await createStaffCsr(resolve(stateDir), hostname);
      await writeFile(file, csr, { mode: 0o600 });
    } else {
      await installStaffCertificate(resolve(stateDir), hostname, await readFile(file, "utf8"));
    }
    return 0;
  } catch {
    error(
      command === "csr"
        ? "Could not create the signing request. Check the assigned lowercase hostname and private key file permissions."
        : "Could not install the staff certificate. Check the PEM chain, assigned lowercase hostname and private key file permissions.",
    );
    return 1;
  }
}

if (import.meta.main)
  process.exitCode = await runCloudCertificate(process.argv.slice(2), console.error);
