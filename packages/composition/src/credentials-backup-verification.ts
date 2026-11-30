import { compareBackupTables } from "@waitron/db";
import { CREDENTIALS_BACKUP_POLICY, verifyBackupCredentials } from "@waitron/credentials";
import type { BackupVerificationContribution } from "@waitron/module";

export const CREDENTIALS_BACKUP_VERIFICATION: BackupVerificationContribution = {
  ...CREDENTIALS_BACKUP_POLICY,
  async verifyRestoredData(context) {
    const equal = await compareBackupTables({
      before: context.before,
      after: context.after,
      policies: [{ table: "venue_credentials", immutable: false, addedColumns: {} }],
    });
    const before = await verifyBackupCredentials(context.before);
    const after = await verifyBackupCredentials(context.after);
    const status =
      before === "unsupported" || after === "unsupported"
        ? "unsupported"
        : !equal || before === "invalid" || after === "invalid"
          ? "invalid"
          : "passed";
    return { status, checks: [{ code: "data", status }] };
  },
};
