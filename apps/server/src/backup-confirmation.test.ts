import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKUP_CONFIRMATION_FILE } from "@waitron/store";
import { expect, it, vi } from "vitest";
import { saveBackupConfirmation } from "./backup-confirmation.js";

it("keeps a later capture across restart and overlapping confirmations", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmation-"));
  try {
    const file = join(dir, BACKUP_CONFIRMATION_FILE);
    const latest = "2026-12-28T23:58:00.000Z";
    await writeFile(file, JSON.stringify(latest));
    await Promise.all(
      ["2026-12-28T23:57:00.000Z", "2026-12-28T23:56:00.000Z"].map((at) =>
        saveBackupConfirmation(dir, at, vi.fn()),
      ),
    );
    expect(JSON.parse(await readFile(file, "utf8"))).toBe(latest);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
