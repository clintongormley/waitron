import type { AlertSource } from "@waitron/module";
import { packNotReceived } from "./go-live-pack-note.js";
import "./errors.js";

export function recoveryPackAlertSource(stateDir: string): AlertSource {
  return {
    area: "backup",
    permission: "system.manage",
    readOutsideTransaction: true,
    async read({ tx }) {
      if (!(await packNotReceived(stateDir, tx))) return [];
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
}
