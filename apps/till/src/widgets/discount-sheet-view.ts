import { html, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { Adjusting } from "../state/bill-windows.js";
import "./discount-sheet.js";
import "./extra-cancel-sheet.js";
import { countedNameText, wholePortions } from "./dish-format.js";
import { counterStep, orderStep, sentDishStep } from "./sent-dish-step.js";
import type { ApprovalAsked } from "./approval-step.js";
import type { ApproverRefusal } from "./supervisor-override-dialog.js";

export interface AdjustmentSheetView {
  /** Where the table or Counter screen is drawn. */
  root: ParentNode;
  open: Adjusting;
  /** What the bill has already taken; unknown when the till does not hold the bill. */
  received: string | undefined;
  approvers: StaffMember[] | undefined;
  approverError: ApproverRefusal | null;
  /** Why the approval is needed, as the approval step says it. */
  approvalWords: string;
  /** Whether `open` is still the adjustment being shown. */
  showing: () => boolean;
  close: () => void;
  /** After a sheet no sent dish's ⋮ raised is dismissed: focus back to what opened it. */
  dismissed: () => void;
  preview: (event: Event) => void;
  confirm: () => void;
  approverConfirm: (event: Event) => void;
  approverCancel: (event: Event) => void;
}

/** The dish's ⋮ sheet's heading, which Back returns to, for a dish of whole portions; a dish sold by
 * weight or measure, or an extra, is named bare. */
function dishSheetHeading({ target }: Adjusting): string {
  const n =
    target.extra === true || target.weighed === true ? null : wholePortions(target.quantity);
  return countedNameText(n, target.name);
}

/** The lines whose basket row a Counter discount `open` sits beside: none for the bill, or for
 * one given in place of a held discount. */
export function counterDiscounted(open: Adjusting): readonly string[] {
  const { lineId, lineIds } = open.target;
  if (open.replacesDiscountId !== undefined || lineId === null) return [];
  return lineIds ?? [lineId];
}

/** The lines a saved Counter discount `open` was given on: those of the extra picked in its What
 * row, else of what it discounts. */
export function counterGiven(open: Adjusting): readonly string[] {
  const { lineId, lineIds } = open.choice ?? {};
  return lineIds ?? (lineId === undefined ? counterDiscounted(open) : [lineId]);
}

/** The Discount sheet, or an extra's Cancel sheet, an approver's PIN among its steps. A table's: for a
 * sent dish, where the dish's ⋮ sheet was, whose Back reopens that sheet; for anything else, under
 * the order column with no Back. The Counter's, with no Back: beside the basket row of what it
 * discounts or cancels, else from the bottom. */
export function adjustmentSheetView(view: AdjustmentSheetView): TemplateResult {
  const { open } = view;
  const busy = open.busy;
  const approval: ApprovalAsked | null =
    view.approvers === undefined
      ? null
      : {
          authorizers: view.approvers,
          error: view.approverError,
          reason: view.approvalWords === "" ? undefined : view.approvalWords,
        };
  const state = { showing: view.showing, close: view.close, busy };
  const ids = counterDiscounted(open);
  const lineId = open.target.lineId;
  const step =
    open.surface === "counter"
      ? counterStep(
          view.root,
          (basket) =>
            open.kind !== "cancel"
              ? basket.compControl(ids)
              : lineId === null
                ? null
                : basket.cancelControl(lineId),
          state,
          view.dismissed,
        )
      : open.sentLineId === undefined
        ? orderStep(view.root, state, view.dismissed)
        : sentDishStep(view.root, open.sentLineId, state);
  return open.kind === "cancel"
    ? html`<till-extra-cancel-sheet
        style=${styleMap(step.style)}
        .anchor=${step.anchor}
        .floor=${step.floor}
        .clear=${step.clear}
        .target=${open.target}
        .reasons=${open.reasons}
        .retryPreview=${open.retryPreview}
        @preview-back=${() => {
          open.retryPreview = undefined;
        }}
        .preview=${open.preview}
        .stop=${open.stop === true}
        .received=${view.received}
        .refusal=${open.refusal}
        .refusalBill=${open.refusalBill}
        .busy=${busy}
        .approval=${approval}
        @adjust-preview=${view.preview}
        @adjust-confirm=${view.confirm}
        @adjust-close=${step.dismiss}
        @override-confirm=${view.approverConfirm}
        @override-cancel=${view.approverCancel}
      ></till-extra-cancel-sheet>`
    : html`<till-discount-sheet
        style=${styleMap(step.style)}
        .anchor=${step.anchor}
        .floor=${step.floor}
        .clear=${step.clear}
        back-label=${open.sentLineId === undefined ? "" : dishSheetHeading(open)}
        .target=${open.target}
        .reasons=${open.reasons}
        .retryPreview=${open.retryPreview}
        @preview-back=${() => {
          open.retryPreview = undefined;
        }}
        .preview=${open.preview}
        .received=${view.received}
        .refusal=${open.refusal}
        .refusalBill=${open.refusalBill}
        .busy=${busy}
        .approval=${approval}
        @adjust-preview=${view.preview}
        @adjust-confirm=${view.confirm}
        @adjust-back=${step.back}
        @adjust-close=${step.dismiss}
        @override-confirm=${view.approverConfirm}
        @override-cancel=${view.approverCancel}
      ></till-discount-sheet>`;
}
