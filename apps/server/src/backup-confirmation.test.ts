import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKUP_CONFIRMATION_FILE } from "@waitron/store";
import { expect, it, vi } from "vitest";

import {
  lastOutsideBackup,
  savedBackupConfirmation,
  saveBackupConfirmation,
} from "./backup-confirmation.js";

it("keeps a later capture across restart and overlapping confirmations", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmation-"));
  try {
    const file = join(dir, BACKUP_CONFIRMATION_FILE);
    const latest = "2026-10-28T23:58:00.000Z";

    await Promise.all(
      [latest, "2026-10-28T23:57:00.000Z", "2026-10-28T23:56:00.000Z"].map((at) =>
        saveBackupConfirmation(dir, at, vi.fn()),
      ),
    );
    expect(JSON.parse(await readFile(file, "utf8"))).toBe(latest);
    const cloud = Date.parse(latest) + 1000;
    expect(await lastOutsideBackup(dir, async () => cloud)).toBe(new Date(cloud).toISOString());
    expect(await lastOutsideBackup(dir, async () => cloud - 2000)).toBe(latest);
    expect(await lastOutsideBackup(dir, async () => Date.now() + 60000)).toBe(latest);
    expect(
      await lastOutsideBackup(dir, async () => {
        throw Error();
      }),
    ).toBe(latest);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("ignores a future stamp after clock correction and replaces it on success", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmation-"));
  try {
    const file = join(dir, BACKUP_CONFIRMATION_FILE);
    await writeFile(file, "broken");
    expect(await savedBackupConfirmation(dir)).toBeUndefined();
    await writeFile(file, JSON.stringify("2099-12-28T23:58:00.000Z"));
    expect(await savedBackupConfirmation(dir)).toBeUndefined();
    const at = new Date().toISOString();
    await saveBackupConfirmation(dir, at, vi.fn());
    await saveBackupConfirmation(dir, "2099-12-28T23:58:00.000Z", vi.fn());
    expect(await savedBackupConfirmation(dir)).toBe(at);
    const log = vi.fn();
    await saveBackupConfirmation(file, at, log);
    expect(log).toHaveBeenCalledWith("warn", "backup.confirmation_unsaved", {});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
