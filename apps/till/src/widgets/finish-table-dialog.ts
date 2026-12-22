import type { FinishingTable } from "../state/bill-windows.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { reasonPicker, voidReasons } from "./reason-picker.js";
import { fieldLoading, firstReadNoticeStyles } from "./first-read-notice.js";
import type { FailedReadView } from "../state/first-read.js";
import { addDecimal, compareDecimal, decimal, formatMoney } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  fieldFeedbackStyles,
  focusFirstInvalid,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { FinishCancellation, UnservedDish } from "../api/finish-table-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dishQuantityText, quantityText } from "./dish-format.js";
import { asksPreparation, dishAnswers } from "../state/cancel-answers.js";
import { billLabel, billLabelInText } from "../state/bill-state.js";
import type { PartyBill } from "../api/floor-api.js";
import type { StringKey } from "../i18n/strings.js";
import { answerAmount } from "./cancel-sheet.js";
import { sentChangeQuestion } from "./sent-change-step.js";
import "./fired-ago.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { footLine } from "./recovery-refusal.js";
import { trackDialog } from "./track-dialog.js";

type Choice = { lineId: string; preparationStarted: boolean | null; refund: boolean };
type Draft = { choices: Choice[]; reasonId: string; note: string };
export interface FinishTableChoice {
  cancellations: FinishCancellation[];
}

@customElement("till-finish-table-dialog")
export class TillFinishTableDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    fieldFeedbackStyles,
    css`
      .body,
      .dish {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      .body {
        padding: var(--wt-space-4);
      }
      .dish {
        border-bottom: 1px solid var(--wt-color-border);
        padding-bottom: var(--wt-space-3);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .bill,
      [data-preparation],
      [data-removal] {
        color: var(--wt-color-text-muted);
      }
      [data-preparation],
      [data-removal] {
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      .name {
        font-size: calc((var(--wt-font-size-md) + 3 * var(--wt-font-size-lg)) / 4);
        font-weight: var(--wt-font-weight-bold);
      }
      [role="group"] {
        display: grid;
        gap: var(--wt-space-2);
      }
      [data-started] till-fired-ago {
        text-transform: lowercase;
      }
      .amount,
      wt-choice-tile::part(hint) {
        color: var(--wt-color-text);
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
      .amount {
        float: inline-end;
        margin-inline-start: var(--wt-space-3);
        margin-inline-end: calc(var(--wt-space-6) + var(--wt-space-4) - var(--wt-field-line-width));
      }
    `,
  ];
  @property({ attribute: false }) panelInset = 0;
  @property({ attribute: false }) dishes: FinishingTable["dishes"] = [];
  @property({ attribute: false }) refunds: Record<string, string> = {};
  /** Each free item holding a share of the price paid, by line id, with the paid dishes of its bill
   * it comes back with: it comes back only when every linked dish comes off and the list is nonempty. */
  @property({ attribute: false }) freeItems: Record<string, string[]> = {};
  @property({ type: Boolean }) allowKeepCharge = false;
  @property({ attribute: false }) bills: readonly PartyBill[] = [];
  @property({ type: Boolean }) refundAtTill = false;
  @property({ attribute: false }) reasons: AdjustmentReason[] | null = null;
  @property() defaultReasonId = "";
  readonly #loadingReasons = () =>
    this.reasonsLoading && this.reasons === null && !this.reasonsFailure;
  readonly #reasonRead = new FirstListRead(this, this.#loadingReasons, { locale: currentLocale });
  @property({ attribute: false }) reasonsFailure?: FailedReadView;
  @property({ attribute: false }) retryReasons?: () => Promise<void>;
  @property({ type: Boolean }) reasonsLoading = false;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) confirmationLocked = false;
  @property({ type: Boolean }) collectPending = false;
  @property() refusal = "";
  @property({ attribute: false }) refusalField: "reason" | "note" | null = null;
  @state() private refusalCleared = false;
  @state() private draft: Draft = { choices: [], reasonId: "", note: "" };
  @state() private attempted = false;
  @state() private active = true;
  @state() private sending = false;
  @state() private sentCollect = false;
  #key?: string;
  #baseline?: Draft;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.#busy() &&
    (this.#leave === undefined ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }
  #busy(): boolean {
    return this.busy || this.sending;
  }
  #collecting(): boolean {
    return this.#busy() && (this.sending ? this.sentCollect : this.collectPending);
  }
  #currentKey(): string {
    return JSON.stringify([this.dishes, this.refunds, this.freeItems]);
  }
  /** A paid dish whose own refund is €0.00 can still bring back a free item that gives money back. */
  #canRefund(dish: UnservedDish): boolean {
    const above = (lineId: string) =>
      compareDecimal(decimal(this.refunds[lineId] ?? "0"), decimal("0")) > 0;
    if (this.#isFree(dish.lineId)) return false;
    return (
      above(dish.lineId) ||
      (this.refunds[dish.lineId] !== undefined &&
        Object.entries(this.freeItems).some(
          ([free, paid]) => paid.includes(dish.lineId) && above(free),
        ))
    );
  }
  #isFree(lineId: string): boolean {
    return Object.hasOwn(this.freeItems, lineId);
  }
  /** Whether the cancel of `choice`'s dish gives money back. */
  #refunding(choice: Choice): boolean {
    if (!this.#isFree(choice.lineId)) return choice.refund;
    const paid = this.freeItems[choice.lineId]!;
    return (
      paid.length > 0 &&
      paid.every(
        (lineId) => this.draft.choices.find((other) => other.lineId === lineId)?.refund === true,
      )
    );
  }
  #reasons(): AdjustmentReason[] {
    return voidReasons(this.reasons);
  }
  #reason(): AdjustmentReason | undefined {
    return this.#reasons().find((reason) => reason.id === this.draft.reasonId);
  }
  #noteInvalid(): boolean {
    return this.#reason()?.noteRequired === true && this.draft.note.trim() === "";
  }
  #valid(): boolean {
    return (
      this.dishes.length > 0 &&
      this.draft.choices.every((choice) => choice.preparationStarted !== null) &&
      this.#reason() !== undefined &&
      !this.#noteInvalid()
    );
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal") || changed.has("refusalField")) this.refusalCleared = false;
    if ((changed.has("busy") && !this.busy) || changed.has("refusal")) this.sending = false;
    const key = this.#currentKey();
    if (key !== this.#key) {
      this.#key = key;
      this.draft = {
        choices: this.dishes.map((dish) => {
          const knownStarted = dish.context.stage === "started";
          const started =
            asksPreparation(dish.context) ||
            (this.#canRefund(dish) && (knownStarted || this.allowKeepCharge))
              ? null
              : knownStarted;
          return {
            lineId: dish.lineId,
            preparationStarted: started,
            refund: started === false && this.#canRefund(dish),
          };
        }),
        reasonId: this.#reasons().some((reason) => reason.id === this.defaultReasonId)
          ? this.defaultReasonId
          : "",
        note: "",
      };
      this.#baseline = structuredClone(this.draft);
      this.attempted = false;
      this.sending = false;
      this.#scope?.commit(this.#baseline);
    }
    if (changed.has("reasons") && this.draft.reasonId !== "" && this.#reason() === undefined) {
      const untouched = this.draft.reasonId === this.#baseline?.reasonId;
      this.draft = { ...this.draft, reasonId: "", note: "" };
      if (untouched) {
        this.#baseline = { ...this.#baseline!, reasonId: "" };
        this.#scope?.commit(this.#baseline);
      } else this.#scope?.changed();
    }
    if (
      (changed.has("reasons") || changed.has("defaultReasonId")) &&
      this.draft.reasonId === "" &&
      this.#baseline?.reasonId === "" &&
      this.#reasons().some((reason) => reason.id === this.defaultReasonId)
    ) {
      this.draft = { ...this.draft, reasonId: this.defaultReasonId };
      this.#baseline = { ...this.#baseline, reasonId: this.defaultReasonId };
      this.#scope?.commit(this.#baseline);
    }
    if (this.isConnected && this.active && !this.#scope) {
      const { scope, coordinator } = draftScopeFor<Draft>(this, {
        id: this,
        current: () => this.draft,
        snapshot: (draft) => structuredClone(draft),
        equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
        restore: (draft) => {
          this.draft = structuredClone(draft);
        },
      });
      this.#scope = scope;
      this.#leave = coordinator;
      scope.commit(this.#baseline!);
    }
  }
  override updated(changed: PropertyValues<this>): void {
    if (
      this.active &&
      !this.#busy() &&
      (changed.has("refusal") || changed.has("refusalField")) &&
      this.refusalField !== null
    )
      void focusFirstInvalid(this.renderRoot);
  }

  #set(change: Partial<Draft>): void {
    if (!this.isConnected || !this.active || this.#busy() || this.confirmationLocked) return;
    if (
      (this.refusalField === "reason" && change.reasonId !== undefined) ||
      (this.refusalField === "note" && (change.note !== undefined || change.reasonId !== undefined))
    )
      this.refusalCleared = true;
    this.draft = { ...this.draft, ...change };
    this.#scope?.changed();
  }
  #dish(dish: FinishingTable["dishes"][number], choice: Choice) {
    const asks = asksPreparation(dish.context);
    const started = dish.context.stage === "started";
    const fired = dish.context.components.find((row) => row.firedAt !== null)?.firedAt;
    const canRefund = this.#canRefund(dish);
    const amount = decimal(this.refunds[dish.lineId] ?? "0");
    const tile = (
      key: string,
      preparationStarted: boolean,
      refund: boolean,
      detail?: string | null,
      hint = "",
    ) =>
      html`<wt-choice-tile
        size="row"
        round-check
        data-answer=${key}
        .label=${t(key as StringKey)}
        .hint=${hint}
        .disabled=${this.#busy() || this.confirmationLocked}
        .selected=${choice.preparationStarted === preparationStarted && choice.refund === refund}
        @click=${() =>
          this.#set({
            choices: this.draft.choices.map((row) =>
              row === choice ? { ...row, preparationStarted, refund } : row,
            ),
          })}
        >${detail ? html`<span slot="detail">${t(detail as StringKey)}</span>` : nothing}</wt-choice-tile
      >`;
    const plain = canRefund && !asks && !started && !this.allowKeepCharge;
    return html`<section class="dish" data-dish=${dish.lineId} aria-label=${dish.name}>
      <p class="name">${dishQuantityText(dish.name, dish.quantity, dish.unitName)}</p>
      ${
        plain
          ? html`<p data-removal>
              <span class="amount">${answerAmount(amount, "remove_charge")}</span
              >${t(dish.context.components.some((row) => row.id !== null) ? "cancel.off_bill" : "finish_table.unsent")}
            </p>`
          : html`
              ${started || fired ? html`<p data-preparation ?data-started=${started}>${started ? t("table.sent_started") : nothing}${started && fired ? " · " : nothing}${fired ? html`<till-fired-ago .firedAt=${fired}></till-fired-ago>` : nothing}</p>` : nothing}
              ${
                canRefund
                  ? html`<div role="group" aria-label=${asks ? t("table.change_ask") : dish.name}>
                      ${dishAnswers(asks, started, false, amount).map((answer) => tile(answer.words, answer.preparationStarted!, answer.outcome === "remove_charge", answer.does, answerAmount(answer.amount, answer.outcome)))}
                      ${this.allowKeepCharge && !started ? tile("cancel.paid_still_charge", false, false, asks ? "table.sent_not_started" : null) : nothing}
                    </div>`
                  : html`
                      ${asks ? sentChangeQuestion(null, t("table.change_ask"), html`${tile("table.sent_not_started", false, false)}${tile("table.sent_started", true, false)}`, true) : nothing}
                      ${
                        this.#isFree(dish.lineId)
                          ? html`<p>
                              ${this.#refunding(choice) && compareDecimal(amount, decimal("0")) > 0 ? html`<span class="amount">${answerAmount(amount, "remove_charge")}</span>` : nothing}
                              <span data-free
                                >${t(this.#refunding(choice) ? "finish_table.free_refunded" : "finish_table.free_kept")}</span
                              >
                            </p>`
                          : html`<p>
                              ${dish.alreadyRefunded !== undefined ? fill(t("finish_table.already_refunded"), { amount: formatMoney(dish.alreadyRefunded, currentLocale()) }) : t("cancel.paid_still_charge")}
                            </p>`
                      }
                    `
              }
              ${this.attempted && choice.preparationStarted === null ? html`<p class="error" role="alert">${t("finish_table.preparation_required")}</p>` : nothing}
            `
      }
    </section>`;
  }
  #refundTotal(): string {
    return this.draft.choices.reduce(
      (total, choice) =>
        this.#refunding(choice)
          ? addDecimal(total, decimal(this.refunds[choice.lineId] ?? "0"))
          : total,
      decimal("0"),
    );
  }
  async #confirm(): Promise<void> {
    if (!this.isConnected || !this.active || this.#busy() || this.collectPending) return;
    // A click may arrive after the observation changed and before Lit paints the new facts.
    if (this.#currentKey() !== this.#key) {
      this.requestUpdate();
      return;
    }
    this.attempted = true;
    if (this.reasonsLoading || !this.#valid()) {
      await this.updateComplete;
      if (this.isConnected && this.active) await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    this.sending = true;
    this.sentCollect = false;
    this.dispatchEvent(
      new CustomEvent<FinishTableChoice>("finish-table-choice", {
        detail: {
          cancellations: this.dishes.map((dish, index) => {
            const choice = this.draft.choices[index]!;
            return {
              lineId: dish.lineId,
              quantity: dish.quantity,
              expectedBillRevision: dish.billRevision,
              expectedContext: structuredClone(dish.context),
              ...(asksPreparation(dish.context)
                ? { preparationStarted: choice.preparationStarted! }
                : {}),
              ...(this.#refunding(choice) && (this.#isFree(dish.lineId) || this.#canRefund(dish))
                ? { refundHandoff: true }
                : {}),
              reasonId: this.draft.reasonId,
              ...(this.#reason()?.noteRequired ? { note: this.draft.note.trim() } : {}),
            };
          }),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #collectable(): boolean {
    return this.dishes.some((dish) => dish.context.components.some((item) => item.id !== null));
  }
  #collect(): void {
    if (!this.isConnected || !this.active || this.#busy()) return;
    if (this.confirmationLocked && !this.collectPending) return;
    if (this.#currentKey() !== this.#key) {
      this.requestUpdate();
      return;
    }
    this.sending = true;
    this.sentCollect = true;
    this.dispatchEvent(
      new CustomEvent("finish-table-collect", { detail: {}, bubbles: true, composed: true }),
    );
  }
  #close(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(
      new CustomEvent("finish-table-close", { detail: {}, bubbles: true, composed: true }),
    );
  }
  override render() {
    const heading = (rows: UnservedDish[]) => {
      const count = rows.reduce((sum, row) => addDecimal(sum, decimal(row.quantity)), decimal("0"));
      return fill(
        t(
          compareDecimal(count, decimal("1")) === 0
            ? "finish_table.unserved_one"
            : "finish_table.unserved",
        ),
        { n: quantityText(count) },
      );
    };
    const total = this.#refundTotal();
    const serverField = this.refusalCleared ? null : this.refusalField;
    const invalidReason = this.attempted && this.#reason() === undefined;
    const invalidNote = this.attempted && this.#noteInvalid();
    const disabled = this.#busy() || this.reasonsLoading || this.collectPending || !this.#valid();
    const collecting = this.#collecting();
    const cancelling = this.#busy() && !collecting;
    const title = heading(this.dishes);
    const message = serverField === null && !this.refusalCleared ? this.refusal : "";
    const content = html`<wt-full-screen-panel body-label=${title}>
      <section slot="header">
        <wt-top-bar
          data-close
          .heading=${t("table.finish")}
          .subtitle=${title}
          .backLabel=${t("action.back")}
          .backDisabled=${this.#busy()}
          @wt-back=${() => void this.renderRoot.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation")}
        ></wt-top-bar>
      </section>
      <div
        class="body"
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-confirm]"))}
      >
        ${Array.from(new Set(this.dishes.map((dish) => dish.billId)), (id) => {
          const bill = this.bills.find((row) => row.workingOrderId === id);
          const rows = this.dishes.filter((dish) => dish.billId === id);
          const label = bill && billLabel(bill);
          return html`${label ? html`<p class="bill">${fill(t("finish_table.on_bill"), { dishes: heading(rows), billInText: ["es", "ca", "gl"].includes(currentLocale().split("-")[0]!) ? billLabelInText(label) : label })}</p>` : nothing}
          ${rows.map((dish) => this.#dish(dish, this.draft.choices[this.dishes.indexOf(dish)]!))}`;
        })}
        ${this.refundAtTill ? html`<p data-refund-at-till>${t("cancel_item.refund_at_till")}</p>` : nothing}
        ${
          this.#loadingReasons()
            ? fieldLoading(this.#reasonRead.view)
            : reasonPicker({
                reasons: this.reasons,
                reasonsLoading: this.reasonsLoading,
                reasonsFailure: this.reasonsFailure,
                reasonId: this.draft.reasonId,
                note: this.draft.note,
                disabled: this.#busy() || this.confirmationLocked,
                reasonError:
                  serverField === "reason"
                    ? this.refusal
                    : invalidReason
                      ? t("adjust.reason_required")
                      : "",
                noteError:
                  serverField === "note"
                    ? this.refusal
                    : invalidNote
                      ? t("adjust.note_required")
                      : "",
                onReason: (reasonId) => this.#set({ reasonId, note: "" }),
                onNote: (note) => this.#set({ note }),
                onRetry: () =>
                  this.isConnected && this.active ? this.retryReasons?.() : undefined,
              })
        }
      </div>
      <div slot="footer" class="finish-footer">
        <wt-foot-button-bar>
          ${footLine(message)}
          <wt-button
            data-confirm
            variant=${disabled && !cancelling ? "secondary" : "danger"}
            .disabled=${disabled}
            .loading=${cancelling}
            @click=${() => void this.#confirm()}
            >${
              this.draft.choices.some((choice) => choice.preparationStarted === null) &&
              this.dishes.some((dish) => this.#canRefund(dish))
                ? fill(t("cancel_item.refund"), { amount: "" }).trim()
                : compareDecimal(decimal(total), decimal("0")) > 0
                  ? t("cancel_item.refund").replace("{amount}", () =>
                      formatMoney(decimal(total), currentLocale()),
                    )
                  : t("table.cancel_line")
            }</wt-button
          >
          ${
            this.#collectable()
              ? html`<wt-button
                  data-collect
                  variant="secondary"
                  .disabled=${this.#busy() || (this.confirmationLocked && !this.collectPending)}
                  .loading=${collecting}
                  @click=${() => this.#collect()}
                  >${t("finish_table.collect")}</wt-button
                >`
              : nothing
          }
        </wt-foot-button-bar>
      </div>
    </wt-full-screen-panel>`;
    return this.#panel(title, content);
  }

  #panel(title: string, content: TemplateResult): TemplateResult {
    return html`<wt-dialog
      ${trackDialog()}
      full-screen
      .open=${this.active}
      .ariaLabel=${title}
      .panelInset=${this.panelInset}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => this.#close(event)}
    >
      ${content}
    </wt-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-finish-table-dialog": TillFinishTableDialog;
  }
}
