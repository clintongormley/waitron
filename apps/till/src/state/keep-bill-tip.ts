import type { TillApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { holdingReload, refusalWords } from "../widgets/give-back-steps.js";
import { refusalOf } from "./bill-payment.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";

export async function keepBillTip(host: HTMLElement, api: TillApi, bill: string, overpaid: string) {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await holdingReload(host, () =>
      api.keepOverpaidAsTip(bill, crypto.randomUUID(), { overpaid }, { signal: limit.signal }),
    );
  } catch (error) {
    const refusal = refusalOf(error);
    const { code } = refusal;
    const unanswered = code === "network" || code === "server.internal";
    const message = unanswered
      ? t("deferred_close.unanswered")
      : code === "working_order.not_open"
        ? codeMessage("bill.overpaid_changed")
        : refusalWords(refusal, false, null);
    return { code, unanswered, message, error };
  } finally {
    limit.done();
  }
}
