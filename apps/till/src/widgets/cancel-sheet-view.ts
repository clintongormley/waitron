import { html, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { ItemCancellation } from "../screens/item-cancellation.js";
import { cancelRowPortions, type CancelItemChoice } from "../state/cancel-answers.js";
import type { CancellingItem } from "../state/bill-windows.js";
import type { CancelBelowPaidView } from "../state/cancel-below-paid.js";
import type { RemoveDiscountDetail } from "./bill-discount-row.js";
import "./cancel-sheet.js";
import { countedNameText } from "./dish-format.js";
import { counterStep, orderStep, sentDishStep } from "./sent-dish-step.js";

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
    | "onCancelItemConfirm"
  >;
  belowPaid: CancelBelowPaidView | null;
  removeBelowPaid: (event: CustomEvent<RemoveDiscountDetail>) => void;
  /** The approval step's Cancel: drops it, leaving the sheet on the step before. */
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

/** Cancel… for a sent dish, as a step sheet, an approver's PIN among its steps: a table's where the
 * dish's ⋮ sheet was, whose Back reopens that sheet; the Counter's with no Back on its answers. */
export function cancelSheetView(view: CancelSheetView): TemplateResult {
  const { open, cancellation } = view;
  const refundAvailable = cancellation.cancellationRefundAvailable(open);
  const refundAtTill =
    !refundAvailable &&
    open.refundableTenders.some((row) => cancellation.cancellationPaymentAvailable(row));
  const busy = open.busy;
  const choose = (event: CustomEvent<CancelItemChoice>) =>
    void cancellation.onCancelItemChoice(event);
  const reasons = (event: Event) => void cancellation.loadCancelReasons(event);
  const close = () => cancellation.closeCancelItem();
  const counter = open.counter !== undefined;
  const step = open.selected
    ? orderStep(view.root, { showing: view.showing, close }, () =>
        view.root
          .querySelector("till-table-order-screen")
          ?.shadowRoot?.querySelector<HTMLElement>("[data-selected-cancel]")
          ?.focus(),
      )
    : counter
      ? counterStep(
          view.root,
          (basket) => basket.cancelControl(open.lineId),
          { showing: view.showing, close },
          view.dismissed,
        )
      : sentDishStep(view.root, open.lineId, { showing: view.showing, close, busy });
  return html`<till-cancel-sheet
    style=${styleMap(step.style)}
    .anchor=${step.anchor}
    .floor=${step.floor}
    .clear=${step.clear}
    .selected=${open.selected}
    back-label=${counter || open.selected ? "" : dishSheetHeading(open)}
    .lineId=${open.lineId}
    .lineIds=${open.lineIds}
    .name=${open.name}
    .wholeLine=${open.wholeLine}
    .unitName=${open.unitName}
    .consent=${open.consent}
    .reasons=${open.reasons ?? null}
    .reasonsFailure=${open.reasonsFailure}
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
    .stop=${open.stop?.bill ?? null}
    .approval=${open.approval ?? null}
    @cancel-item-choice=${choose}
    @cancel-item-confirm=${(event: Event) => void cancellation.onCancelItemConfirm(event)}
    @cancel-item-reasons=${reasons}
    @cancel-item-close=${step.dismiss}
    @cancel-item-back=${step.back}
    @remove-discount=${view.removeBelowPaid}
    @override-confirm=${(event: CustomEvent<{ personId: string; pin: string }>) =>
      void cancellation.onCancelApprover(event, open)}
    @override-cancel=${view.cancelApproval}
  ></till-cancel-sheet>`;
}
