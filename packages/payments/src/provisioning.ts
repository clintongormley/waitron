import { saveSettings } from "@waitron/db";
import type { ModuleProvisioning } from "@waitron/module";
import { PAYMENTS_SETTINGS, readPaymentsSettings } from "./settings.js";

export const PAYMENTS_PROVISIONING: ModuleProvisioning = {
  seed: {
    summary: "Enable tips for the new venue",
    async run(tx) {
      const { doc, revision } = await readPaymentsSettings(tx);
      if (revision !== 0) return "kept the venue's payment settings";
      await saveSettings(tx, PAYMENTS_SETTINGS, {
        doc: { ...doc, tipsEnabled: true },
        expectedRevision: revision,
        personId: null,
      });
      return "tips enabled";
    },
  },
};
