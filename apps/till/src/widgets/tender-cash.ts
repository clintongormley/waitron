import { html, nothing, type LitElement, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-dialog.js";
import { t } from "../i18n/t.js";
import {
  dockedPayPanelStyles,
  payPaneInsets,
  type OrderSheetInsets,
} from "../screens/table-action-panel-placement.js";
import { CashPayHost, cashPayStyles } from "./cash-pay.js";
import { trackDialog } from "./track-dialog.js";

export const tenderCashStyles = [cashPayStyles, dockedPayPanelStyles];

export interface TenderCashView {
  billName: string;
  due: string;
  busy: boolean;
  unavailable: boolean;
  insets?: () => OrderSheetInsets;
  back: () => void;
  proceed: () => void;
}

/** The Counter form's Cash screen, full screen beside the order column as Pay's window is: the form
 * has no dialog of its own to show it in. Back and Escape leave it without asking. */
export class TenderCash extends CashPayHost {
  readonly #docked: ReturnType<typeof payPaneInsets>;

  constructor(host: LitElement) {
    super(host);
    this.#docked = payPaneInsets(host);
  }

  dialog(view: TenderCashView): TemplateResult {
    const { change, error, ready } = this.check(view.due);
    const inset = this.#docked(() => view.insets?.() ?? { start: 0, end: 0 }).start;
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
      ${this.render({
        billName: view.billName,
        due: view.due,
        change,
        error,
        refusal: "",
        notices: [],
        recovery: nothing,
        busy: view.busy,
        ready,
        unavailable: view.unavailable,
        backLabel: t("tab.counter"),
        back: view.back,
        proceed: view.proceed,
      })}
    </wt-dialog>`;
  }
}
