import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LOG_FILE_NAME } from "@waitron/db";
import { escapeHtml } from "../html-page.js";

/** One secret of each shape the box holds: two from the box files, two from the environment. */
export const PLANTED_SECRETS = {
  // A base64 key: `+`, `/` and `=` are what a regex built from the value would trip on.
  credentialsKey: "q+/9q+/9q+/9q+/9q+/9q+/9q+/9q+/9q+/9q+/9q+8=",
  backupRecoveryKey: "rk_live/backup+recovery=key",
  // A double quote and a backslash: in a JSON log line these are written `\"` and `\\`.
  adminPassword: 'pa"ss\\word-42',
  masterKey: "mk-token_9QzXyW",
} as const;

/** A value the inventory does not mark secret, which the report must still show. */
export const VISIBLE_NODE_ID = "node-visible-5a7c";

/**
 * Writes the box files' secrets into `stateDir` and returns the environment holding the others.
 * `trading.env` holds only the visible value.
 */
export async function plantSecrets(stateDir: string): Promise<NodeJS.ProcessEnv> {
  await mkdir(stateDir, { recursive: true });
  await writeFile(
    join(stateDir, "secrets.env"),
    `WAITRON_CREDENTIALS_KEY=${PLANTED_SECRETS.credentialsKey}\n`,
  );
  await writeFile(
    join(stateDir, "backup.env"),
    `WAITRON_BACKUP_RECOVERY_KEY=${PLANTED_SECRETS.backupRecoveryKey}\n`,
  );
  await writeFile(join(stateDir, "trading.env"), `WAITRON_NODE_ID=${VISIBLE_NODE_ID}\n`);
  return {
    WAITRON_ADMIN_PASSWORD: PLANTED_SECRETS.adminPassword,
    WAITRON_MASTER_KEY: PLANTED_SECRETS.masterKey,
  };
}

/** Log lines as the logger writes them, one per planted secret, then one carrying the visible value. */
export async function writeSecretLog(logDir: string): Promise<void> {
  await mkdir(logDir, { recursive: true });
  const at = "2026-12-05T09:00:00.000Z";
  const lines = [
    ...Object.entries(PLANTED_SECRETS).map(([name, value]) => ({
      at,
      level: "warn",
      event: "probe.secret",
      note: `${name} ${value} end`,
    })),
    { at, level: "info", event: "probe.visible", note: `node ${VISIBLE_NODE_ID} end` },
  ];
  await writeFile(
    join(logDir, LOG_FILE_NAME),
    lines.map((line) => `${JSON.stringify(line)}\n`).join(""),
  );
}

/** The masked lines `writeSecretLog` wrote, as the report has them. */
export const MASKED_NOTES = Object.keys(PLANTED_SECRETS).map((name) => `${name} *** end`);

/** Each planted secret raw and as a JSON string body writes it, each also as HTML escapes it. */
export function plantedSpellings(): string[] {
  return Object.values(PLANTED_SECRETS)
    .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])
    .flatMap((spelling) => [spelling, escapeHtml(spelling)]);
}
