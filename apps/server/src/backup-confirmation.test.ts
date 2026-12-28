import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKUP_CONFIRMATION_FILE } from "@waitron/store";
import { expect, it, vi } from "vitest";
import { unreadDestination } from "./backup-status.js";
import { lastOutsideBackup, saveBackupConfirmation } from "./backup-confirmation.js";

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

it("uses the latest confirmed capture even when storage credentials expire", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmation-"));
  try {
    const saved = "2026-12-28T22:00:00.000Z";
    const cloud = "2026-12-28T23:00:00.000Z";
    const start = "2026-12-28T23:30:00.000Z";
    await saveBackupConfirmation(dir, saved, vi.fn());
    const remote = unreadDestination("remote", "access_denied");
    const local = { ...unreadDestination("local", null), lastBackupStartedAt: start };
    const read = (stored: number | null) =>
      lastOutsideBackup(dir, {
        outside: ["remote"],
        stream: { state: "off" },
        cloud: async () => stored,
        history: async () => ({ configured: true, destinations: [local, remote] }),
      });
    expect(await read(null)).toBe(saved);
    expect(await read(Date.parse(cloud))).toBe(cloud);
    remote.readErrorCode = null;
    remote.lastBackupStartedAt = start;
    remote.lastBackupAt = "2026-12-29T00:00:00.000Z";
    expect(await read(Date.parse(cloud))).toBe(start);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("reports none only with complete, empty outside history", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmation-"));
  try {
    const remote = unreadDestination("remote", null);
    const input = {
      outside: ["remote"],
      stream: { state: "off" } as const,
      cloud: async () => null,
      history: async () => ({ configured: true as const, destinations: [remote] }),
    };
    expect(await lastOutsideBackup(dir, input)).toBeNull();
    expect(await lastOutsideBackup(dir, { ...input, outside: [] })).toBeUndefined();
    expect(
      await lastOutsideBackup(dir, { ...input, outside: ["remote", "missing"] }),
    ).toBeUndefined();
    expect(
      await lastOutsideBackup(dir, {
        ...input,
        cloud: async () => {
          throw Error();
        },
      }),
    ).toBeUndefined();
    const stream = {
      state: "off",
      reason: "access_denied",
      stateSince: "2026-12-28T23:00:00Z",
    } as const;
    expect(await lastOutsideBackup(dir, { ...input, stream })).toBeUndefined();
    remote.readErrorCode = "access_denied";
    expect(await lastOutsideBackup(dir, input)).toBeUndefined();
    remote.readErrorCode = null;
    await writeFile(join(dir, BACKUP_CONFIRMATION_FILE), "broken");
    expect(await lastOutsideBackup(dir, input)).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
