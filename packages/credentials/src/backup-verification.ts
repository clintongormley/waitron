import type { BackupQuery } from "@waitron/store";
import { isPurpose, PURPOSES } from "./purposes.js";

export const CREDENTIALS_BACKUP_POLICY = {
  version: 1,
  publicEvidenceDigest: null,
  data: {
    kind: "custom",
    tables: ["venue_credentials"],
    immutableTables: [],
    checks: ["data"],
  },
  secrets: Object.keys(PURPOSES).map((purpose) => `vault:${purpose}`),
  entries: [],
  effects: [],
  zeroSchema: "absent_tables_and_entries",
  targetOnly: "unsupported",
} as const;

export async function verifyBackupCredentials(
  query: BackupQuery,
): Promise<"passed" | "invalid" | "unsupported"> {
  const purposes = new Set<string>();
  let invalid = false;
  let unsupported = false;
  for await (const row of query.rows(
    "select purpose, ciphertext, iv, auth_tag, key_version from venue_credentials",
  )) {
    if (
      typeof row.purpose !== "string" ||
      row.purpose === "" ||
      purposes.has(row.purpose) ||
      !(row.ciphertext instanceof Uint8Array) ||
      row.ciphertext.length === 0 ||
      !(row.iv instanceof Uint8Array) ||
      !(row.auth_tag instanceof Uint8Array) ||
      row.iv.length !== 12 ||
      row.auth_tag.length !== 16 ||
      (typeof row.key_version !== "bigint" && typeof row.key_version !== "number") ||
      !Number.isSafeInteger(Number(row.key_version)) ||
      Number(row.key_version) < 1
    ) {
      invalid = true;
      continue;
    }
    purposes.add(row.purpose);
    if (!isPurpose(row.purpose)) unsupported = true;
  }
  if (unsupported) return "unsupported";
  return invalid ? "invalid" : "passed";
}
