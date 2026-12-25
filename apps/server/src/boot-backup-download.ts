import type { Database } from "@waitron/db";
import type { Hono } from "hono";
import { mountBackupDownloadApi } from "./backup-download-api.js";
import { createBackupDownload, type BackupDownload } from "./backup-download.js";
import type { BackupSupervisor } from "./backup-supervisor.js";
import { loadBoxEnv } from "./box-env.js";
import type { JobRunner } from "./job-runner.js";
import type { LiveEvents } from "./live-api.js";
import { publishState } from "./live-publish.js";
import type { Logger } from "./logger.js";

/** Creates the download and adds its job; `mount` adds its addresses. */
export async function addBackupDownload(
  box: {
    supervisor: BackupSupervisor;
    db: Database;
    nodeId: string;
    config: { stateDir: string };
    base: NodeJS.ProcessEnv;
    now: () => Date;
  },
  duties: {
    runner: JobRunner;
    liveEvents: LiveEvents;
    readSingletonRole: () => string;
    log: Logger;
  },
): Promise<BackupDownload & { mount(app: Hono): void }> {
  const { supervisor, db, nodeId, base, now } = box;
  const { stateDir } = box.config;
  const { runner, liveEvents, readSingletonRole, log } = duties;
  const changed = () => publishState(liveEvents, "backup_download", log);
  const download = await createBackupDownload({
    supervisor,
    db,
    nodeId,
    stateDir,
    now,
    readBoxEnv: () => loadBoxEnv(base, stateDir),
    changed,
    wake: () => runner.wake("backups.download"),
    log,
  });
  runner.add(download.job());
  const isPrimary = () => readSingletonRole() === "primary";
  return {
    ...download,
    mount: (app) =>
      mountBackupDownloadApi(app, { db, nodeId, download, isPrimary, now, changed }, log),
  };
}
