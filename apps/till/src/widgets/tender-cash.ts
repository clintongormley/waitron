import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { LeaveCoordinator } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import { t } from "../i18n/t.js";
import { typedAmount } from "../state/bill-payment.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import {
  dockedPayPanelStyles,
  type OrderSheetInsets,
} from "../screens/table-action-panel-placement.js";
import { CashPayHost, cashCheck, cashPayStyles } from "./cash-pay.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { trackDialog } from "./track-dialog.js";

export const tenderCashStyles = [cashPayStyles, dockedPayPanelStyles];

export interface TenderCashView {
  billName: string;
  due: string;
  busy: boolean;
  insets?: () => OrderSheetInsets;
  back: () => void;
  proceed: () => void;
}

/** The Counter form's Cash screen, full screen beside the order column as Pay's window is. Back and
 * Escape leave it without asking. */
export class TenderCash {
  readonly #cash: CashPayHost;
  readonly #landscapePhone: MediaQueryController;

  constructor(host: LitElement) {
    this.#cash = new CashPayHost(host);
    this.#landscapePhone = new MediaQueryController(host, LANDSCAPE_PHONE);
  }

  open(leave: LeaveCoordinator | undefined, opener: string): void {
    this.#cash.open(leave, opener);
  }

  close(): void {
    this.#cash.close();
  }

  release(): void {
    this.#cash.release();
  }

  /** The cash to send, checked at the press; null when it is not enough. */
  toSend(due: string): string | null {
    const { valid, short } = cashCheck(this.#cash.tendered, due);
    return valid && !short ? typedAmount(this.#cash.tendered) : null;
  }

  render(view: TenderCashView): TemplateResult {
    const { valid, short, change } = cashCheck(this.#cash.tendered, view.due);
    const inset = this.#landscapePhone.matches ? 0 : (view.insets?.().start ?? 0);
    return html`<wt-dialog
      ${trackDialog()}
      .open=${true}
      .fullScreen=${true}
      .panelInset=${inset}
      ?data-pay-docked=${inset > 0}
      .ariaLabel=${t("tender.cash")}
      .dismissible=${!view.busy}
      @wt-close=${view.back}
    >
      ${this.#cash.render({
        billName: view.billName,
        due: view.due,
        change,
        error: short ? t("bill_pay.tendered_short") : "",
        refusal: "",
        notices: [],
        recovery: nothing,
        busy: view.busy,
        ready: valid && !short,
        backLabel: t("tab.counter"),
        back: view.back,
        proceed: view.proceed,
      })}
    </wt-dialog>`;
  }
}
