import type { BackupQuery, BackupRow } from "@waitron/store";
import { NODE_CLASSIFICATION } from "@waitron/node-db";
import { verifyBackupMembershipIdentity } from "@waitron/db";
import type { BackupVerificationContext, BackupVerificationContribution } from "@waitron/module";

const tables = NODE_CLASSIFICATION.map((entry) => entry.table);

async function holdsAny(query: BackupVerificationContext["before"]): Promise<boolean> {
  for (const table of tables) {
    for await (const row of query.rows(
      "select name from sqlite_schema where type='table' and name=?",
      [table],
    )) {
      if (row.name === table) return true;
    }
  }
  return false;
}

const SOURCE_ROW = {
  role: "select node_id from box where node_id=? and mode is not null",
  signing:
    "select signing_key_ciphertext as ciphertext, signing_key_iv as iv, signing_key_auth_tag as auth_tag, signing_key_version as key_version from box where node_id=? and signing_key_ciphertext is not null",
} as const;

async function hasTable(copy: BackupQuery, table: string): Promise<boolean> {
  let present = false;
  for await (const row of copy.rows(
    "select name from sqlite_schema where type='table' and name=?",
    [table],
  ))
    present = row.name === table;
  return present;
}

async function sourceRow(
  copy: BackupQuery,
  group: keyof typeof SOURCE_ROW,
  nodeId: string,
): Promise<BackupRow | undefined> {
  if (!(await hasTable(copy, "box"))) return undefined;
  for await (const row of copy.rows(SOURCE_ROW[group], [nodeId])) return row;
  return undefined;
}

async function holdsMasterKey(copy: BackupQuery): Promise<boolean> {
  if (!(await hasTable(copy, "master_keys"))) return false;
  for await (const _row of copy.rows("select 1 from master_keys limit 1", [])) return true;
  return false;
}

function validSigningRow(row: BackupRow): boolean {
  const version = row.key_version;
  if (
    typeof version === "bigint" &&
    (version > BigInt(Number.MAX_SAFE_INTEGER) || version < BigInt(Number.MIN_SAFE_INTEGER))
  )
    throw new RangeError("Node signing key version is outside the safe integer range");
  return (
    row.ciphertext instanceof Uint8Array &&
    row.ciphertext.length > 0 &&
    row.iv instanceof Uint8Array &&
    row.iv.length === 12 &&
    row.auth_tag instanceof Uint8Array &&
    row.auth_tag.length === 16 &&
    (typeof version === "bigint" || typeof version === "number") &&
    Number.isSafeInteger(Number(version)) &&
    Number(version) >= 1
  );
}

/**
 * The archive's node.dump must open as a database. The source's signing row requires an Ed25519
 * public key in both venue copies. A keyless source may hold no role or master key.
 */
export const NODE_BACKUP_VERIFICATION: BackupVerificationContribution = {
  version: 1,
  publicEvidenceDigest: null,
  data: { kind: "custom", tables, immutableTables: [], checks: ["data"] },
  secrets: [],
  entries: [{ name: "node.dump", presence: "required" }],
  effects: [],
  zeroSchema: "absent_tables_and_entries",
  targetOnly: "unsupported",
  async verifyRestoredData(context) {
    const copy = context.nodeCopy ?? null;
    let valid = false;
    if (copy !== null) {
      const nodeId = context.source.nodeId;
      const signing = await sourceRow(copy, "signing", nodeId);
      if (signing === undefined || validSigningRow(signing))
        valid = await verifyBackupMembershipIdentity({
          before: context.before,
          after: context.after,
          nodeId,
          hasSigningKey: signing !== undefined,
          copyHoldsSource:
            (await sourceRow(copy, "role", nodeId)) !== undefined ||
            (await holdsMasterKey(context.before)) ||
            (await holdsMasterKey(context.after)),
        });
    }
    const status =
      valid && !(await holdsAny(context.before)) && !(await holdsAny(context.after))
        ? "passed"
        : "invalid";
    return { status, checks: [{ code: "data", status }] };
  },
};
