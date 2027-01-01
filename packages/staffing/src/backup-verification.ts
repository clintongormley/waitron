import {
  backupReferencesValid,
  hasBackupTable,
  backupIdentifier,
  compareBackupTables,
} from "@waitron/db";
import type { BackupModuleStatus, BackupVerificationContribution } from "@waitron/module";
import type { BackupQuery, BackupValue, BackupRow } from "@waitron/store";
import { STAFFING_TABLES } from "./classification.js";
import * as schema from "@waitron/workforce/schema/staffing.js";

const tables = [...STAFFING_TABLES];
const immutableTables: readonly string[] = [];
export const STAFFING_BACKUP_VERIFICATION: BackupVerificationContribution = {
  version: 1,
  publicEvidenceDigest: null,
  data: { kind: "custom", tables, immutableTables, checks: ["data"] },
  secrets: [],
  entries: [],
  effects: [],
  zeroSchema: "absent_tables_and_entries",
  targetOnly: "empty_after_migration",
  async verifyRestoredData(context) {
    if (context.sourceSchema === 0) {
      for (const table of tables) {
        if (await hasBackupTable(context.before, table))
          return { status: "invalid", checks: [{ code: "data", status: "invalid" }] };
      }
    }
    const equal = await compareBackupTables({
      before: context.before,
      after: context.after,
      policies: tables.map((table) => ({
        table,
        immutable: immutableTables.includes(table),
        addedColumns: {},
      })),
    });
    const sourceValid = await checkData(context.before);
    const restoredValid = await checkData(context.after);
    const status =
      equal && sourceValid === "passed" && restoredValid === "passed" ? "passed" : "invalid";
    return { status, checks: [{ code: "data", status }] };
  },
};
function integer(value: BackupValue | undefined, min: bigint, max: bigint): boolean {
  return typeof value === "bigint" && value >= min && value <= max;
}
function time(value: BackupValue | undefined): boolean {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):(?:00|15|30|45)(?::00)?$/.test(value);
}
function rowValid(table: string, row: BackupRow): boolean {
  if (table === "staffing_days")
    return (
      (row.department_id === null) !== (row.station_id === null) &&
      (row.season_id === null) !== (row.special_day_date_id === null) &&
      (row.season_id === null ? row.weekday === null : integer(row.weekday, 0n, 6n))
    );
  if (table === "staffing_blocks")
    return (
      integer(row.headcount, 1n, 50n) &&
      time(row.starts_at) &&
      time(row.ends_at) &&
      row.starts_at !== row.ends_at
    );
  return true;
}
async function checkData(query: BackupQuery): Promise<BackupModuleStatus> {
  let valid = await backupReferencesValid(query, schema);
  for (const table of tables) {
    if (!(await hasBackupTable(query, table))) continue;
    for await (const row of query.rows(`select * from ${backupIdentifier(table)}`))
      valid = rowValid(table, row) && valid;
  }
  return valid ? "passed" : "invalid";
}
