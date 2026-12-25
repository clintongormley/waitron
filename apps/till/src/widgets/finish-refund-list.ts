import { html, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { FinishRefunds } from "../state/bill-windows.js";
import { refundOutcomeLine } from "./payment-taken.js";
import { trackDialog } from "./track-dialog.js";

type RefundBill = FinishRefunds["bills"][number];

type FinishRefundList = Pick<FinishRefunds, "bills" | "busy" | "refusal" | "refunded"> & {
  ask: (bill: RefundBill) => void;
  busyNow: () => boolean;
  close: () => void;
};

/** The bills Finish table left with money to give back, once the table is closed. */
export function finishRefundList(list: FinishRefundList): TemplateResult {
  return html`<wt-dialog
    ${trackDialog()}
    .open=${true}
    .heading=${t("find_page.refund")}
    .beforeClose=${async () => !list.busyNow()}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      list.close();
    }}
  >
    ${refundOutcomeLine(list.refunded)}
    <div class="finish-refund-list">
      ${list.bills.map(
        (bill) =>
          html`<wt-button
            data-finish-refund=${bill.billId}
            .disabled=${list.busy}
            .loading=${list.busy}
            @click=${() => list.ask(bill)}
            >${bill.label}</wt-button
          >`,
      )}
    </div>
    <wt-form-actions slot="footer" .error=${list.refusal}>
      <wt-button
        slot="cancel"
        variant="secondary"
        .disabled=${list.busy}
        @click=${() => {
          if (!list.busyNow()) list.close();
        }}
        >${t("action.back")}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}
