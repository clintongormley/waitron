import { html, nothing } from "lit";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import { t } from "../i18n/t.js";
import { refusalOf } from "../state/bill-payment.js";
import { readApprovers } from "../widgets/give-back-steps.js";
import {
  approverRefusal,
  pinRefusalKey,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "../widgets/supervisor-override-dialog.js";
import { finishRightLacking } from "./finish-right-lacking.js";

export type ReopenApproval = { approvers: StaffMember[]; error: ApproverRefusal | null };

/** The PIN window a refused Reopen bill opens or keeps open; else why it was refused. */
export async function reopenApproval(
  api: Pick<TillApi, "listApprovers">,
  refused: unknown,
  approver?: OverrideConfirmDetail,
  approvers: StaffMember[] = [],
): Promise<ReopenApproval | { refused: unknown }> {
  const wantsRight = finishRightLacking(refused) === "sale.rectify";
  if (approver !== undefined && (wantsRight || pinRefusalKey(refusalOf(refused).code)))
    return { approvers, error: approverRefusal(refused, approver.personId) };
  if (!wantsRight) return { refused };
  try {
    return { approvers: await readApprovers(api, "sale.rectify"), error: null };
  } catch (error) {
    return { refused: error };
  }
}

export function reopenApprovalWindow(
  open: Partial<ReopenApproval> | undefined,
  busy = false,
  confirm: (approver: OverrideConfirmDetail) => void,
  cancel: () => void,
  inOrderColumn = false,
) {
  if (open?.approvers === undefined) return nothing;
  return html`<till-supervisor-override-dialog
    data-reopen-approval
    .inOrderColumn=${inOrderColumn}
    .reason=${t("split.action")}
    .authorizers=${open.approvers}
    .error=${open.error}
    .busy=${busy}
    @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
      event.stopPropagation();
      if (!busy) confirm(event.detail);
    }}
    @override-cancel=${(event: Event) => {
      event.stopPropagation();
      cancel();
    }}
  ></till-supervisor-override-dialog>`;
}
