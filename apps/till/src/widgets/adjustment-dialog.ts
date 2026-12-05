import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, focusFirstInvalid, submitOnEnter, leaveCoordinatorFor } from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import {
  compareDecimal,
  decimal,
  formatMoney,
  formatPercent,
  multiplyDecimal,
  subtractDecimal,
} from "@waitron/shared";
import { choiceRowStyles } from "./choice-styles.js";
import { trackDialog } from "./track-dialog.js";
import { amountEntry } from "./till-amount-entry.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { formatDecimalInput, parseDecimalInput } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { replacesSentence } from "../state/discount-check-words.js";
import type { StringKey } from "../i18n/strings.js";
import type {
  AdjustmentAction,
  AdjustmentApproval,
  AdjustmentPreview,
  AdjustmentReason,
} from "../api/payments-api.js";

export type AdjustKind = "cancel" | "comp" | "discount";

/** What an adjustment acts on, as the dialog names it before anything is done. */
export interface AdjustTarget {
  /** The dish or the extra; null for the whole bill. */
  lineId: string | null;
  /** Every portion line of a row the till shows as one, or that row's lines of one extra product;
   * `lineId` first. Absent on a single line. */
  lineIds?: string[];
  name: string;
  /** Its quantity as shown; null for the bill. */
  quantity: string | null;
  /** What the action can take off: the dish with its extras, the extra, or the whole bill. */
  total: string;
  /** One unit's price, with its share of any extras, when the dish is several whole units the
   * action may take part of (a cancel one or all, the Discount window a count); null when only the
   * whole of it can be adjusted (a weighed dish, or an extra). */
  unitTotal: string | null;
  /** The count the Discount window starts at, below `quantity`; absent, the whole dish. */
  startCount?: string;
  extras?: AdjustTarget[];
  started?: boolean;
  /** Sold by weight, which the server refuses to comp in part. */
  weighed?: boolean;
  /** An extra of a dish, adjusted on its own. */
  extra?: boolean;
  /** An extra of a dish the kitchen has been sent, so cancelling it tells the kitchen. */
  kitchenTold?: boolean;
}

/** The person's choices, which the app asks the server about and then applies. */
export interface AdjustmentChoice {
  action: AdjustmentAction;
  lineId?: string;
  lineIds?: string[];
  reasonId: string;
  note: string | null;
  quantity?: string;
  percentBp?: number;
  amount?: string;
}

type CompKind = "free" | "percent" | "amount";
interface AdjustmentDraft {
  compKind: CompKind;
  extraId: string | null;
  count: string | null;
  quantity: "1" | "all";
  discountKind: CompKind;
  reasonId: string;
  note: string;
  value: string;
}
type Field = "reason" | "note" | "value" | "quantity";

/** The field of the form a refusal is about, or null when it is about none the form shows. */
export function refusalField(code: string, kind: AdjustKind, partial: boolean): Field | null {
  switch (code) {
    case "adjustment.note_required":
      return "note";
    case "adjustment.exceeds_amount":
    case "adjustment.no_reduction":
    case "adjustment.free_not_allowed":
      return kind === "discount" ? "value" : null;
    case "adjustment.action_not_allowed":
    case "adjustment_reason.not_found":
      return "reason";
    case "adjustment.quantity_invalid":
    case "adjustment.weighed_partial":
      return partial ? "quantity" : null;
    default:
      return null;
  }
}

const DO: Record<Exclude<AdjustKind, "comp">, StringKey> = {
  cancel: "adjust.do_cancel",
  discount: "adjust.do_discount",
};

const TYPED_AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;

@customElement("till-adjustment-dialog")
export class TillAdjustmentDialog extends LitElement {
  static override styles = [
    baseStyles,
    choiceRowStyles,
    formMessageStyles,
    css`
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
      }

      wt-full-screen-panel .body {
        padding: var(--wt-space-3);
      }

      wt-full-screen-panel .choice legend,
      wt-segmented-control::part(label) {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }

      wt-segmented-control {
        max-inline-size: none;
      }

      wt-segmented-control::part(button) {
        font-size: var(--wt-font-size-md);
      }

      .reason-tiles {
        display: grid;
        gap: var(--wt-space-2);
      }

      wt-foot-button-bar {
        --wt-foot-padding-inline: var(--wt-space-3);
      }

      .form-message {
        padding-inline: var(--wt-space-3);
      }

      .scope {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }

      .lead,
      .detail {
        margin: 0;
      }

      .detail {
        color: var(--wt-color-text-muted);
        overflow-wrap: anywhere;
      }

      .required,
      .field-error {
        color: var(--wt-color-danger);
      }

      .required {
        margin-inline-start: var(--wt-space-1);
      }

      .field-error {
        margin: var(--wt-space-1) 0 0;
        font-size: var(--wt-font-size-sm);
      }

      .takes-off {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .approval {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  /** `comp` opens the Discount window on a dish or extra; `discount` comps the whole bill; `cancel`
   * cancels a dish or extra. */
  @property() kind: AdjustKind = "comp";
  @property({ attribute: false }) target: AdjustTarget | null = null;
  /** The venue's reasons; the form offers those allowing the action. */
  @property({ attribute: false }) reasons: AdjustmentReason[] = [];
  /** The server's answer to the last `adjust-preview`; set with {@link choice}, the dialog asks for
   * confirmation. */
  @property({ attribute: false }) preview: AdjustmentPreview | null = null;
  /** Said in place of the approval the preview names, when the till has more to say. */
  @property({ attribute: false }) approvalWords?: string;
  /** The choice the preview was asked for: what the confirm step shows and confirms. */
  @property({ attribute: false }) choice: AdjustmentChoice | null = null;
  /** The code of the last request's refusal. */
  @property() refusal: string | null = null;
  @property({ type: Boolean }) busy = false;

  @state() private compKind: CompKind = "free";
  @state() private extraId: string | null = null;
  @state() private count: string | null = null;
  @state() private quantity: "1" | "all" = "all";
  @state() private discountKind: CompKind = "percent";
  @state() private reasonId = "";
  @state() private note = "";
  @state() private value = "";
  @state() private attempted = false;
  /** The refusal still shown: it goes when the field it names changes, or at the next submission. */
  @state() private shownRefusal: string | null = null;

  @property({ attribute: false }) panelInset?: number;
  @property({ attribute: false }) panelBackLabel = "";
  @state() private active = true;
  #baseline?: AdjustmentDraft;
  #scope?: DraftScope<AdjustmentDraft>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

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

  #draft(): AdjustmentDraft {
    return {
      compKind: this.compKind,
      extraId: this.extraId,
      count: this.count,
      quantity: this.quantity,
      discountKind: this.discountKind,
      reasonId: this.reasonId,
      note: this.note,
      value: this.value,
    };
  }

  #comparable(draft: AdjustmentDraft): string {
    const typed = draft.value.trim();
    const number = parseDecimalInput(typed) ?? typed;
    const percent = Number(number);
    const kind = this.kind === "comp" ? draft.compKind : draft.discountKind;
    const value =
      this.kind === "cancel" || kind === "free"
        ? null
        : kind === "percent" && TYPED_AMOUNT.test(number) && percent > 0 && percent <= 100
          ? Math.round(percent * 100)
          : kind === "amount" && /^(0|[1-9]\d*)(\.\d{1,2})?$/.test(number)
            ? number.replace(/\.0+$|(?<=\.[0-9])0$/, "")
            : typed;
    return JSON.stringify({
      action:
        this.kind === "comp"
          ? draft.compKind
          : this.kind === "discount"
            ? draft.discountKind
            : this.kind,
      extraId: this.kind === "comp" ? draft.extraId : null,
      count:
        this.kind === "comp" && this.#partial()
          ? (draft.count ?? this.target?.startCount ?? this.target?.quantity)
          : null,
      quantity: this.#partial() ? draft.quantity : null,
      reasonId: draft.reasonId,
      note: draft.note.trim() || null,
      value,
    });
  }

  closeSaved(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.active = false;
    this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.closeAfter("saved");
  }

  #cancel(): void {
    if (!this.isConnected || !this.active || this.busy) return;
    if (this.#scope) {
      void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation");
    } else this.#emit("adjust-close");
  }

  #back(): void {
    if (!this.isConnected || !this.active || this.busy) return;
    if (this.preview !== null && this.choice !== null) this.#emit("adjust-edit");
    else void this.renderRoot.querySelector("wt-dialog")!.requestClose("navigation");
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#emit("adjust-close");
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.shownRefusal = this.refusal;
    if (this.kind === "comp" && changed.has("reasons")) this.#pickCompKind();
    if (this.kind !== "comp" && (changed.has("reasons") || changed.has("kind"))) {
      const kinds = this.#discountKinds();
      if (!kinds.includes(this.discountKind) && kinds[0] !== undefined) {
        this.discountKind = kinds[0];
        this.#scope?.changed();
      }
    }
    if (!this.isConnected || !this.active || this.target === null || this.#scope) return;
    this.#baseline ??= this.#draft();
    this.#leave = leaveCoordinatorFor(this);
    this.#scope = this.#leave?.register<AdjustmentDraft>({
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) => this.#comparable(a) === this.#comparable(b),
      restore: (value) => {
        this.compKind = value.compKind;
        this.extraId = value.extraId;
        this.count = value.count;
        this.quantity = value.quantity;
        this.discountKind = value.discountKind;
        this.reasonId = value.reasonId;
        this.note = value.note;
        this.value = value.value;
      },
    });
    this.#scope?.commit(this.#baseline);
  }

  #action(): AdjustmentAction {
    if (this.kind === "comp")
      return this.compKind === "free"
        ? "comp"
        : this.compKind === "percent"
          ? "discount_percent"
          : "discount_amount";
    if (this.kind !== "discount") return this.kind;
    return this.discountKind === "amount" ? "discount_amount" : "discount_percent";
  }

  #discountKinds(): CompKind[] {
    const allows = (...actions: AdjustmentAction[]) =>
      this.reasons.some((reason) => actions.every((action) => reason.actions.includes(action)));
    return [
      ...(allows("comp", "discount_percent") ? (["free"] as const) : []),
      ...(allows("discount_percent") ? (["percent"] as const) : []),
      ...(allows("discount_amount") ? (["amount"] as const) : []),
    ];
  }

  #offered(): AdjustmentReason[] {
    const action = this.#action();
    return this.reasons.filter((reason) =>
      this.kind === "comp"
        ? reason.actions.some((action) => action !== "cancel")
        : reason.actions.includes(action) && (!this.#billFree() || reason.actions.includes("comp")),
    );
  }

  /** Free on the whole bill: sent as a 100% percentage, under a reason allowing both. */
  #billFree(): boolean {
    return this.kind === "discount" && this.discountKind === "free";
  }

  #reason(): AdjustmentReason | undefined {
    return this.#offered().find((reason) => reason.id === this.reasonId);
  }

  #partial(): boolean {
    return this.#target()?.unitTotal != null;
  }

  /** The most a discount can take: the Discount window's chosen count of the dish, or all the action
   * covers. */
  #covered(): string {
    const target = this.#target()!;
    if (this.kind === "comp" && this.#partial())
      return compareDecimal(decimal(this.#count()), decimal(target.quantity!)) === 0
        ? target.total
        : multiplyDecimal(decimal(target.unitTotal!), decimal(this.#count()));
    return target.total;
  }

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  /** What the bill loses, or, when its set menus make its change differ, what it goes to. */
  #billChange({ reduction, billTotal: { before, after } }: AdjustmentPreview): string {
    const change = subtractDecimal(decimal(before), decimal(after));
    if (compareDecimal(change, decimal(reduction)) === 0) {
      return t("adjust.takes_off").replace("{amount}", () => this.#money(reduction));
    }
    if (compareDecimal(change, decimal("0")) === 0) {
      return t("adjust.bill_stays").replace("{total}", () => this.#money(before));
    }
    return t("adjust.bill_goes")
      .replace("{before}", () => this.#money(before))
      .replace("{after}", () => this.#money(after));
  }

  /** Whose PIN the adjustment needs; a reason no longer listed gets the general sentence. */
  #approvalText(approval: AdjustmentApproval, reason: AdjustmentReason | undefined): string {
    switch (approval.by) {
      case "limit":
        return approval.limit.kind === "bill" && approval.limit.amount !== null
          ? t("adjust.approval_bill_limit").replace("{limit}", () =>
              this.#money(approval.limit.amount!),
            )
          : reason === undefined
            ? t("adjust.approval_any")
            : t("adjust.approval_reason").replace("{reason}", () => reason.name);
      case "refund":
        return t("adjust.approval_refund");
    }
  }

  #typedNumber(): string {
    const number = parseDecimalInput(this.value) ?? this.value.trim();
    return TYPED_AMOUNT.test(number) ? number.replace(/^0+(?=\d)/, "") : number;
  }

  /** The form's own checks, by field; an empty map when it can be sent. */
  #ownErrors(): Map<Field, string> {
    const errors = new Map<Field, string>();
    const reason = this.#reason();
    if (reason === undefined || (this.kind === "comp" && !reason.actions.includes(this.#action())))
      errors.set("reason", t("adjust.reason_required"));
    if (reason?.noteRequired === true && this.note.trim() === "")
      errors.set("note", t("adjust.note_required"));
    if (
      this.kind === "comp" &&
      this.#partial() &&
      (!/^[1-9]\d*$/.test(this.#count()) ||
        compareDecimal(decimal(this.#count()), decimal(this.target!.quantity!)) > 0)
    )
      errors.set("quantity", codeMessage("adjustment.quantity_invalid"));
    if (
      this.kind === "comp"
        ? this.compKind !== "free"
        : this.kind === "discount" && !this.#billFree()
    ) {
      const number = this.#typedNumber();
      // Everything off is Free by another name, which only a reason offering Free allows. A
      // percentage that rounds to everything is left to the server's refusal of the same code.
      const withoutFree = reason !== undefined && !reason.actions.includes("comp");
      if ((this.kind === "comp" ? this.compKind : this.discountKind) === "percent") {
        const percent = Number(number);
        if (!TYPED_AMOUNT.test(number) || percent <= 0 || percent > 100)
          errors.set("value", t("adjust.percent_invalid"));
        else if (percent === 100 && withoutFree)
          errors.set("value", codeMessage("adjustment.free_not_allowed"));
      } else if (!TYPED_AMOUNT.test(number) || Number(number) <= 0) {
        errors.set("value", t("adjust.amount_invalid"));
      } else if (!errors.has("quantity")) {
        const versus = compareDecimal(decimal(number), decimal(this.#covered()));
        if (versus > 0)
          errors.set(
            "value",
            t("adjust.amount_too_large").replace("{total}", () => this.#money(this.#covered())),
          );
        else if (versus === 0 && withoutFree)
          errors.set("value", codeMessage("adjustment.free_not_allowed"));
      }
    }
    return errors;
  }

  /** Every check once Continue was pressed; before that, only a typed amount's own. */
  #shownOwnErrors(): Map<Field, string> {
    const own = this.#ownErrors();
    if (this.attempted) return own;
    const value = own.get("value");
    return value === undefined || this.value.trim() === ""
      ? new Map()
      : new Map([["value", value]]);
  }

  #refusalField(): Field | null {
    return this.shownRefusal === null
      ? null
      : refusalField(
          this.shownRefusal,
          this.kind === "comp" && this.compKind !== "free"
            ? "discount"
            : this.#billFree()
              ? "comp"
              : this.kind,
          this.#partial(),
        );
  }

  /** What each field shows under it: the server's refusal of it, else its own check in `own`. */
  #fieldErrors(own: ReadonlyMap<Field, string>): Map<Field, string> {
    const errors = new Map(own);
    const field = this.#refusalField();
    if (field !== null) errors.set(field, codeMessage(this.shownRefusal!));
    return errors;
  }

  /** The one message above the action: the generic one while a field is marked, and a refusal
   * that names no field in its own words. */
  #bottomMessage(fieldErrors: Map<Field, string>): string {
    const parts: string[] = [];
    if (fieldErrors.size > 0) parts.push(t("form.fix_fields"));
    if (this.shownRefusal !== null && this.#refusalField() === null)
      parts.push(this.#refusalMessage(this.shownRefusal));
    return parts.join(" ");
  }

  /** The code's own words, except where this window offers other choices than the code's. */
  #refusalMessage(code: string): string {
    if (code !== "sale.total_exceeds_simplified_limit") return codeMessage(code);
    const free = this.kind === "comp" ? this.compKind === "free" : this.#billFree();
    return t(free ? "adjust.over_simplified_limit_free" : "adjust.over_simplified_limit");
  }

  #changed(field: Field): void {
    this.#scope?.changed();
    if (this.#refusalField() === field) this.shownRefusal = null;
  }

  #choice(): AdjustmentChoice {
    const note = this.note.trim();
    const choice: AdjustmentChoice = {
      action: this.#action(),
      reasonId: this.reasonId,
      note: note === "" ? null : note,
    };
    if (this.kind === "comp") {
      if (this.extraId !== null) choice.lineId = this.extraId;
      if (
        this.#partial() &&
        compareDecimal(decimal(this.#count()), decimal(this.target!.quantity!)) < 0
      )
        choice.quantity = this.#count();
    } else if (this.#partial() && this.quantity === "1") choice.quantity = "1";
    const lineIds = this.#target()?.lineIds;
    if (lineIds !== undefined) choice.lineIds = [...lineIds];
    const typed = this.#typedNumber();
    if (choice.action === "discount_percent")
      choice.percentBp = this.#billFree() ? 10000 : Math.round(Number(typed) * 100);
    if (choice.action === "discount_amount") choice.amount = typed;
    return choice;
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  async #continue(): Promise<void> {
    if (!this.isConnected || !this.active || this.busy) return;
    this.attempted = true;
    this.shownRefusal = null;
    if (this.#ownErrors().size > 0) {
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    this.#emit("adjust-preview", this.#choice());
  }

  #confirm(choice: AdjustmentChoice): void {
    if (!this.isConnected || !this.active || this.busy) return;
    if (
      this.kind === "comp" &&
      (this.#ownErrors().size > 0 ||
        (["action", "lineId", "reasonId", "note", "quantity", "percentBp", "amount"] as const).some(
          (key) => this.#choice()[key] !== choice[key],
        ) ||
        String(this.#choice().lineIds) !== String(choice.lineIds))
    ) {
      this.#emit("adjust-edit");
      return;
    }
    this.shownRefusal = null;
    this.#emit("adjust-confirm", choice);
  }

  override render() {
    const target = this.#target();
    if (target === null) return nothing;
    const panel = this.panelInset !== undefined;
    const editing = this.preview === null || this.choice === null;
    const title = panel
      ? t("table.discount_bill_dialog")
      : this.kind === "comp"
        ? t("comp.title")
        : this.kind === "discount"
          ? t("adjust.discount_bill_title")
          : t(target.extra === true ? "adjust.cancel_extra_title" : "adjust.cancel_title");
    const noReasons =
      this.kind === "discount" ? this.#discountKinds().length === 0 : this.#offered().length === 0;
    const step = noReasons
      ? this.#noReasons()
      : this.preview !== null && this.choice !== null
        ? this.#confirmStep(this.preview, this.choice)
        : this.kind === "comp"
          ? { fields: this.#compForm(target), actions: nothing }
          : this.#form(target);
    const body = html`<div class="body">
      ${panel ? nothing : html`<p class="scope" data-adjust-scope>${this.#scopeTitle(target)}</p>`}
      ${step.fields} ${panel ? nothing : step.actions}
    </div>`;
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      ?full-screen=${panel}
      .panelInset=${this.panelInset}
      .heading=${panel ? "" : title}
      .ariaLabel=${panel ? title : ""}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      ${
        panel
          ? html`<wt-full-screen-panel .bodyLabel=${title}>
              <section slot="header">
                <wt-top-bar
                  wrap-heading
                  .heading=${title}
                  .subtitle=${this.#scopeTitle(target)}
                  .backLabel=${editing ? this.panelBackLabel || t("action.back") : t("action.back")}
                  .backDisabled=${this.busy}
                  @wt-back=${() => this.#back()}
                ></wt-top-bar>
              </section>
              ${body}${step.actions}
            </wt-full-screen-panel>`
          : body
      }
    </wt-dialog>`;
  }

  #target(): AdjustTarget | null {
    return this.kind === "comp" && this.extraId !== null
      ? (this.target?.extras?.find((extra) => extra.lineId === this.extraId) ?? null)
      : this.target;
  }

  #count(): string {
    return this.count ?? this.target?.startCount ?? this.target?.quantity ?? "1";
  }

  #compKinds(): CompKind[] {
    const actions = this.#reason()?.actions ?? [];
    return [
      ...(actions.includes("comp") ? ["free" as const] : []),
      ...(actions.includes("discount_percent") ? ["percent" as const] : []),
      ...(actions.includes("discount_amount") ? ["amount" as const] : []),
    ];
  }

  #pickCompKind(): void {
    const kinds = this.#compKinds();
    if (!kinds.includes(this.compKind)) {
      this.compKind = kinds[0] ?? "free";
      this.value = "";
      this.#scope?.changed();
    }
  }

  #reasonLabel(reason: AdjustmentReason): string {
    const kinds = [
      ...(reason.actions.includes("comp") ? [t("comp.free")] : []),
      ...(reason.actions.includes("discount_percent")
        ? [
            reason.maxPercentBp === null
              ? "%"
              : t("comp.up_to").replace(
                  "{value}",
                  formatPercent(reason.maxPercentBp / 100, currentLocale()),
                ),
          ]
        : []),
      ...(reason.actions.includes("discount_amount") ? ["€"] : []),
    ];
    const cap =
      reason.maxAmount === null
        ? ""
        : Number(reason.maxAmount) === 0
          ? " · " + t("comp.needs_approval")
          : " · " + t("comp.bill_cap").replace("{value}", this.#money(reason.maxAmount));
    return `${reason.name} · ${kinds.join(", ")}${cap}`;
  }

  #compLabel(choice?: AdjustmentChoice): string {
    const count =
      choice?.quantity ?? (this.#partial() ? this.#count() : this.#target()?.quantity) ?? "1";
    const action = choice?.action ?? this.#action();
    if (action === "comp") return t("comp.make_free").replace("{n}", count);
    const typed = this.#typedNumber();
    const value =
      action === "discount_percent"
        ? formatPercent(
            choice?.percentBp === undefined ? Number(typed) || 0 : choice.percentBp / 100,
            currentLocale(),
            3,
          )
        : this.#money(choice?.amount ?? (TYPED_AMOUNT.test(typed) ? typed : "0"));
    return t("comp.take_off").replace("{value}", value).replace("{n}", count);
  }

  #compForm(target: AdjustTarget): TemplateResult {
    const own = this.#shownOwnErrors();
    const errors = this.#fieldErrors(own);
    const kinds = this.#compKinds();
    const reason = this.#reason();
    const extras = this.target?.extras ?? [];
    return html` ${this.#reasonChoice(errors.get("reason"))}
      ${
        extras.length === 0
          ? nothing
          : html`<fieldset class="choice" data-adjust-target ?disabled=${this.busy}>
              <legend>${t("comp.what")}</legend>
              <div class="options">
                ${[this.target!, ...extras].map((option) =>
                  this.#radio(
                    "adjustTarget",
                    option.lineId!,
                    option === this.target ? t("comp.whole_dish") : option.name,
                    (this.extraId ?? this.target!.lineId) === option.lineId,
                    () => {
                      this.extraId = option === this.target ? null : option.lineId;
                      this.count = null;
                      this.value = "";
                      this.#changed("quantity");
                    },
                  ),
                )}
              </div>
            </fieldset>`
      }
      ${
        kinds.length < 2
          ? nothing
          : html`<fieldset class="choice" data-discount-kind ?disabled=${this.busy}>
              <legend>${t("comp.how_much")}</legend>
              <div class="options">
                ${kinds.map((kind) =>
                  this.#radio(
                    "discountKind",
                    kind,
                    kind === "free" ? t("comp.free") : kind === "percent" ? "%" : "€",
                    this.compKind === kind,
                    () => {
                      this.compKind = kind;
                      this.value = "";
                      this.#changed("value");
                    },
                  ),
                )}
              </div>
            </fieldset>`
      }
      ${this.compKind === "free" ? nothing : this.#discountFields(errors.get("value"))}
      ${
        !this.#partial()
          ? nothing
          : html`<wt-number-stepper
              name="adjustQuantity"
              .label=${t("adjust.quantity")}
              .value=${this.#count()}
              .min=${1}
              .max=${Number(target.quantity)}
              .disabled=${this.busy}
              .error=${errors.get("quantity") ?? ""}
              .decreaseLabel=${(label: string) => t("action.decrease").replace("{label}", label)}
              .increaseLabel=${(label: string) => t("action.increase").replace("{label}", label)}
              @keydown=${(event: KeyboardEvent) => this.#enter(event)}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                if (this.isConnected && this.active && !this.busy) {
                  this.count = event.detail.value;
                  this.#changed("quantity");
                }
              }}
            ></wt-number-stepper>`
      }
      <wt-input
        name="note"
        autocomplete="off"
        .disabled=${this.busy}
        .maxlength=${500}
        .label=${t("adjust.note")}
        .value=${live(this.note)}
        .required=${reason?.noteRequired === true}
        .error=${errors.get("note") ?? ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (this.isConnected && this.active && !this.busy) {
            this.note = event.detail.value;
            this.#changed("note");
          }
        }}
        @keydown=${(event: KeyboardEvent) => this.#enter(event)}
      ></wt-input>
      ${target.weighed === true ? html`<p class="detail" data-weighed-hint>${codeMessage("adjustment.weighed_partial")}</p>` : nothing}
      <wt-form-actions .error=${this.#bottomMessage(errors)}
        >${this.#closeButton("cancel")}<wt-button
          variant=${reason === undefined ? "secondary" : "primary"}
          data-adjust-continue
          .loading=${this.busy}
          .disabled=${this.busy || reason === undefined || own.size > 0}
          @click=${() => void this.#continue()}
          >${this.#compLabel()}</wt-button
        ></wt-form-actions
      >`;
  }

  #scopeTitle(target: AdjustTarget): string {
    const quantity =
      target.quantity === null ? "" : ` ×${formatDecimalInput(target.quantity, currentLocale())}`;
    return `${target.name}${quantity} · ${this.#money(target.total)}`;
  }

  #closeButton(slot: string): TemplateResult {
    return html`<wt-button
      slot=${slot}
      variant="secondary"
      data-adjust-close
      .disabled=${this.busy}
      @click=${() => this.#cancel()}
    >
      ${t("adjust.close")}
    </wt-button>`;
  }

  #stepActions(error: string, secondary: TemplateResult, primary?: TemplateResult) {
    if (this.panelInset !== undefined)
      return html`<div slot="footer">
        ${formMessage(error)}
        ${primary === undefined ? nothing : html`<wt-foot-button-bar>${primary}</wt-foot-button-bar>`}
      </div>`;
    return html`<wt-form-actions .error=${error}>${secondary}${primary}</wt-form-actions>`;
  }

  #noReasons() {
    return {
      fields: html`<p class="lead" data-no-reasons>${t("adjust.no_reasons")}</p>`,
      actions: this.#stepActions("", this.#closeButton("cancel")),
    };
  }

  #radio(
    name: string,
    value: string,
    label: string,
    checked: boolean,
    pick: () => void,
    opts: { required?: boolean; errorId?: string } = {},
  ): TemplateResult {
    return html`<label class="option">
      <input
        type="radio"
        name=${name}
        .value=${value}
        .checked=${checked}
        ?required=${opts.required === true}
        aria-invalid=${opts.errorId === undefined ? nothing : "true"}
        aria-describedby=${opts.errorId ?? nothing}
        @change=${(event: Event) => {
          event.stopPropagation();
          if (!this.isConnected || !this.active || this.busy) return;
          pick();
        }}
      />
      <span>${label}</span>
    </label>`;
  }

  #form(target: AdjustTarget) {
    const own = this.#shownOwnErrors();
    const errors = this.#fieldErrors(own);
    const bottom = this.#bottomMessage(errors);
    const reason = this.#reason();
    const cancelWording =
      this.kind === "cancel"
        ? html`<p class="lead">
            ${
              target.started === true
                ? t("table.cancel_started")
                : target.kitchenTold === true
                  ? t("table.cancel_extra_told")
                  : t("table.cancel_sent")
            }
          </p>`
        : nothing;
    const fields = html`${cancelWording}
      ${this.#partial() ? this.#quantityChoice(target, errors.get("quantity")) : nothing}
      ${this.kind === "discount" ? this.#discountFields(errors.get("value")) : nothing}
      ${this.#reasonChoice(errors.get("reason"))}
      <wt-input
        name="note"
        autocomplete="off"
        .disabled=${this.busy}
        .maxlength=${500}
        .label=${t("adjust.note")}
        .value=${live(this.note)}
        .required=${reason?.noteRequired === true}
        .error=${errors.get("note") ?? ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (!this.isConnected || !this.active || this.busy) return;
          this.note = event.detail.value;
          this.#changed("note");
        }}
        @keydown=${(event: KeyboardEvent) => this.#enter(event)}
      ></wt-input>`;
    const actions = this.#stepActions(
      bottom,
      this.#closeButton("cancel"),
      html`<wt-button
        variant="primary"
        data-adjust-continue
        .loading=${this.busy}
        .disabled=${this.busy || own.size > 0}
        @click=${() => void this.#continue()}
      >
        ${t(this.panelInset === undefined ? "adjust.continue" : "adjust.review_comp")}
      </wt-button>`,
    );
    return { fields, actions };
  }

  #enter(event: KeyboardEvent): void {
    submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-adjust-continue]"));
  }

  #fieldsetError(which: Field, message: string | undefined): TemplateResult | typeof nothing {
    return message === undefined
      ? nothing
      : html`<p class="field-error" id=${`${which}-error`} data-error-for=${which}>${message}</p>`;
  }

  #quantityChoice(target: AdjustTarget, error: string | undefined): TemplateResult {
    const invalid = error === undefined ? {} : { errorId: "quantity-error" };
    return html`<fieldset class="choice" data-quantity ?disabled=${this.busy}>
      <legend>${t("adjust.quantity")}</legend>
      <div class="options">
        ${this.#radio(
          "quantity",
          "1",
          t("adjust.quantity_one"),
          this.quantity === "1",
          () => {
            this.quantity = "1";
            this.#changed("quantity");
          },
          invalid,
        )}
        ${this.#radio(
          "quantity",
          "all",
          t("adjust.quantity_all").replace("{n}", target.quantity ?? ""),
          this.quantity === "all",
          () => {
            this.quantity = "all";
            this.#changed("quantity");
          },
          invalid,
        )}
      </div>
      ${this.#fieldsetError("quantity", error)}
    </fieldset>`;
  }

  #discountFields(error: string | undefined): TemplateResult {
    const kinds = this.kind === "comp" ? [] : this.#discountKinds();
    const pickKind = (kind: CompKind) => {
      if (!this.isConnected || !this.active || this.busy) return;
      this.discountKind = kind;
      this.value = "";
      if (this.#reason() === undefined) this.reasonId = "";
      this.#changed("value");
    };
    return html`${
      kinds.length > 1
        ? this.panelInset !== undefined
          ? html`<wt-segmented-control
              name="discountKind"
              equal-width
              .label=${t("comp.how_much")}
              .options=${kinds.map((kind) => ({
                value: kind,
                label: t(
                  kind === "free"
                    ? "comp.free"
                    : kind === "percent"
                      ? "comp.a_percentage"
                      : "comp.an_amount",
                ),
              }))}
              .value=${this.discountKind}
              .disabled=${this.busy}
              @wt-change=${(event: CustomEvent<{ value: CompKind }>) => {
                event.stopPropagation();
                pickKind(event.detail.value);
              }}
            ></wt-segmented-control>`
          : html`<fieldset class="choice" data-discount-kind ?disabled=${this.busy}>
              <legend>${t("comp.how_much")}</legend>
              <div class="options">
                ${kinds.map((kind) =>
                  this.#radio(
                    "discountKind",
                    kind,
                    kind === "free" ? t("comp.free") : kind === "percent" ? "%" : "€",
                    this.discountKind === kind,
                    () => pickKind(kind),
                  ),
                )}
              </div>
            </fieldset>`
        : nothing
    }
    ${this.#billFree() ? nothing : this.#valueField(error)}`;
  }

  #valueField(error: string | undefined): TemplateResult {
    const change = (event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      if (!this.isConnected || !this.active || this.busy) return;
      this.value = event.detail.value;
      this.#changed("value");
    };
    const percent = (this.kind === "comp" ? this.compKind : this.discountKind) === "percent";
    const entry = amountEntry({
      name: percent ? "percent" : "amount",
      label: t(percent ? "adjust.percent" : "adjust.amount"),
      ...(percent ? { unit: "%" } : {}),
      required: true,
      value: this.value,
      error: error ?? "",
      disabled: this.busy,
      change,
      keydown: (event) => this.#enter(event),
      enter: () => pressIfEnabled(this.shadowRoot!.querySelector("[data-adjust-continue]")),
    });
    return html`${entry.field}${entry.pad}`;
  }

  #reasonChoice(error: string | undefined): TemplateResult {
    const panel = this.panelInset !== undefined;
    const invalid = { required: true, ...(error === undefined ? {} : { errorId: "reason-error" }) };
    const pick = (reason: AdjustmentReason) => {
      if (!this.isConnected || !this.active || this.busy) return;
      this.reasonId = reason.id;
      if (this.kind === "comp") this.#pickCompKind();
      this.#changed("reason");
    };
    return html`<fieldset
      class="choice"
      data-reasons
      ?disabled=${this.busy}
      aria-describedby=${panel ? (invalid.errorId ?? nothing) : nothing}
    >
      <legend>
        ${t("adjust.reason")}<span class="required" data-reason-required aria-hidden="true">*</span>
      </legend>
      <div class=${panel ? "reason-tiles" : "options"}>
        ${this.#offered().map((reason) =>
          panel
            ? html`<wt-choice-tile
                data-reason=${reason.id}
                check-position="start"
                .label=${reason.name}
                .selected=${this.reasonId === reason.id}
                .disabled=${this.busy}
                aria-invalid=${error === undefined ? nothing : "true"}
                @click=${() => pick(reason)}
              ></wt-choice-tile>`
            : this.#radio(
                "reason",
                reason.id,
                this.kind === "comp" ? this.#reasonLabel(reason) : reason.name,
                this.reasonId === reason.id,
                () => pick(reason),
                invalid,
              ),
        )}
      </div>
      ${this.#fieldsetError("reason", error)}
    </fieldset>`;
  }

  #confirmStep(preview: AdjustmentPreview, choice: AdjustmentChoice) {
    const reason = this.reasons.find((candidate) => candidate.id === choice.reasonId);
    const bottom = this.#bottomMessage(new Map());
    const asked =
      choice.amount !== undefined &&
      compareDecimal(decimal(choice.amount), decimal(preview.reduction)) !== 0
        ? html`<p class="detail" data-nearest>
            ${t("adjust.nearest")
              .replace("{amount}", () => this.#money(preview.reduction))
              .replace("{asked}", () => this.#money(choice.amount!))}
          </p>`
        : nothing;
    const fields = html`${
        choice.quantity === undefined
          ? nothing
          : html`<p class="detail" data-quantity-shown>
              ${
                this.kind === "comp"
                  ? t("comp.quantity_shown")
                      .replace("{count}", () => choice.quantity!)
                      .replace("{n}", () => this.#target()!.quantity!)
                  : t("adjust.quantity_shown").replace("{n}", () => this.target!.quantity!)
              }
            </p>`
      }
      ${
        reason === undefined
          ? nothing
          : html`<p class="detail">
              ${t("adjust.reason_shown").replace("{reason}", () => reason.name)}
            </p>`
      }
      ${
        choice.note === null
          ? nothing
          : html`<p class="detail">
              ${t("adjust.note_shown").replace("{note}", () => choice.note!)}
            </p>`
      }
      <p class="takes-off" data-takes-off>${this.#billChange(preview)}</p>
      ${
        preview.replaces === undefined
          ? nothing
          : html`<p class="detail" data-replaces>${replacesSentence(preview.replaces)}</p>`
      }
      ${asked}
      ${
        preview.needsApproval === null
          ? nothing
          : html`<p class="approval" data-needs-approval>
              ${this.approvalWords ?? this.#approvalText(preview.needsApproval, reason)}
            </p>`
      }`;
    const actions = this.#stepActions(
      bottom,
      html`<wt-button
        slot="cancel"
        variant="secondary"
        data-adjust-back
        .disabled=${this.busy}
        @click=${() => this.#back()}
      >
        ${t("action.back")}
      </wt-button>`,
      html`<wt-button
        variant=${this.kind === "cancel" ? "danger" : "primary"}
        data-adjust-confirm
        .loading=${this.busy}
        .disabled=${this.busy}
        @click=${() => this.#confirm(choice)}
      >
        ${
          preview.needsApproval !== null
            ? t("adjust.ask_approval")
            : this.panelInset !== undefined
              ? t("adjust.comp_amount").replace("{amount}", this.#money(preview.reduction))
              : this.kind === "comp"
                ? this.#compLabel(choice)
                : t(DO[this.kind])
        }
      </wt-button>`,
    );
    return { fields, actions };
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-adjustment-dialog": TillAdjustmentDialog;
  }
}
