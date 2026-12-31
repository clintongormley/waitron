import { css, LitElement, html, nothing, type PropertyValues } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { customElement, property, state } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import { baseStyles, moneyPlus, refundFooter, formMessage, formMessageStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { BillRefundView } from "../api/payments-api.js";
import { definitelyRefused } from "../state/write-answer.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { codeMessage } from "../i18n/codes.js";
import { refundLookup } from "@waitron/ui/src/bill-money/refund-outcome.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { leavingSheet } from "./leaving-sheet.js";
import {
  leaveApproval,
  approvalStep,
  approvalStepStyles,
  type ApprovalAsked,
} from "./approval-step.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import { pendingPaymentStyles } from "./bill-pay-dialog-styles.js";
import { pendingCheck } from "./payment-taken.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import { billRefundSheetTitleStyles } from "./bill-refund-dialog.js";
import { trackDialog } from "./track-dialog.js";

type WaitingRefund = Pick<
  BillRefundView,
  | "id"
  | "boxTime"
  | "appliedAmount"
  | "tipAmount"
  | "provider"
  | "lastLookupAnswer"
  | "lastLookupAt"
>;

@customElement("till-refund-waiting")
export class TillRefundWaiting extends LitElement {
  static override styles = [
    baseStyles,
    billRefundSheetTitleStyles,
    pendingPaymentStyles,
    approvalStepStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }
      .history {
        padding: 0 var(--wt-space-2) var(--wt-space-2);
      }
      .history > .answer {
        margin-inline-start: calc(var(--history-inset) - var(--wt-space-2));
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .history .ask-actions {
        margin: var(--wt-space-2) 0 0;
      }
      .ask-actions > wt-button {
        flex-grow: 1;
      }
      p {
        margin: 0;
      }
      p + p {
        margin-block-start: var(--wt-space-3);
      }
    `,
  ];
  @property({ attribute: false }) refund!: WaitingRefund;
  @property({ attribute: false }) approval: ApprovalAsked | null = null;
  @property({ attribute: false }) availableAt = 0;
  @property({ attribute: false }) inHistory = false;
  @property({ attribute: false }) mayKeep = false;
  private deadline = 0;
  private timer?: ReturnType<typeof setTimeout>;
  override disconnectedCallback() {
    clearTimeout(this.timer);
    super.disconnectedCallback();
  }
  @property({ attribute: false }) allowCount = true;
  @property({ attribute: false }) askApproval?: () => Promise<ApprovalAsked>;
  @property({ attribute: false }) timeZone?: string;
  @property({ attribute: false }) check!: (id: string) => Promise<void>;
  @property({ attribute: false }) count!: (
    id: string,
    proof?: OverrideConfirmDetail,
  ) => Promise<void>;
  @state() private busy = false;
  @state() private step: "confirm" | "approval" | null = null;
  @state() private checks = 0;
  @state() private error = "";

  @state() private refused: ApproverRefusal | null = null;
  private lastResult?: WaitingRefund;
  private get canCount() {
    const answer = this.lastResult?.lastLookupAnswer;
    return !!this.lastResult && this.allowCount && answer !== "pending" && answer !== "ambiguous";
  }
  override willUpdate(changed: PropertyValues<this>) {
    const prior = changed.get("refund");
    if (this.lastResult?.id !== this.refund.id) this.lastResult = undefined;
    if (this.refund.lastLookupAnswer !== null) this.lastResult = this.refund;
    if (changed.has("refund") || changed.has("availableAt")) {
      const { boxTime } = this.refund;
      this.deadline =
        performance.now() + this.availableAt - (boxTime ? Date.parse(boxTime) : Date.now());
    }
    if (prior && prior.id !== this.refund.id) {
      this.step = null;
      this.checks = 0;
      this.error = "";
      this.refused = null;
    }
    if (!this.canCount) this.step = null;
  }
  private close() {
    if (this.busy) return;
    this.step = null;
    this.refused = null;
    this.error = "";
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".ask-actions wt-button:last-child")?.focus(),
    );
  }
  private async submit(action: "check" | "count", proof?: OverrideConfirmDetail) {
    if (this.busy) return;

    const { id } = this.refund;
    this.busy = true;
    this.error = "";
    try {
      if (action === "count" && !proof && (this.askApproval || this.approval)) {
        const approval = this.askApproval ? await this.askApproval() : this.approval;
        if (id !== this.refund.id || !this.canCount) return;
        this.approval = approval;
        this.step = "approval";
        return;
      }
      const parent = this.parentElement;
      const root = this.getRootNode() as ShadowRoot;
      if (action === "check") {
        await this.check(id);
        if (id === this.refund.id) this.checks++;
      } else {
        await this.count(id, proof);
        if (!this.inHistory) parent?.querySelector<HTMLElement>("[data-view-payments]")?.focus();
        this.step = null;
      }
      if (this.inHistory && !this.isConnected) {
        const row = root.querySelector<HTMLElement>(`[data-refund-id="${CSS.escape(id)}"]`);
        const target = row?.querySelector<HTMLElement>("[data-refund-state]") ?? row;
        if (target) {
          target.tabIndex = -1;
          target.addEventListener("blur", () => target.removeAttribute("tabindex"), { once: true });
          target.focus();
        }
      }
    } catch (error) {
      if (id !== this.refund.id) return;
      const refusal = approverRefusal(error, proof?.personId ?? "");
      if (proof && APPROVER_REFUSALS.has(refusal.code)) this.refused = refusal;
      else {
        this.step = null;
        this.error =
          action === "count" && this.askApproval && !proof
            ? t("bill_refund.approvers_failed")
            : definitelyRefused(error)
              ? codeMessage(refusal.code)
              : t(action === "check" ? "deferred_close.unanswered" : "adjust.unconfirmed_unread");
      }
    } finally {
      this.busy = false;
    }
  }

  override render() {
    clearTimeout(this.timer);
    const remaining = this.deadline - performance.now();
    if (remaining > 0) {
      this.timer = setTimeout(() => this.requestUpdate(), remaining);
      return nothing;
    }
    const { answer, title, when } = this.lastResult
      ? refundLookup(this.lastResult, this.checks > 0, currentLocale(), this.timeZone)
      : { answer: null, title: t("server.cover.checking"), when: "" };
    const canCount = this.canCount;
    return html`<div class=${this.inHistory ? "history" : "tone"} role="status">
        ${
          this.inHistory
            ? keyed(this.checks, html`<div class="answer">${title}<br />${when}</div>`)
            : html`
                <div class="tone-title">${title}</div>
                <div class="tone-body">
                  ${answer === "none" ? t("refund_waiting.late") : nothing}
                  ${answer === "unreachable" ? t("refund_waiting.possible") : nothing} ${when}
                </div>
              `
        }
        ${this.step === null ? formMessage(this.error) : nothing}
        <div class="ask-actions">
          ${pendingCheck(() => this.submit("check"), this.busy, undefined, "refund-check")}
          ${
            canCount
              ? html`<wt-button
                  variant="secondary"
                  ${ignoreEarlyPress()}
                  .disabled=${this.busy}
                  @click=${() => {
                    if (!this.busy) {
                      this.step = "confirm";
                      this.error = "";
                      this.refused = null;
                    }
                  }}
                  >${t("refund_waiting.count")}</wt-button
                >`
              : nothing
          }
        </div>
      </div>
      ${leavingSheet(canCount && this.step ? this.window() : nothing)}`;
  }

  private window() {
    const amount = formatMoney(
      moneyPlus(this.refund.appliedAmount, this.refund.tipAmount),
      currentLocale(),
    );
    const approval = this.step === "approval" ? this.approval : null;
    const heading = approval
      ? t("give_back.approval_title")
      : fill(t("refund_waiting.title"), { amount });
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      form-layout
      open
      ?focus-sheet=${!approval}
      .busy=${this.busy}
      .ariaLabel=${heading}
      .closeLabel=${t("bill_refund.close")}
      @wt-step-sheet-dismiss=${(e: CustomEvent) => leaveApproval(this.renderRoot, e.detail.reason, () => this.close())}
      @override-cancel=${this.close}
      @override-confirm=${(e: CustomEvent<OverrideConfirmDetail>) => {
        e.stopPropagation();
        void this.submit("count", e.detail);
      }}
    >
      <h2 class="sheet-title" slot="heading">${heading}</h2>
      ${
        approval
          ? approvalStep({
              approval: { ...approval, error: this.refused },
              what: fill(t("refund_waiting.approval"), { amount }),
              busy: this.busy,
            })
          : html` <p>
                ${fill(t(this.mayKeep ? "refund_waiting.again" : "refund_waiting.again_only"), { amount })}
              </p>
              <p>${fill(t("refund_waiting.twice"), { amount })}</p>
              ${refundFooter(
                html`<wt-form-actions .error=${this.error}>
                  <wt-button
                    slot="cancel"
                    variant="secondary"
                    .disabled=${this.busy}
                    @click=${this.close}
                    >${t("action.cancel")}</wt-button
                  >
                  <wt-button
                    variant="primary"
                    ${ignoreEarlyPress()}
                    .loading=${this.busy}
                    @click=${() => this.submit("count")}
                    >${t("refund_waiting.count")}</wt-button
                  >
                </wt-form-actions>`,
              )}`
      }
    </wt-step-sheet>`;
  }
}
