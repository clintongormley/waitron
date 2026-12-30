import { readSettings, RECOVERY_PACK_SETTINGS } from "@waitron/db";
import type { AlertSource } from "@waitron/module";
import "./errors.js";

const HOLD_MS = 5 * 60_000;

export const recoveryPackAlertSource: AlertSource = {
  area: "backup",
  permission: "system.manage",
  async read({ tx, now }) {
    const { doc } = await readSettings(tx, RECOVERY_PACK_SETTINGS);
    if (!doc.pending) return [];
    // The page that made the pack may still be showing its new key.
    const age = "number" in doc && doc.madeBy ? now.getTime() - Date.parse(doc.madeAt) : HOLD_MS;
    if (age >= 0 && age < HOLD_MS) return [];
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
