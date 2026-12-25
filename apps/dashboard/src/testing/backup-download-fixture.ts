import { vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import type { BackupDownloadDto, BackupDownloadRefusal } from "../api/backup-api.js";

export const idle: BackupDownloadDto = { status: "idle" };
export const making = (askedByYou = true, id = "f1"): BackupDownloadDto => ({
  status: "making",
  id,
  askedByYou,
});
export const ready = (
  askedByYou = true,
  more: { id?: string; fileRequestedByYou?: boolean } = {},
): BackupDownloadDto => ({
  status: "ready",
  id: "f1",
  name: "waitron.wtbackup",
  bytes: 1_200_000_000,
  // Built from local clock parts: the screens show the browser's local time.
  until: new Date(2026, 11, 24, 14, 26).toISOString(),
  askedByYou,
  fileRequestedByYou: false,
  ...more,
});
export const refused = (
  cause: BackupDownloadRefusal,
  askedByYou = true,
  figures: { neededBytes?: number; availableBytes?: number } = {},
): BackupDownloadDto => ({
  status: "refused",
  id: "f1",
  cause,
  askedByYou,
  ...figures,
});

/** A box whose answer `holds` changes, and `shows` changes and announces, as the live topic does. */
export function backupBox(first: BackupDownloadDto) {
  let view = first;
  const liveData = new LiveData();
  const holds = (next: BackupDownloadDto) => (view = next);
  const shows = (next: BackupDownloadDto) => {
    holds(next);
    liveData.invalidate([{ type: "backup_download" }]);
  };
  const answers = {
    liveData,
    getBackupDownload: vi.fn(async () => view),
    backupDownloadFileUrl: (id: string) => `/api/backup/download/${id}/file`,
  };
  return { answers, holds, shows };
}
