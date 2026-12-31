import { firstReadNotice } from "./first-read-notice.js";
import {
  css,
  html,
  nothing,
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
  unsafeCSS,
} from "lit";
import type { WtStepSheet, WtStepSheetDismissReason } from "@waitron/ui";
import type { StaffMember } from "../api/device-session-api.js";
import type {
  ApproverRefusal,
  TillSupervisorOverrideDialog,
} from "./supervisor-override-dialog.js";
import "./supervisor-override-dialog.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";

/** Someone else's approval a sheet asks for as one of its steps. */
export interface ApprovalAsked {
  authorizers: StaffMember[];
  initialPersonId?: string;
  error: ApproverRefusal | null;
  /** Why the approval is needed, under what is being approved. */
  reason?: string;
}

/** A side panel whose height cap leaves its rows less than this cannot show Who approves above the
 * stuck buttons, so the step rises from the bottom instead. */
const PANEL_ROWS_MIN_PX = 240;

export interface ApprovalStepView {
  approval: ApprovalAsked;
  /** What is being approved; empty draws no line. */
  what: string;
  busy: boolean;
}

export function approvalOrRetry(
  approval: ApprovalAsked | null,
  what: string,
  busy: boolean,
  retry?: () => Promise<void>,
) {
  if (approval) return approvalStep({ approval, what, busy });
  return retry
    ? html`<div data-sheet-message>${firstReadNotice("box-unreachable", retry, true, busy)}</div>`
    : null;
}

/** What is being approved, as one muted line, then Who approves, the PIN and the buttons. The host
 * listens for `override-confirm` and `override-cancel`. */
export function approvalStep({ approval, what, busy }: ApprovalStepView): TemplateResult {
  return html`${what === "" ? nothing : html`<p data-sheet-message class="fact" data-approval-what>${what}</p>`}
    <till-supervisor-override-dialog
      step
      data-sheet-start
      data-sheet-keep
      .authorizers=${approval.authorizers}
      .initialPersonId=${approval.initialPersonId}
      .error=${approval.error}
      .reason=${approval.reason}
      .busy=${busy}
    ></till-supervisor-override-dialog>`;
}

/** For the sheets drawing `approvalStep`: the step's buttons stick to the foot of the sheet's rows,
 * so the rows' own end padding would leave the keys showing below them. */
export const approvalStepStyles = css`
  wt-step-sheet:has(> till-supervisor-override-dialog[step])::part(rows) {
    padding-block-end: 0;
  }

  /* Not on a sideways phone, where it would push Who approves under the stuck buttons. */
  [data-approval-what] {
    margin-block-end: var(--wt-space-2);
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    [data-approval-what] {
      margin-block-end: 0;
    }
  }
`;

/** Asks about typed digits on the step drawn in `root`, if any, before `proceed`. */
export function leaveApproval(
  root: ParentNode,
  reason: WtStepSheetDismissReason,
  proceed: () => void,
): void {
  const step = root.querySelector<TillSupervisorOverrideDialog>("till-supervisor-override-dialog");
  if (step === null) proceed();
  else
    step.requestLeave(
      reason === "swipe" ? "backdrop" : reason === "close" ? "cancel" : reason,
      proceed,
    );
}

/** Whether `sheet`, drawn as a side panel, leaves the step too little room. The room is what the
 * panel's height cap leaves its rows, not their height now, which a short step keeps low. */
function panelTooShort(sheet: WtStepSheet | null): boolean {
  if (sheet === null || !sheet.hasAttribute("data-sheet-panel")) return false;
  const panel = sheet.shadowRoot?.querySelector<HTMLElement>(".sheet");
  const rows = panel?.querySelector<HTMLElement>(".rows");
  if (panel === null || panel === undefined || rows === null || rows === undefined) return false;
  const cap = parseFloat(getComputedStyle(panel).maxHeight);
  return cap - (panel.offsetHeight - rows.clientHeight) < PANEL_ROWS_MIN_PX;
}

/** Where a sheet's `wt-step-sheet` draws the approval step: beside its anchor, or rising from the
 * bottom where that side panel leaves the step too little room. It decides again when the window
 * resizes, so a step opened on one screen shape suits the next. */
export class ApprovalPlacement implements ReactiveController {
  readonly #host: ReactiveControllerHost & HTMLElement;
  readonly #asked: () => boolean;
  #rises = false;
  #placing: Promise<void> = Promise.resolve();

  /** `asked` says whether the host draws the approval step now. */
  constructor(host: ReactiveControllerHost & HTMLElement, asked: () => boolean) {
    this.#host = host;
    this.#asked = asked;
    host.addController(this);
  }

  /** The anchor to hand `wt-step-sheet`: none while the step rises from the bottom. */
  anchor(anchor: Element | null): Element | null {
    return this.#rises ? null : anchor;
  }

  hostConnected(): void {
    window.addEventListener("resize", this.#resized);
  }

  hostDisconnected(): void {
    window.removeEventListener("resize", this.#resized);
  }

  hostUpdate(): void {
    if (!this.#asked()) this.#rises = false;
  }

  hostUpdated(): void {
    if (!this.#asked() || this.#rises) return;
    // The side panel is placed over the frames after the step is drawn.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (this.#asked() && panelTooShort(this.#sheet())) void this.#rise(true);
      }),
    );
  }

  readonly #resized = (): void => {
    this.#placing = this.#placing.then(async () => {
      if (!this.#asked()) return;
      if (this.#rises) await this.#rise(false);
      else this.#sheet()?.reposition();
      if (this.#asked() && panelTooShort(this.#sheet())) await this.#rise(true);
    });
  };

  async #rise(rises: boolean): Promise<void> {
    this.#rises = rises;
    this.#host.requestUpdate();
    await this.#host.updateComplete;
    this.#sheet()?.reposition();
  }

  #sheet(): WtStepSheet | null {
    return this.#host.shadowRoot?.querySelector("wt-step-sheet") ?? null;
  }
}
