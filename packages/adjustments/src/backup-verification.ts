import { backupReferencesValid, hasBackupTable, compareBackupTables } from "@waitron/db";
import type { BackupVerificationContribution } from "@waitron/module";
import type { BackupValue } from "@waitron/store";
import { ADJUSTMENTS_TABLES } from "./classification.js";
import * as schema from "@waitron/db/schema/adjustments.js";

const tables = [...ADJUSTMENTS_TABLES];
const immutableTables = ["adjustments", "adjustment_lines"];
const addedAdjustmentColumns: Readonly<Record<string, BackupValue>> = {
  charge_kept: 0n,
  preparation_started: null,
};
export const ADJUSTMENTS_BACKUP_VERIFICATION: BackupVerificationContribution = {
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
        addedColumns: table === "adjustments" ? addedAdjustmentColumns : {},
      })),
    });
    const sourceValid = await backupReferencesValid(context.before, schema);
    const restoredValid = await backupReferencesValid(context.after, schema);
    const status = equal && sourceValid && restoredValid ? "passed" : "invalid";
    return { status, checks: [{ code: "data", status }] };
  },
};
