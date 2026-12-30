import { join } from "node:path";
import { START_AGAIN_SET_ASIDE_DIR } from "@waitron/provisioning";
import { formatBytes, readVariable, type SupportedLocale } from "@waitron/shared";
import { readBackupRoomNote } from "./backup-room-note.js";
import { loadBoxEnv } from "./box-env.js";
import { createTtlCache } from "./ttl-cache.js";
import { readDiskUsage, type DiskUsage } from "./disk-usage.js";
import { localBackupsDir } from "./config.js";
import { escapeHtml } from "./html-page.js";
import { START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import type { BoxFiles } from "./start-failure-box.js";

export const spaceCache = () => createTtlCache<DiskUsage>({ ttlMs: 60_000, now: () => new Date() });
export async function spaceUsed(
  { roots, baseEnv }: BoxFiles,
  logDir: string,
  locale: SupportedLocale,
  cache = spaceCache(),
) {
  const env = await loadBoxEnv(baseEnv, roots.stateDir);
  const read = await readBackupRoomNote({
    ...roots,
    nodeId: readVariable(env, "WAITRON_NODE_ID") ?? "",
  });
  const backupDirs = "note" in read ? read.note.folders.map((f) => f.dir) : [];
  const mounted = localBackupsDir(env);
  if (mounted) backupDirs.push(mounted);
  const folders = {
    venueDir: roots.venueDir,
    logDir,
    backupDirs,
    setAsideDir: join(roots.stateDir, START_AGAIN_SET_ASIDE_DIR),
  };
  const usage = await cache.get(JSON.stringify(backupDirs), () => readDiskUsage(folders));
  if (usage.otherBytes === null) return "";
  const words = START_FAILURE_FRAME_WORDS[locale];
  const sizes: [string, number | null | undefined][] = [
    [words.oldData, usage.setAsideBytes],
    [words.otherFiles, usage.otherBytes + (usage.logBytes ?? 0)],
    [words.restaurant, usage.databaseBytes],
    [words.backups, "note" in read || mounted ? usage.backupsBytes : null],
  ];
  const rows = sizes
    .filter((row): row is [string, number] => row[1] != null && row[1] > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([label, bytes]) => `<dt>${escapeHtml(label)}</dt><dd>${formatBytes(bytes, locale)}</dd>`)
    .join("");
  if (!rows) return "";
  return `<h2>${escapeHtml(words.uses)}</h2><dl class="sizes">${rows}</dl>`;
}
