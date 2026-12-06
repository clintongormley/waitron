import { html, nothing, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { ItemCancellation } from "../screens/item-cancellation.js";
import type { CancelItemChoice } from "../state/cancel-answers.js";
import type { CancellingItem } from "../state/bill-windows.js";
import type { CancelBelowPaidView } from "../state/cancel-below-paid.js";
import type { RemoveDiscountDetail } from "./bill-discount-row.js";
import "./cancel-item-dialog.js";
import "./cancel-sheet.js";
import { sentDishStep } from "./sent-dish-step.js";
import "./supervisor-override-dialog.js";

export interface CancelSheetView {
  /** Where the table screen is drawn. */
  root: ParentNode;
  open: CancellingItem;
  cancellation: Pick<
    ItemCancellation,
    | "cancellationRefundAvailable"
    | "cancellationPaymentAvailable"
    | "onCancelItemChoice"
    | "loadCancelReasons"
    | "closeCancelItem"
    | "onCancelApprover"
  >;
  belowPaid: CancelBelowPaidView | null;
  removeBelowPaid: (event: CustomEvent<RemoveDiscountDetail>) => void;
  /** The PIN window's cancel: closes it, leaving the sheet or the Counter window as it was. */
  cancelApproval: (event: Event) => void;
  /** Whether `open` is still the cancellation being shown. */
  showing: () => boolean;
}

/** Cancel… for a table's sent dish, as a step sheet where the dish's ⋮ sheet was, whose Back reopens
 * that sheet; the Counter's in its Cancel item window. Either way with the PIN window over it. */
export function cancelSheetView(view: CancelSheetView): TemplateResult {
  const { open, cancellation } = view;
  const refundAvailable = cancellation.cancellationRefundAvailable(open);
  const refundAtTill =
    !refundAvailable &&
    open.refundableTenders.some((row) => cancellation.cancellationPaymentAvailable(row));
  const busy = open.busy || open.approval !== undefined;
  const choose = (event: CustomEvent<CancelItemChoice>) =>
    void cancellation.onCancelItemChoice(event);
  const reasons = (event: Event) => void cancellation.loadCancelReasons(event);
  const close = () => cancellation.closeCancelItem();
  let sheet: TemplateResult;
  if (open.counter === undefined) {
    const step = sentDishStep(view.root, open.lineId, { showing: view.showing, close, busy });
    sheet = html`<till-cancel-sheet
      style=${styleMap(step.style)}
      .anchor=${step.anchor}
      .floor=${step.floor}
      .clear=${step.clear}
      back-label=${open.name}
      .lineId=${open.lineId}
      .lineIds=${open.lineIds}
      .name=${open.name}
      .unitPrecision=${open.unitPrecision}
      .consent=${open.consent}
      .reasons=${open.reasons ?? null}
      .reasonsLoading=${open.reasonsLoading === true}
      .refundAvailable=${refundAvailable}
      .refundAtTill=${refundAtTill}
      .busy=${busy}
      .refusal=${open.refusal}
      .refusalField=${open.refusalField ?? null}
      .belowPaid=${view.belowPaid}
      .preparationStarted=${open.preparationStarted === true}
      .amounts=${open.amounts}
      @cancel-item-choice=${choose}
      @cancel-item-reasons=${reasons}
      @cancel-item-close=${step.dismiss}
      @cancel-item-back=${step.back}
      @remove-discount=${view.removeBelowPaid}
    ></till-cancel-sheet>`;
  } else
    sheet = html`<till-cancel-item-dialog
      .lineId=${open.lineId}
      .lineIds=${open.lineIds}
      .name=${open.name}
      .unitPrecision=${open.unitPrecision}
      .consent=${open.consent}
      .reasons=${open.reasons ?? null}
      .reasonsLoading=${open.reasonsLoading === true}
      .refundAvailable=${refundAvailable}
      .refundAtTill=${refundAtTill}
      .busy=${busy}
      .refusal=${open.refusal}
      .refusalField=${open.refusalField ?? null}
      .belowPaid=${view.belowPaid}
      .counter=${true}
      .preparationStarted=${open.preparationStarted === true}
      @cancel-item-choice=${choose}
      @cancel-item-reasons=${reasons}
      @cancel-item-close=${close}
      @remove-discount=${view.removeBelowPaid}
    ></till-cancel-item-dialog>`;
  return html`${sheet}${
    open.approval === undefined
      ? nothing
      : html` <till-supervisor-override-dialog
          data-cancel-approval
          .authorizers=${open.approval.authorizers}
          .error=${open.approval.error}
          @override-confirm=${(event: CustomEvent<{ personId: string; pin: string }>) =>
            void cancellation.onCancelApprover(event, open)}
          @override-cancel=${view.cancelApproval}
        ></till-supervisor-override-dialog>`
  }`;
}
