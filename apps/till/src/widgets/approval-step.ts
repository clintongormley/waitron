import { html, nothing, type TemplateResult } from "lit";
import type { WtStepSheet } from "@waitron/ui";
import type { StaffMember } from "../api/device-session-api.js";
import type { LeaveReason } from "@waitron/ui";
import type {
  ApproverRefusal,
  TillSupervisorOverrideDialog,
} from "./supervisor-override-dialog.js";
import "./supervisor-override-dialog.js";

/** Someone else's approval a sheet asks for as one of its steps. */
export interface ApprovalAsked {
  authorizers: StaffMember[];
  error: ApproverRefusal | null;
  /** Why the approval is needed, under what is being approved. */
  reason?: string;
}

/** A side panel leaving its rows less than this cannot show Who approves above the stuck buttons,
 * so the step rises from the bottom instead. */
const PANEL_ROWS_MIN_PX = 240;

/** What is being approved, as one muted line, then Who approves, the PIN and the buttons. The host
 * listens for `override-confirm` and `override-cancel`. */
export function approvalStep(approval: ApprovalAsked, what: string, busy: boolean): TemplateResult {
  return html`${what === "" ? nothing : html`<p data-sheet-message data-approval-what>${what}</p>`}
    <till-supervisor-override-dialog
      step
      data-sheet-start
      data-sheet-keep
      .authorizers=${approval.authorizers}
      .error=${approval.error}
      .reason=${approval.reason}
      .busy=${busy}
    ></till-supervisor-override-dialog>`;
}

/** Asks about typed digits on the step drawn in `root`, if any, before `proceed`. */
export function leaveApproval(root: ParentNode, reason: LeaveReason, proceed: () => void): void {
  const step = root.querySelector<TillSupervisorOverrideDialog>("till-supervisor-override-dialog");
  if (step === null) proceed();
  else step.requestLeave(reason, proceed);
}

/** Whether `sheet`, drawn as a side panel, leaves the step too little room. */
export function panelTooShort(sheet: WtStepSheet | null): boolean {
  if (sheet === null || !sheet.hasAttribute("data-sheet-panel")) return false;
  const rows = sheet.shadowRoot?.querySelector<HTMLElement>(".rows");
  return rows !== null && rows !== undefined && rows.clientHeight < PANEL_ROWS_MIN_PX;
}
