import { codeMessage, freeItemAtFinishMessage } from "../i18n/codes.js";
import type { menuPricing } from "../screens/finish-table-pricing.js";
import type { FinishingTable } from "../state/bill-windows.js";
import { isPartyOutOfDate } from "../state/refusal-errors.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { approvalStep, approvalStepStyles, leaveApproval } from "./approval-step.js";
import { voidReasons } from "./reason-picker.js";
import { firstReadNotice, fieldLoading, firstReadNoticeStyles } from "./first-read-notice.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import {
  addDecimal,
  compareDecimal,
  decimal,
  formatMoney,
  thousandthsToDecimal,
} from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  fieldFeedbackStyles,
  focusFirstInvalid,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtStepSheetDismissReason,
} from "@waitron/ui";
import { billRefundSheetTitleStyles } from "./bill-refund-dialog.js";
import { menuSheetHeadingStyles } from "@waitron/ui/src/components/menu-sheet-styles.js";
import { ignoreEarlyPress, noteField, reasonStep, reasonStepHeading } from "./reason-steps.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { FinishCancellation, UnservedDish } from "../api/finish-table-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dishCountThousandths, dishQuantityText, quantityText } from "./dish-format.js";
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
  expectedRefunds?: { billId: string; overpaid: string }[];
}

const tableChanged = (error: unknown) =>
  isPartyOutOfDate(error) || (error as { code?: string } | null)?.code === "party.not_open";

@customElement("till-finish-table-dialog")
export class TillFinishTableDialog extends LitElement {
  static override styles = [
    baseStyles,
    approvalStepStyles,
    billRefundSheetTitleStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    fieldFeedbackStyles,
    css`
      wt-step-sheet::part(heading) {
        margin-inline-start: calc(var(--wt-menu-row-padding-start) - var(--wt-space-5));
        padding-inline-start: 0;
      }
      wt-step-sheet::part(rows) {
        padding: 0;
      }
      wt-step-sheet::part(back) {
        padding-inline-start: var(--wt-menu-row-padding-start);
      }
      .body {
        padding-inline: var(--wt-space-5);
      }
      .body:not(:has(> [data-row-choice]:last-child)) {
        padding-block-end: var(--wt-space-4);
      }
      [data-mark-served] {
        margin-block-start: var(--wt-space-3);
      }
      .note-heading {
        ${menuSheetHeadingStyles}
        padding-inline: 0;
      }
      wt-menu-row::part(label) {
        font-weight: var(--wt-font-weight-bold);
      }
      [data-row-choice] {
        margin-top: calc(-1 * var(--wt-space-3));
        --wt-menu-row-label-size: var(--wt-menu-row-default-label-size);
        background: transparent;
        color: inherit;
        border: 0;
        padding: 0;
        font: inherit;
        text-align: start;
        --wt-menu-row-padding-start: 0;
        --wt-menu-row-padding-end: 0;
      }
      .body,
      .dish {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      .finish-footer > .first-read-notice[data-stage="waiting"] {
        inset-block-start: var(--wt-space-1);
      }
      .finish-footer {
        position: relative;
        display: grid;
        gap: var(--wt-space-2);
        width: 100%;
      }
      wt-foot-button-bar::part(footer) {
        padding: 0;
        border: 0;
      }
      .dish {
        border-bottom: 1px solid var(--wt-color-border);
        padding-bottom: var(--wt-space-3);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .fact,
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
  @property({ attribute: false }) approval: FinishingTable["approval"];
  @property({ attribute: false }) service?: ReadonlyMap<string, boolean>;
  @property({ type: Boolean }) serving = false;
  @property({ attribute: false }) serveSent?: () => Promise<void>;
  @property() table = "";
  @state() private picking: "reason" | "note" | null = null;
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
  @property() refusal = "";
  @property({ attribute: false }) refusalField: FinishingTable["refusalField"] = null;
  @state() private refusalCleared = false;
  @state() private draft: Draft = { choices: [], reasonId: "", note: "" };
  @state() private attempted = false;
  @state() private active = true;
  @state() private sending = false;
  @property({ attribute: false }) menuBills?: string[];
  @property({ attribute: false }) changedTable?: (error: unknown) => Promise<void>;
  @property({ attribute: false }) preview?: ReturnType<typeof menuPricing>;
  @state() private quote?: Awaited<ReturnType<NonNullable<typeof this.preview>>>;
  @state() private priceRefusal?: string;
  @state() private priceFailure?: FailedReadView;
  readonly #priceRead = new FirstListRead(
    this,
    () => !!this.preview && !this.quote && !this.priceFailure && !this.priceRefusal,
    { locale: currentLocale },
  );
  #order: string[] = [];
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
  #currentKey(): string {
    return JSON.stringify([this.dishes, this.refunds, this.freeItems, this.menuBills]);
  }
  #canRefund(dish: UnservedDish): boolean {
    return (
      !this.#isFree(dish.lineId) &&
      (this.#priced(dish) ||
        compareDecimal(decimal(this.refunds[dish.lineId] ?? "0"), decimal("0")) > 0)
    );
  }
  #priced(dish: UnservedDish) {
    return this.menuBills?.includes(dish.billId) && this.refunds[dish.lineId] !== undefined;
  }
  #offerKeepCharge = false;
  #unavailable = new Set<string>();
  /** Dishes that keep their "Cancel, still charge" card, so a choice can be undone: an unsent or held
   * dish once either card is tapped, a sent one once staff tap a card while that one is ticked. */
  #tapped = new Set<string>();
  #reprice(reset = false, retry = false) {
    if (reset) {
      this.#unavailable.clear();
      this.#tapped.clear();
      this.#offerKeepCharge = false;
    }
    if (!this.preview) {
      this.priceRefusal = undefined;
      this.#order = [];
      this.quote = undefined;
      this.priceFailure = undefined;
      return;
    }
    const ids = this.draft.choices
      .filter((choice, i) => this.#priced(this.dishes[i]!) && this.#refunding(choice))
      .map((c) => c.lineId);
    const order = reset ? [] : this.#order.filter((id) => ids.includes(id));
    order.push(...ids.filter((id) => !order.includes(id)));
    if (!reset && !retry && JSON.stringify(order) === JSON.stringify(this.#order)) return;
    this.#order = order;
    this.quote = undefined;
    this.priceFailure = undefined;
    this.priceRefusal = undefined;
    return this.preview(order).then(
      (quote) => {
        if (this.#order !== order) return;
        this.quote = quote;
        this.#unavailable = new Set(
          Object.keys(quote.prices).filter((id) => quote.prices[id] === null),
        );
        if (order.some((id) => this.#unavailable.has(id))) {
          const keepCharge = (choice: Choice) =>
            this.#unavailable.has(choice.lineId) ? { ...choice, refund: false } : choice;
          this.draft = { ...this.draft, choices: this.draft.choices.map(keepCharge) };
          if (this.#baseline) {
            this.#baseline.choices = this.#baseline.choices.map(keepCharge);
            this.#scope?.commit(this.#baseline);
          }
          this.#order = order.filter((id) => !this.#unavailable.has(id));
          this.quote = {
            ...quote,
            expectedRefunds: quote.expectedRefunds.filter(({ billId }) =>
              this.dishes.some((d) => d.billId === billId && this.#order.includes(d.lineId)),
            ),
          };
          const off = this.#order;
          if (!off.length) return;
          // Asked once more: a dish left out may be able to come off now the others are.
          this.preview!(off).then<void, unknown>(
            ({ prices }) => {
              if (this.#order !== off || off.some((id) => prices[id] !== quote.prices[id])) return;
              this.quote = { ...this.quote!, prices };
              this.#unavailable = new Set(Object.keys(prices).filter((id) => prices[id] === null));
            },
            (e) => {
              if (this.#order !== off || this.#busy() || this.confirmationLocked) return;
              if (tableChanged(e)) return this.changedTable?.(e);
            },
          );
        }
      },
      (error: unknown) => {
        if (this.#order !== order) return;
        if (tableChanged(error)) return this.changedTable?.(error);
        const refusal = error as { code?: string; advances?: unknown; mealTotal?: unknown } | null;
        if (
          refusal?.code === "bill.overpaid" ||
          refusal?.code === "advance.exceeds_bill" ||
          refusal?.code === "bill.dish_holds_goodwill"
        ) {
          this.#offerKeepCharge = true;
          this.priceRefusal =
            refusal.code === "bill.overpaid"
              ? codeMessage("bill.below_advances")
              : codeMessage(refusal.code, undefined, { ...refusal, reason: "finish" });
          return;
        }
        if ((error as { code?: string } | null)?.code === "tab.free_item_with_dish") {
          const { reason } = error as { reason?: unknown };
          this.priceRefusal = freeItemAtFinishMessage(reason);
          return;
        }
        this.#unavailable = new Set(
          this.dishes.filter((d) => this.#priced(d)).map((d) => d.lineId),
        );
        this.priceFailure = failedTillRead(error, "finish_table.amounts_error");
      },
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
      (!this.preview || !!this.quote || (!!this.priceFailure && !this.#order.length)) &&
      this.draft.choices.every((choice) => choice.preparationStarted !== null) &&
      this.#reason() !== undefined &&
      !this.#noteInvalid()
    );
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal") || changed.has("refusalField")) {
      this.refusalCleared = false;
      if (this.refusalField === "note") this.picking = "note";
      if (this.refusalField === "reason") this.picking = null;
    }
    if ((changed.has("busy") && !this.busy) || changed.has("refusal")) this.sending = false;
    const key = this.#currentKey();
    if (key !== this.#key) {
      this.#key = key;
      this.picking = null;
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
      this.#reprice(true);
      this.#baseline = structuredClone(this.draft);
      this.attempted = false;
      this.sending = false;
      this.#scope?.commit(this.#baseline);
    }
    if (changed.has("reasons") && this.draft.reasonId !== "" && this.#reason() === undefined) {
      this.picking = null;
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
  override updated(changed: PropertyValues): void {
    if (changed.get("picking") && !this.picking && !changed.has("dishes"))
      requestAnimationFrame(() =>
        this.renderRoot.querySelector("[data-row-choice]")?.scrollIntoView({ block: "nearest" }),
      );
    if (this.active && !this.#busy() && (changed.has("refusal") || changed.has("refusalField")))
      if (this.refusalField === "reason")
        this.renderRoot.querySelector<HTMLButtonElement>("[data-row-choice]")?.focus();
      else if (this.refusalField === "note") void focusFirstInvalid(this.renderRoot);
  }

  #set(change: Partial<Draft>): void {
    if (!this.isConnected || !this.active || this.#busy() || this.confirmationLocked) return;
    if (
      (this.refusalField === "answers" && change.choices !== undefined) ||
      (this.refusalField === "reason" && change.reasonId !== undefined) ||
      (this.refusalField === "note" && (change.note !== undefined || change.reasonId !== undefined))
    )
      this.refusalCleared = true;
    this.draft = { ...this.draft, ...change };
    if (change.choices) this.#reprice();
    this.#scope?.changed();
  }
  #dish(dish: FinishingTable["dishes"][number], choice: Choice) {
    const asks = asksPreparation(dish.context);
    const started = dish.context.stage === "started";
    const fired = dish.context.components.find((row) => row.firedAt !== null)?.firedAt;
    const canRefund = this.#canRefund(dish);
    const price = this.#priced(dish) ? this.quote?.prices[dish.lineId] : this.refunds[dish.lineId];
    const amount = price == null ? undefined : decimal(price);
    const loading =
      this.#priced(dish) && price === undefined && this.#priceRead.view !== "quiet"
        ? html`<wt-placeholder style="width: 6ch; height: 1em"></wt-placeholder>`
        : undefined;
    const stillCharged = choice.preparationStarted === false && !choice.refund;
    const tile = (key: string, preparationStarted: boolean, refund: boolean, hint = "") =>
      html`<wt-choice-tile
        size="row"
        round-check
        data-answer=${key}
        .label=${t(key as StringKey)}
        .hint=${refund ? (loading ?? hint) : hint}
        .disabled=${this.#busy() || this.confirmationLocked || (refund && this.#unavailable.has(dish.lineId))}
        .selected=${choice.preparationStarted === preparationStarted && choice.refund === refund}
        @click=${() => {
          if (!asks || stillCharged) this.#tapped.add(dish.lineId);
          this.#set({
            choices: this.draft.choices.map((row) =>
              row === choice ? { ...row, preparationStarted, refund } : row,
            ),
          });
        }}
      ></wt-choice-tile>`;
    const keep =
      this.allowKeepCharge ||
      (this.#priced(dish) &&
        (this.#offerKeepCharge ||
          this.#unavailable.has(dish.lineId) ||
          this.#tapped.has(dish.lineId) ||
          stillCharged));
    const released = this.service?.get(dish.lineId);
    const sent = dish.context.components.some((row) => row.id !== null);
    const plain = canRefund && !asks && !started && !keep;
    return html`<section class="dish" data-dish=${dish.lineId} aria-label=${dish.name}>
      <p class="name">${dishQuantityText(dish.name, dish.quantity, dish)}</p>
      ${
        plain
          ? html`<p data-removal>
              <span class="amount">${loading ?? answerAmount(amount, "remove_charge")}</span
              >${t(released === false ? "finish_table.held" : released || sent ? "cancel.off_bill" : "finish_table.unsent")}
            </p>`
          : html`
              ${started || fired ? html`<p data-preparation ?data-started=${started}>${started ? t("table.sent_started") : nothing}${started && fired ? " · " : nothing}${fired ? html`<till-fired-ago .firedAt=${fired}></till-fired-ago>` : nothing}</p>` : nothing}
              ${
                canRefund
                  ? html`<div role="group" aria-label=${asks ? t("table.change_ask") : dish.name}>
                      ${dishAnswers(asks, started, false, amount).map((answer) => tile(answer.words, answer.preparationStarted!, answer.outcome === "remove_charge", answerAmount(answer.amount, answer.outcome)))}
                      ${keep && !started ? tile("cancel.paid_still_charge", false, false, answerAmount(decimal("0.00"), "keep_charge")) : nothing}
                    </div>`
                  : html`
                      ${asks ? sentChangeQuestion(null, t("table.change_ask"), html`${tile("table.sent_not_started", false, false)}${tile("table.sent_started", true, false)}`, true) : nothing}
                      ${
                        this.#isFree(dish.lineId)
                          ? html`<p><span data-free>${t("finish_table.free_kept")}</span></p>`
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
          ? addDecimal(
              total,
              decimal(this.quote?.prices[choice.lineId] ?? this.refunds[choice.lineId] ?? "0"),
            )
          : total,
      decimal("0"),
    );
  }
  async #confirm(): Promise<void> {
    if (!this.isConnected || !this.active || this.#busy()) return;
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
    const ordered = [...this.dishes].sort(
      (a, b) => this.#order.indexOf(a.lineId) - this.#order.indexOf(b.lineId),
    );
    this.dispatchEvent(
      new CustomEvent<FinishTableChoice>("finish-table-choice", {
        detail: {
          ...(this.quote?.expectedRefunds.length
            ? { expectedRefunds: this.quote.expectedRefunds }
            : {}),
          cancellations: ordered.map((dish) => {
            const choice = this.draft.choices[this.dishes.indexOf(dish)]!;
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
  async #serve(): Promise<void> {
    if (this.confirmationLocked || !(await this.#beforeClose("navigation"))) return;
    if (this.isConnected && this.active && !this.confirmationLocked && !this.#busy())
      await this.serveSent?.();
  }

  async #close(reason: WtStepSheetDismissReason): Promise<void> {
    if (this.approval) {
      if (this.busy) return;
      leaveApproval(this.renderRoot, reason, () =>
        this.dispatchEvent(new CustomEvent("override-cancel", { bubbles: true, composed: true })),
      );
      return;
    }
    if (this.picking && reason !== "close") {
      this.picking = null;
      return;
    }
    if (
      !this.isConnected ||
      !this.active ||
      !(await this.#beforeClose(
        reason === "swipe" ? "backdrop" : reason === "close" ? "navigation" : reason,
      ))
    )
      return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(
      new CustomEvent("finish-table-close", { detail: {}, bubbles: true, composed: true }),
    );
  }
  override render() {
    const heading = (rows: UnservedDish[]) => {
      const count = dishCountThousandths(rows);
      return fill(t(count === 1000 ? "finish_table.unserved_one" : "finish_table.unserved"), {
        n: quantityText(thousandthsToDecimal(count)),
      });
    };
    const total = this.#refundTotal();
    const onField = this.refusalField === "reason" || this.refusalField === "note";
    const serverField = onField && !this.refusalCleared ? this.refusalField : null;
    const invalidReason = this.attempted && this.#reason() === undefined;
    const invalidNote = this.attempted && this.#noteInvalid();
    const disabled = this.#busy() || this.reasonsLoading || !this.#valid();
    const cancelling = this.#busy() && !this.serving;
    const title = heading(this.dishes);
    const finishTitle = this.table
      ? fill(t("table.finish_title"), { table: this.table })
      : t("table.finish");
    const action =
      ((this.preview && !this.quote && (!this.priceFailure || this.#order.length > 0)) ||
        this.draft.choices.some((choice) => choice.preparationStarted === null)) &&
      this.dishes.some((dish) => this.#canRefund(dish))
        ? fill(t("cancel_item.refund"), { amount: "" }).trim()
        : compareDecimal(decimal(total), decimal("0")) > 0
          ? t("cancel_item.refund").replace("{amount}", () =>
              formatMoney(decimal(total), currentLocale()),
            )
          : t("table.cancel_line");
    const refusal = serverField === null && !this.refusalCleared ? this.refusal : "";
    const message = this.priceRefusal ?? refusal;
    const locked = this.#busy() || this.confirmationLocked;
    const reasonError =
      serverField === "reason" ? this.refusal : invalidReason ? t("adjust.reason_required") : "";
    const list = reasonStep({
      reasons: this.reasons === null ? null : this.#reasons(),
      loading: this.reasonsLoading,
      failure: this.reasonsFailure,
      need: "required",
      currentId: this.draft.reasonId,
      sending: null,
      pick: (reason) => {
        if (!reason) return;
        this.#set({
          reasonId: reason.id,
          note: reason.id === this.draft.reasonId ? this.draft.note : "",
        });
        this.picking = reason.noteRequired ? "note" : null;
      },
      retry: () => {
        if (this.isConnected && this.active && !locked && !this.reasonsLoading)
          return Promise.all([
            this.retryReasons?.(),
            this.priceFailure && this.#reprice(false, true),
          ]);
      },
    });
    const content = html`
      <div
        class="body"
        tabindex=${locked ? "0" : nothing}
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-confirm]"))}
      >
        ${
          this.picking === "note"
            ? html`<p class="note-heading">${t("cancel.few_words")}</p>
                ${noteField({
                  note: this.draft.note,
                  busy: locked,
                  placeholder: t("adjust.note_placeholder"),
                  error:
                    serverField === "note"
                      ? this.refusal
                      : invalidNote
                        ? t("adjust.note_required")
                        : "",
                  input: (note) => this.#set({ note }),
                })}`
            : html`
                ${
                  this.serveSent
                    ? html`<wt-button
                        data-mark-served
                        .loading=${this.serving}
                        .disabled=${locked || this.reasonsLoading}
                        @click=${() => void this.#serve()}
                        >${t("meal_end.mark_served")}</wt-button
                      >`
                    : nothing
                }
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
                    : this.reasons === null || !this.#reasons().length
                      ? list
                      : html`
                          <button
                            type="button"
                            data-row-choice
                            .disabled=${locked || this.reasonsLoading}
                            aria-invalid=${reasonError !== ""}
                            @click=${() => {
                              this.picking = "reason";
                            }}
                          >
                            <wt-menu-row
                              chevron
                              required
                              .label=${t("adjust.reason")}
                              .value=${this.#reason()?.name ?? ""}
                              .description=${reasonError ? "" : !this.#reason() ? t("adjust.reason_required") : this.#noteInvalid() ? t("adjust.note_required") : ""}
                            ></wt-menu-row>
                          </button>
                          ${reasonError ? html`<p role="alert" class="error" data-reason-error>${reasonError}</p>` : nothing}
                        `
                }
              `
        }
      </div>
      <div slot="footer" class="finish-footer" ${ignoreEarlyPress()}>
        ${
          this.priceFailure && !this.reasonsFailure && !locked
            ? firstReadNotice(this.priceFailure, () => this.#reprice(false, true), true)
            : this.#priceRead.view === "waiting" && this.#reasonRead.view !== "waiting"
              ? firstReadNotice("waiting")
              : nothing
        }
        <wt-foot-button-bar>
          ${footLine(message)}
          <wt-button
            data-confirm
            variant=${disabled && !cancelling ? "secondary" : "danger"}
            .disabled=${disabled}
            .loading=${cancelling}
            @click=${() => void this.#confirm()}
            >${action}</wt-button
          >
        </wt-foot-button-bar>
      </div>
    `;
    const showTitle = !this.approval && this.picking !== "reason";
    const what = `${finishTitle} · ${action}`;
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      form-layout
      .focusSheet=${this.picking !== "note"}
      .open=${this.active}
      .busy=${this.approval ? this.busy : this.#busy()}
      .heading=${this.approval ? t("override.title") : this.picking === "reason" ? reasonStepHeading("required") : ""}
      .ariaLabel=${showTitle ? `${finishTitle} ${title}` : null}
      .nameDetail=${this.approval ? what : title}
      .backLabel=${this.picking === "note" ? `${t("adjust.reason")} · ${this.#reason()?.name}` : this.picking ? t("action.back") : ""}
      .closeLabel=${this.approval || this.picking === "reason" ? "" : t("bill_pay.close")}
      @wt-step-sheet-back=${() => void this.#close("navigation")}
      @wt-step-sheet-dismiss=${(event: CustomEvent<{ reason: WtStepSheetDismissReason }>) => void this.#close(event.detail.reason)}
    >
      ${showTitle ? html`<h2 class="sheet-title" slot="heading">${finishTitle}</h2>` : nothing}
      ${this.approval ? approvalStep({ approval: this.approval, what, busy: this.busy }) : this.picking === "reason" ? list : content}
    </wt-step-sheet>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-finish-table-dialog": TillFinishTableDialog;
  }
}
