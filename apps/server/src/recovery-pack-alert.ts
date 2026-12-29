import { readSettings, RECOVERY_PACK_SETTINGS } from "@waitron/db";
import type { AlertSource } from "@waitron/module";
import "./errors.js";

export const recoveryPackAlertSource: AlertSource = {
  area: "backup",
  permission: "system.manage",
  async read({ tx }) {
    if (!(await readSettings(tx, RECOVERY_PACK_SETTINGS)).doc.pending) return [];
    return [
      {
        key: "backup.recovery_pack_not_received",
        code: "backup.recovery_pack_not_received",
        severity: "error",
        since: null,
        screen: "backup",
        params: {},
      },
    ];
  },
};
