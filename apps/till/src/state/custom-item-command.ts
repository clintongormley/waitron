import { mayHaveSaved } from "./bill-payment.js";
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
    async add(attempt, { makeAt, ...custom }, pin) {
      if (sync.store.editsLocked) {
        const editor = sync.edit?.editorId;
        return editor != null && editor !== sync.personId
          ? codeMessage("draft.taken_over")
          : t("basket.edits_paused");
      }
      const result = await sync.runCommand(({ expectedEdit }, { signal }) => {
        let unanswered = attempt.request !== undefined;
        attempt.request ??= {
          billId: sync.billId,
          expectedEdit,
          submissionId: crypto.randomUUID(),
          custom,
          makeAt,
        };
        const command = {
          ...attempt.request,
          ...(pin && { customItemApproval: { override: pin } }),
        };
        return resendUnanswered(
          (signal) => options.app.api.addDraftCustomItem(sync.partyId, command, { signal }),
          signal,
          () => options.draftSync === sync,
          () => {
            unanswered = true;
          },
        ).catch((error: unknown) => {
          // Approval is checked before the box looks up a previous Add with this id.
          const denied =
            (error as { code?: string } | null)?.code === "authorization.not_permitted";
          if (!mayHaveSaved(error, unanswered) && !(unanswered && denied))
            attempt.request = undefined;
          throw error;
        });
      });
      if (typeof result === "object") {
        if ("applied" in result) {
          const id = result.applied.draft?.lines.at(-1)?.id;
          if (id) sync.store.markDraftAddition(id);
          return "";
        }
        if (result.refused === "draft.out_of_date") return t("table.draft_changed_elsewhere");
        if (codeHasWords(result.refused)) return codeMessage(result.refused);
      }
      return t("table.error");
    },
  };
}
