import { css, html, nothing, type TemplateResult } from "lit";
import { keepableOverpaid } from "@waitron/ui";
import { decimal, formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import {
  billNumberLabel,
  overpaidOf,
  refundableOverpaid,
  reservedOf,
} from "../state/bill-state.js";
import { liveRefundPayments } from "../screens/till-bill-refund.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { overpaidActions, overpaidChoiceReason } from "../screens/bill-money-notice.js";
import { billRefundSheetTitleStyles } from "./bill-refund-dialog.js";
import { refundOutcomeLine } from "./payment-taken.js";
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

  .finish-overpaid-block {
    display: grid;
    gap: calc(var(--wt-space-4) + var(--wt-space-1));
  }

  .finish-overpaid-bills > p,
  .finish-overpaid-block p {
    margin: 0;
  }

  .finish-overpaid-block [role="status"] {
    color: var(--wt-color-text-muted);
  }

  [data-finish-retry] {
    scroll-margin-block: var(--wt-space-2);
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
  waiting: boolean;
  status: string;
  refund?: () => void;
  refundable?: string | null;
  keep?: () => void;
}

export function overpaidSettlementBlock(
  block: OverpaidBlock,
  retry: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  return html`<div class="finish-overpaid-block" data-overpaid-bill=${block.billId}>
    <p>${block.sentence}</p>
    ${
      block.refund || block.keep
        ? overpaidActions(block.excess, {
            displayAmount: block.refundable,
            busy: block.busy,
            onGiveBack: block.refund,
            onKeepAsTip: block.keep,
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
    takesPayment: boolean;
    disabled: boolean;
    ask: (id: string, excess: string, action: "keep" | "refund") => () => void;
  },
): { blocks: OverpaidBlock[]; pending: boolean } {
  let pending = false;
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
    const payments = balance === undefined ? [] : liveRefundPayments(balance, waiting !== "");
    const refund = payments.length > 0;
    const tip = balance && options.takesPayment ? keepableOverpaid(balance) : null;
    const label = billNumberLabel(bill);
    const whole = balance?.overpaid ?? bill.wholeOverpaid ?? excess;
    return [
      {
        billId: id,
        sentence: fill(t("table.finish_overpaid"), {
          bill: label,
          amount: formatMoney(decimal(whole), currentLocale()),
        }),
        excess: tip ?? excess,
        status:
          balance === undefined
            ? ""
            : waiting || (tip ? "" : overpaidChoiceReason(balance, payments)),
        waiting: waiting !== "",
        busy: options.disabled || waiting !== "",
        refund: refund ? options.ask(id, excess, "refund") : undefined,
        refundable: refundableOverpaid(balance ?? null),
        keep: tip ? options.ask(id, tip, "keep") : undefined,
      },
    ];
  });
  return { blocks, pending };
}

type FinishOverpaidSheet = (
  | { table: string; refunded?: string; canFinish: boolean; finish: () => void }
  | { handOverTitle: string }
) & {
  /** Bills Finish closes itself, and what becomes of each one's document. */
  closing?: { label: string; total: string; words: string }[];
  /** Finish is closing them, so its button waits. */
  finishing?: boolean;
  /** Closed bills with nothing to settle here; `overpaid` is what their advances hold over them. */
  paid: { label: string; total: string; kept?: string; overpaid?: string }[];
  blocks: OverpaidBlock[];
  busy: boolean;
  reading: boolean;
  retry?: () => void;
  error: string | TemplateResult;
  close: () => void;
};

export function finishOverpaidSheet(view: FinishOverpaidSheet): TemplateResult {
  const title =
    "handOverTitle" in view
      ? view.handOverTitle
      : fill(t("table.finish_title"), { table: view.table });
  const waiting = view.blocks.find((block) => block.waiting);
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
    ?data-hand-over-overpaid=${"handOverTitle" in view}
    data-finish-overpaid
    .open=${true}
    .busy=${view.busy}
    .ariaLabel=${title}
    .closeLabel=${t("bill_pay.close")}
    @wt-step-sheet-dismiss=${view.close}
  >
    <h2 class="sheet-title" slot="heading">${title}</h2>
    <div class="finish-overpaid-bills">
      ${"handOverTitle" in view ? nothing : refundOutcomeLine(view.refunded)}
      ${view.closing?.map(
        ({ label, total, words }) =>
          html`<wt-menu-row
            .label=${`${label} · ${formatMoney(total, currentLocale())}`}
            .value=${words}
          ></wt-menu-row>`,
      )}
      ${view.paid.map(
        ({ label, total, kept, overpaid }) =>
          html`<wt-menu-row
            .label=${`${label} · ${formatMoney(total, currentLocale())}`}
            .value=${
              overpaid !== undefined
                ? fill(t("table.bill_overpaid"), { amount: formatMoney(overpaid, currentLocale()) })
                : kept === undefined
                  ? t("table.bill_paid")
                  : fill(t("table.kept_as_tip"), { amount: formatMoney(kept, currentLocale()) })
            }
            ?check=${overpaid === undefined}
          ></wt-menu-row>`,
      )}
      ${view.blocks.map(
        (block) =>
          html`<wt-card
            >${overpaidSettlementBlock(
              // The red line above the foot's buttons already says it.
              block.status === view.error ? { ...block, status: "" } : block,
              block === waiting ? retry : nothing,
            )}</wt-card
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
      ${
        "handOverTitle" in view
          ? nothing
          : html`<wt-button
              data-finish-settled
              variant=${view.canFinish ? "primary" : "secondary"}
              .disabled=${!view.canFinish}
              .loading=${view.finishing === true}
              @click=${view.finish}
              >${t("table.finish")}</wt-button
            >`
      }
    </wt-form-actions>
  </wt-step-sheet>`;
}
