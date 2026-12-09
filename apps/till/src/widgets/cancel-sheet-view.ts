import { html, nothing, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { ItemCancellation } from "../screens/item-cancellation.js";
import { cancelRowPortions, type CancelItemChoice } from "../state/cancel-answers.js";
import type { CancellingItem } from "../state/bill-windows.js";
import type { CancelBelowPaidView } from "../state/cancel-below-paid.js";
import type { RemoveDiscountDetail } from "./bill-discount-row.js";
import type { CancelStop } from "./cancel-sheet.js";
import "./cancel-sheet.js";
import { countedNameText } from "./dish-format.js";
import { counterStep, sentDishStep } from "./sent-dish-step.js";
import "./supervisor-override-dialog.js";

export interface CancelSheetView {
  /** Where the table or Counter screen is drawn. */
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
  /** As the sheet's `stop`. */
  stop?: CancelStop | null;
  /** The stop's danger button. */
  confirm?: (event: Event) => void;
  /** The PIN window's cancel: closes it, leaving the sheet as it was. */
  cancelApproval: (event: Event) => void;
  /** Whether `open` is still the cancellation being shown. */
  showing: () => boolean;
  /** After the Counter's sheet is dismissed: focus back to what opened it. */
  dismissed: () => void;
}

/** The dish's ⋮ sheet's heading, which Back returns to, for a dish of whole portions; a dish sold by
 * weight or measure is named bare. */
function dishSheetHeading(open: CancellingItem): string {
  const { lineId, lineIds, consent, wholeLine } = open;
  const n = cancelRowPortions({ lineId, lineIds, consent, wholeLine });
  return countedNameText(n, open.name);
}

/** Cancel… for a sent dish, as a step sheet with the PIN window over it: a table's where the dish's
 * ⋮ sheet was, whose Back reopens that sheet; the Counter's with no Back on its answers. */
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
  const counter = open.counter !== undefined;
  const step = counter
    ? counterStep(
        view.root,
        (basket) => basket.cancelControl(open.lineId),
        { showing: view.showing, close },
        view.dismissed,
      )
    : sentDishStep(view.root, open.lineId, { showing: view.showing, close, busy });
  const sheet = html`<till-cancel-sheet
    style=${styleMap(step.style)}
    .anchor=${step.anchor}
    .floor=${step.floor}
    .clear=${step.clear}
    back-label=${counter ? "" : dishSheetHeading(open)}
    .lineId=${open.lineId}
    .lineIds=${open.lineIds}
    .name=${open.name}
    .wholeLine=${open.wholeLine}
    .unitName=${open.unitName}
    .consent=${open.consent}
    .reasons=${open.reasons ?? null}
    .reasonsLoading=${open.reasonsLoading === true}
    .refundAvailable=${refundAvailable}
    .refundAtTill=${refundAtTill}
    .busy=${busy}
    .refusal=${open.refusal}
    .refusalField=${open.refusalField ?? null}
    .belowPaid=${view.belowPaid}
    .counter=${counter}
    .preparationStarted=${open.preparationStarted === true}
    .amounts=${open.amounts}
    .stop=${view.stop ?? null}
    @cancel-item-choice=${choose}
    @cancel-item-confirm=${(event: Event) => view.confirm?.(event)}
    @cancel-item-reasons=${reasons}
    @cancel-item-close=${step.dismiss}
    @cancel-item-back=${step.back}
    @remove-discount=${view.removeBelowPaid}
  ></till-cancel-sheet>`;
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
