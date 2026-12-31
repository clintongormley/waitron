import type { TillApp } from "../till-app.js";
import type { TableEntry } from "../screens/custom-item-entry.js";
import type { WorkingOrderStore } from "./working-order.js";
import { resendUnanswered } from "./draft-sync.js";
import { codeHasWords, codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

export function tableEntry(
  options: TillApp["viewOptions"],
  draft: WorkingOrderStore | null,
): TableEntry | undefined {
  const sync = options.draftSync;
  if (!sync || sync.store !== draft || sync.billStatus !== "open") return;
  return {
    asks: !options.bill.permissions.includes("order.custom_item"),
    rates: options.takeawayVatRates(),
    async add({ makeAt, ...custom }, pin) {
      const result = await sync.runCommand(({ expectedEdit }, { signal }) => {
        const command = {
          billId: sync.billId,
          expectedEdit,
          submissionId: crypto.randomUUID(),
          custom,
          makeAt,
          ...(pin && { customItemApproval: { override: pin } }),
        };
        return resendUnanswered(
          (signal) => options.app.api.addDraftCustomItem(sync.partyId, command, { signal }),
          signal,
          () => options.draftSync === sync,
        );
      });
      if (typeof result === "object") {
        if ("applied" in result) return "";
        if (result.refused === "draft.out_of_date") return t("table.draft_changed_elsewhere");
        if (codeHasWords(result.refused)) return codeMessage(result.refused);
      }
      return t("table.error");
    },
  };
}
