import { css, html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney, isZeroDecimal, sumDecimals } from "@waitron/shared";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { billNumberLabel, overpaidOf, reservedOf } from "../state/bill-state.js";
import { refundableOf } from "../state/bill-payment.js";
import { liveRefundPayments } from "../screens/till-bill-refund.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { overpaidActions } from "../screens/bill-money-notice.js";
import { billRefundSheetTitleStyles } from "./bill-refund-dialog.js";
import { trackDialog } from "./track-dialog.js";

export const finishOverpaidStyles = css`
  ${billRefundSheetTitleStyles}

  .finish-overpaid-bills {
    display: grid;
    gap: var(--wt-space-3);
  }

  .finish-overpaid-bills wt-menu-row {
    --wt-menu-row-padding-start: 0;
    --wt-menu-row-padding-end: 0;
  }

  .finish-overpaid-bills wt-menu-row:last-child {
    --wt-sheet-row-divider-width: 0px;
  }

  .finish-overpaid-block {
    display: grid;
    gap: calc(var(--wt-space-4) + var(--wt-space-1));
  }

  .finish-overpaid-block p {
    margin: 0;
  }

  .finish-overpaid-block [role="status"] {
    color: var(--wt-color-text-muted);
  }

  .finish-overpaid-block .bill-money-actions {
    display: flex;
    gap: var(--wt-space-2);
  }

  .finish-overpaid-block .bill-money-actions wt-button {
    flex: 1;
  }

  [data-finish-overpaid]:not([data-form-wide]) .bill-money-actions {
    flex-direction: column;
  }
`;

interface OverpaidBlock {
  billId: string;
  sentence: string;
  excess: string;
  busy: boolean;
  status: string;
  refund?: () => void;
  tip?: () => void;
}

export function overpaidSettlementBlock(
  block: OverpaidBlock,
  retry: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  return html`<div class="finish-overpaid-block" data-overpaid-bill=${block.billId}>
    <p>${block.sentence}</p>
    ${
      block.refund || block.tip
        ? overpaidActions(block.excess, {
            busy: block.busy,
            onGiveBack: block.refund,
            onKeepAsTip: block.tip,
          })
        : nothing
    }
    ${block.status ? html`<p role="status">${block.status}</p>` : nothing} ${retry}
  </div>`;
}

export function finishOverpaidBlocks(
  bills: readonly PartyBill[],
  balances: ReadonlyMap<string, BillBalance | undefined>,
  options: {
    tipsEnabled: boolean;
    disabled: boolean;
    ask: (id: string, excess: string, refund: boolean) => () => void;
  },
): { blocks: OverpaidBlock[]; pending: boolean; refusal: string } {
  let pending = false;
  let refusal = "";
  const blocks = bills.flatMap((bill) => {
    const id = bill.workingOrderId;
    const balance = balances.get(id);
    const excess = overpaidOf(balance ?? bill);
    const waiting =
      balance === undefined
        ? ""
        : reservedOf(balance) !== null
          ? codeMessage("order.payment_in_flight")
          : balance.payments.some(({ refunds }) => refunds.some(({ state }) => state === "pending"))
            ? codeMessage("bill.refund_in_progress")
            : "";
    pending ||= waiting !== "";
    if (excess === null) return [];
    const payments =
      balance === undefined || balance.dayClosed
        ? []
        : waiting === ""
          ? liveRefundPayments(balance)
          : balance.payments.filter((row) => row.hasTicket !== true && row.state === "received");
    const available = sumDecimals(payments.map((row) => decimal(refundableOf(row).applied)));
    const refund = !bill.receiptAvailable && compareDecimal(available, decimal("0")) > 0;
    const noSale = balance !== undefined && isZeroDecimal(decimal(balance.total));
    const tip =
      refund && options.tipsEnabled && !noSale && compareDecimal(available, decimal(excess)) >= 0;
    const label = billNumberLabel(bill);
    if (refusal === "" && waiting === "" && balance !== undefined) {
      if (!refund) {
        const reason =
          bill.receiptAvailable || liveRefundPayments(balance, true).length > 0
            ? "table.finish_refund_unavailable"
            : "table.finish_refund_no_payment";
        refusal = `${label} · ${t(reason)}`;
      } else if (noSale && options.tipsEnabled) {
        refusal = `${label} · ${t("table.finish_tip_no_sale")}`;
      }
    }
    return [
      {
        billId: id,
        sentence: fill(t(tip ? "table.finish_overpaid_question" : "table.finish_refund_only"), {
          bill: label,
          amount: formatMoney(decimal(excess), currentLocale()),
        }),
        excess,
        status: waiting,
        busy: options.disabled || waiting !== "",
        refund: refund ? options.ask(id, excess, true) : undefined,
        tip: tip ? options.ask(id, excess, false) : undefined,
      },
    ];
  });
  return { blocks, pending, refusal };
}

interface FinishOverpaidSheet {
  table: string;
  paid: { label: string; total: string }[];
  blocks: OverpaidBlock[];
  busy: boolean;
  reading: boolean;
  canFinish: boolean;
  retry?: () => void;
  error: string;
  close: () => void;
  finish: () => void;
}

export function finishOverpaidSheet(view: FinishOverpaidSheet): TemplateResult {
  const title = fill(t("table.finish_title"), { table: view.table });
  const waiting = view.blocks.find(({ status }) => status !== "");
  const retry = view.retry
    ? html`<wt-button
        variant="secondary"
        data-finish-retry
        .disabled=${view.busy || view.reading}
        @click=${view.retry}
        >${t("bill_pay.retry")}</wt-button
      >`
    : nothing;
  return html`<wt-step-sheet
    ${trackDialog()}
    modal
    form-layout
    focus-sheet
    data-finish-overpaid
    .open=${true}
    .busy=${view.busy}
    .ariaLabel=${title}
    .closeLabel=${t("bill_pay.close")}
    @wt-step-sheet-dismiss=${view.close}
  >
    <h2 class="sheet-title" slot="heading">${title}</h2>
    <div class="finish-overpaid-bills">
      ${view.paid.map(
        ({ label, total }) =>
          html`<wt-menu-row
            .label=${`${label} · ${formatMoney(total, currentLocale())}`}
            .value=${t("table.bill_paid")}
            check
          ></wt-menu-row>`,
      )}
      ${view.blocks.map(
        (block) =>
          html`<wt-card
            >${overpaidSettlementBlock(block, block === waiting ? retry : nothing)}</wt-card
          >`,
      )}
      ${waiting === undefined ? retry : nothing}
    </div>
    <wt-form-actions slot="footer" .error=${view.error}>
      <wt-button
        slot="cancel"
        variant="secondary"
        data-finish-back
        .disabled=${view.busy}
        @click=${view.close}
        >${t("action.back")}</wt-button
      >
      <wt-button
        data-finish-settled
        variant=${view.canFinish ? "primary" : "secondary"}
        .disabled=${!view.canFinish}
        @click=${view.finish}
        >${t("table.finish")}</wt-button
      >
    </wt-form-actions>
  </wt-step-sheet>`;
}
