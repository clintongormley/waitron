import { backupReferencesValid, hasBackupTable, compareBackupTables } from "@waitron/db";
import type { BackupVerificationContribution } from "@waitron/module";
import { VENUE_SERVICE_TABLES } from "./classification.js";
import * as schema from "@waitron/db/schema/venue-service.js";

const tables = [...VENUE_SERVICE_TABLES];
export const VENUE_SERVICE_BACKUP_VERIFICATION: BackupVerificationContribution = {
  version: 1,
  publicEvidenceDigest: null,
  data: { kind: "custom", tables, immutableTables: [], checks: ["data"] },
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
        immutable: false,
        addedColumns: {},
      })),
    });
    const sourceValid = await backupReferencesValid(context.before, schema);
    const restoredValid = await backupReferencesValid(context.after, schema);
    const status = equal && sourceValid && restoredValid ? "passed" : "invalid";
    return { status, checks: [{ code: "data", status }] };
  },
};
