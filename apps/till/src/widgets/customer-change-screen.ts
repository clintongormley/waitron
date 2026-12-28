import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import {
  baseStyles,
  draftScopeFor,
  formMessage,
  formMessageStyles,
  saveActionState,
} from "@waitron/ui";
import type { DraftScope, LeaveReason, WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import "./supervisor-override-dialog.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import {
  invoiceRecipientFieldsStyles,
  type WtInvoiceRecipientFields,
} from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { invoiceRecipientLabels } from "@waitron/ui/src/components/invoice-recipient-labels.js";
import { invoiceFormLayoutStyles, invoiceFormMessage } from "./invoice-form-layout.js";
import { chosenDelivery, correctiveError, correctiveLine } from "./corrective-choice.js";
import { APPROVER_OR_RIGHT_REFUSALS, readApprovers } from "./give-back-steps.js";
import { trackDialog } from "./track-dialog.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import { sameCustomer } from "@waitron/country-packs";
import type { CustomerChange } from "../state/customer-change.js";
import { customerChangeRefusal } from "../state/customer-change-words.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "../state/draft-sync.js";
import { definitelyRefused } from "../state/write-answer.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { CustomerChangeApi, CustomerChangeOutcome } from "../api/customer-change-api.js";
import type { WaitingChange } from "../api/full-invoice-reissue-api.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { TillApi } from "../api/client.js";
import type { CorrectiveDelivery } from "../api/give-back-types.js";

/**
 * Change customer: the waiting or latest customer in the invoice details
 * block, the line saying what a press issues (left out on a reopened bill), and the press. Sends
 * `customer-change-done` with the box's answer and `customer-change-cancel` when left.
 */
@customElement("till-customer-change-screen")
export class TillCustomerChangeScreen extends LitElement {
  static override styles = [
    baseStyles,
    dockedPayPanelStyles,
    formMessageStyles,
    invoiceRecipientFieldsStyles,
    invoiceFormLayoutStyles,
    css`
      .invoice-body {
        display: grid;
        gap: var(--wt-space-3);
      }
      [data-customer-change-line] {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) change!: CustomerChange;
  @property({ attribute: false }) api!: Pick<CustomerChangeApi, "changeCustomer"> &
    Pick<TillApi, "listApprovers">;
  @property({ attribute: false }) lookupAddress?: WtInvoiceRecipientFields["lookupAddress"];
  /** Back's words: the invoice the screen returns to. */
  @property({ attribute: false }) backLabel = "";
  @property({ attribute: false }) billName = "";
  /** The order column's start on a wide till, for a bill on screen; 0 covers the whole till. */
  @property({ attribute: false }) panelInset = 0;
  @property({ attribute: false }) overPay = false;
  @state() private active = true;
  @state() private sending = false;
  /** A press's refusal, shown under `refusalField` when that field is drawn, else at the bottom. */
  @state() private refusal = "";
  @state() private refusalField = "";
  /** The box refused to move this invoice; while that refusal stands nothing promises a move. */
  @state() private moveRefused = false;
  /** A refusal of the way chosen for the document a press sends, shown under its line. */
  @state() private wayRefusal: { code: string; field: string } | null = null;
  /** Who may approve, while the PIN step is open. */
  @state() private approvers: StaffMember[] | null = null;
  @state() private pinError: ApproverRefusal | null = null;
  /** The way staff chose, counted as unsaved with the fields it stands under. */
  #wayScope?: DraftScope<CorrectiveDelivery | null>;
  readonly #confirmButton = () =>
    this.shadowRoot!.querySelector<HTMLElement>("[data-customer-change-confirm]");

  /** Back waits out a press: its answer may have filed the change. */
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.sending) return false;
    const leave = this.#fields()?.beforeLeave;
    return leave === undefined || (await leave(reason));
  };

  #dialog(): WtDialog {
    return this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  }

  #fields(): WtInvoiceRecipientFields | null {
    return this.renderRoot.querySelector("wt-invoice-recipient-fields");
  }

  protected override async getUpdateComplete(): Promise<boolean> {
    const result = await super.getUpdateComplete();
    await this.#fields()?.updateComplete;
    return result;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("change")) return;
    const read = this.change.view.refusal;
    this.refusal = read === undefined ? "" : customerChangeRefusal(read).message;
    this.refusalField = "";
  }

  override async firstUpdated(): Promise<void> {
    await this.#dialog().updateComplete;
    const fields = this.#fields()!;
    await fields.updateComplete;
    if (this.isConnected && this.active) this.#countWay(fields);
    fields.focusTaxId();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#releaseWay();
    super.disconnectedCallback();
  }

  /** The way as a press would send it: choosing the default again is no change. */
  #way(chosen: CorrectiveDelivery | null): string {
    const typed = this.#typed();
    const kept = this.change.kept(chosen, typed);
    return JSON.stringify(chosenDelivery(this.change.choice(typed), kept) ?? null);
  }

  #countWay(fields: WtInvoiceRecipientFields): void {
    const { scope } = draftScopeFor<CorrectiveDelivery | null>(this, {
      id: this,
      parent: fields,
      current: () => this.change.chosen,
      snapshot: (value) => value,
      equal: (a, b) => this.#way(a) === this.#way(b),
      restore: (value) => {
        this.change.chosen = value;
        this.requestUpdate();
      },
    });
    scope.commit(this.change.chosen);
    this.#wayScope = scope;
  }

  #releaseWay(): void {
    this.#wayScope?.dispose();
    this.#wayScope = undefined;
  }

  #typed() {
    return this.#fields()?.identifier ?? this.change.shown;
  }

  /** The line saying what a press issues. */
  #line(moves: boolean): string {
    if (!moves) return t("customer_change.same");
    const typed = this.#typed();
    const latest = this.change.view.customer;
    const same = typed !== null && latest !== null && sameCustomer(latest, typed);
    return fill(t(same ? "customer_change.reissue" : "customer_change.other"), {
      old: this.change.oldName,
    });
  }

  async #press(): Promise<void> {
    if (!this.isConnected || !this.active || this.sending) return;
    const fields = this.#fields()!;
    if (!fields.changed) return;
    const details = fields.check();
    this.requestUpdate();
    if (details === undefined) return;
    this.sending = true;
    this.refusal = "";
    this.refusalField = "";
    this.moveRefused = false;
    this.wayRefusal = null;
    let outcome: CustomerChangeOutcome | WaitingChange;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      outcome = await this.change.send(this.api, details.recipient, { signal: limit.signal });
    } catch (error) {
      await this.#refused(error);
      return;
    } finally {
      limit.done();
      this.sending = false;
    }
    this.change.override = null;
    this.approvers = null;
    if (!this.isConnected || !this.active) return;
    this.active = false;
    fields.close();
    this.#releaseWay();
    this.#dialog().closeAfter("saved");
    this.dispatchEvent(
      new CustomEvent<CustomerChangeOutcome | WaitingChange>("customer-change-done", {
        detail: outcome,
        bubbles: true,
        composed: true,
      }),
    );
  }

  async #refused(error: unknown): Promise<void> {
    const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
    const approver = this.change.override?.personId;
    if (approver !== undefined && APPROVER_OR_RIGHT_REFUSALS.has(code as string)) {
      this.pinError = approverRefusal(error, approver);
      return;
    }
    this.change.override = null;
    this.approvers = null;
    if (!definitelyRefused(error)) {
      this.refusal = t("bill_pay.invoice_unanswered");
      this.refusalField = "";
      return;
    }
    if (approver === undefined && code === "authorization.not_permitted") {
      try {
        this.approvers = await readApprovers(this.api, "sale.rectify");
        this.pinError = null;
        return;
      } catch (readError) {
        error = readError;
      }
    }
    if (
      typeof code === "string" &&
      typeof field === "string" &&
      field.startsWith("correctiveDelivery")
    ) {
      this.wayRefusal = { code, field };
      return;
    }
    ({ message: this.refusal, field: this.refusalField } = customerChangeRefusal(error));
    this.moveRefused = code === "sale.reissue_not_admitted";
  }

  #approved(event: CustomEvent<OverrideConfirmDetail>): void {
    event.stopPropagation();
    if (this.approvers === null || this.sending) return;
    this.change.override = { personId: event.detail.personId, pin: event.detail.pin };
    this.pinError = null;
    void this.#press();
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#fields()?.close();
    this.#releaseWay();
    this.dispatchEvent(
      new CustomEvent("customer-change-cancel", { bubbles: true, composed: true }),
    );
  }

  #choose(delivery: CorrectiveDelivery): void {
    this.change.chosen = delivery;
    this.wayRefusal = null;
    this.#wayScope?.changed();
    this.requestUpdate();
  }

  override render() {
    const fields = this.#fields();
    const failed = fields?.failed === true;
    const action = saveActionState(fields === null ? undefined : { isDirty: () => fields.changed });
    const typed = this.#typed();
    const moves = this.change.moves(typed);
    const choice = this.change.choice(typed);
    const chosen = this.change.kept(this.change.chosen, typed);
    const heading = t("customer_change.title");
    const { reopened } = this.change.view;
    const dockedPay = this.overPay && this.panelInset > 0;
    return html`<wt-dialog
      ${trackDialog()}
      full-screen
      ?data-pay-docked=${dockedPay}
      .panelInset=${this.panelInset}
      style=${styleMap({ "--wt-dialog-scrim": dockedPay ? "transparent" : undefined })}
      .open=${this.active}
      .ariaLabel=${heading}
      .beforeClose=${this.#beforeClose}
      @wt-back=${() => void this.#dialog().requestClose("navigation")}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <wt-full-screen-panel .bodyLabel=${heading}>
        <wt-top-bar
          slot="header"
          .heading=${heading}
          .backLabel=${this.backLabel || t("action.back")}
          .subtitle=${this.billName}
        ></wt-top-bar>
        <div class="invoice-body">
          <wt-invoice-recipient-fields
            .labels=${invoiceRecipientLabels(t, t)}
            .locale=${currentLocale()}
            .recipient=${this.change.shown}
            .refusal=${this.refusal}
            .refusalField=${this.refusalField}
            .lookupAddress=${this.lookupAddress}
            .submitButton=${this.#confirmButton}
            @wt-invoice-recipient-change=${(event: Event) => {
              event.stopPropagation();
              this.requestUpdate();
            }}
            @wt-invoice-recipient-edit=${(event: Event) => {
              event.stopPropagation();
              this.refusal = this.refusalField = "";
            }}
          ></wt-invoice-recipient-fields>
          ${
            moves && this.moveRefused
              ? nothing
              : html`${reopened ? nothing : html`<p data-customer-change-line>${this.#line(moves)}</p>`}
                ${correctiveLine(
                  choice,
                  chosen,
                  this.change.memory,
                  correctiveError(choice, chosen, this.wayRefusal),
                  (delivery) => this.#choose(delivery),
                  moves ? "invoice" : "corrective",
                )}`
          }
        </div>
        <section slot="footer">
          <wt-foot-button-bar>
            ${formMessage(invoiceFormMessage(fields, this.refusal, this.refusalField))}
            <wt-button
              data-customer-change-confirm
              variant=${action.variant}
              ?disabled=${action.unchanged || failed}
              ?loading=${this.sending}
              @click=${() => void this.#press()}
              >${reopened ? heading : t(moves ? "customer_change.confirm_other" : "customer_change.confirm_same")}</wt-button
            >
          </wt-foot-button-bar>
        </section>
      </wt-full-screen-panel>
      ${
        this.approvers === null
          ? nothing
          : html`<till-supervisor-override-dialog
              .authorizers=${this.approvers}
              .error=${this.pinError}
              .reason=${heading}
              .inOrderColumn=${this.panelInset > 0}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                if (this.sending) return;
                this.approvers = null;
                this.change.override = null;
              }}
              @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) =>
                this.#approved(event)}
            ></till-supervisor-override-dialog>`
      }
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-customer-change-screen": TillCustomerChangeScreen;
  }
}
