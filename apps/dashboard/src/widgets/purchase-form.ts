import { fieldStyles, requiredMarker, EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  FormFeedback,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { sameValue } from "./product-editor-model.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-price-input.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { regimeName, vatKindName } from "../i18n/domain.js";
import type {
  PurchaseInvoice,
  PurchaseInvoiceInput,
  PurchaseInvoiceLineInput,
  PurchaseInvoicePatch,
  PurchaseRegime,
  PurchaseVatKind,
} from "../api/reporting-api.js";

const REGIMES: readonly PurchaseRegime[] = ["general", "equivalence_surcharge"];
const VAT_KINDS: readonly PurchaseVatKind[] = ["ordinary", "capital"];

export interface UpdatePurchaseDetail {
  id: string;
  patch: PurchaseInvoicePatch;
}

interface LineDraft {
  rate: string;
  base: string;
  tax: string;
  kind: PurchaseVatKind;
}

interface PurchaseDraft {
  supplierTaxId: string;
  supplierName: string;
  supplierInvoiceNumber: string;
  issuedOn: string;
  receivedOn: string;
  total: string;
  regime: PurchaseRegime;
  deductibleProportion: string;
  note: string;
  lines: LineDraft[];
}

function snapshot(value: PurchaseDraft): PurchaseDraft {
  return { ...value, lines: value.lines.map((line) => ({ ...line })) };
}

function numericValue(raw: string): string {
  if (!DECIMAL.test(raw)) return raw;
  const [whole, fraction = ""] = raw.split(".");
  const significant = fraction.replace(/0+$/, "");
  return significant ? `${whole}.${significant}` : whole!;
}

function comparable(value: PurchaseDraft) {
  return {
    ...value,
    total: numericValue(value.total),
    deductibleProportion: numericValue(value.deductibleProportion),
    note: value.note.trim() === "" ? null : value.note,
    lines: value.lines.map((line) => ({
      ...line,
      rate: numericValue(line.rate),
      base: numericValue(line.base),
      tax: numericValue(line.tax),
    })),
  };
}

function blankLine(): LineDraft {
  return { rate: "", base: "", tax: "", kind: "ordinary" };
}

type HeaderField =
  | "supplierTaxId"
  | "supplierName"
  | "supplierInvoiceNumber"
  | "issuedOn"
  | "receivedOn"
  | "total"
  | "deductibleProportion"
  | "note";

/** Each header field's key in this form's errors: the `data-test` of the field that shows it. */
const HEADER_KEYS: Record<HeaderField, string> = {
  supplierTaxId: "supplier-tax-id",
  supplierName: "supplier-name",
  supplierInvoiceNumber: "supplier-invoice-number",
  issuedOn: "issued-on",
  receivedOn: "received-on",
  total: "total",
  deductibleProportion: "deductible-proportion",
  note: "note",
};

/** Keyed like the form's own errors — a field's `data-test`, or `lines` for the VAT breakdown —
 * plus `_form`, which is shown in the bottom message alone. */
export type PurchaseFormErrors = Record<string, string>;

/** A refused purchase write, keyed by this form's fields. A line's refusal names no line, so it
 * goes to the form. */
export function purchaseRefusalErrors(error: unknown): PurchaseFormErrors {
  const code = codeOf(error);
  const message = codeMessage(code);
  if (code === "purchase.duplicate")
    return { "supplier-tax-id": message, "supplier-invoice-number": message };
  const params = (error as { params?: { field?: unknown; reason?: unknown } }).params ?? {};
  if (code === "management.request_invalid" && typeof params.field === "string") {
    const key = (HEADER_KEYS as Record<string, string>)[params.field];
    if (key !== undefined) return { [key]: message };
  }
  if (code === "purchase.invalid" && params.reason === "proportion_out_of_range")
    return { "deductible-proportion": message };
  if (code === "purchase.invalid" && params.reason === "no_lines") return { lines: message };
  return { _form: message };
}

/**
 * Accepts the literals `@waitron/shared`'s `decimal()` accepts, apart from the SIGN: `decimal()` also
 * accepts a leading minus, and this pattern does not. The op checks the proportion and each line's
 * base, tax and rate, so the header's gross total is the one amount nothing on the server screens
 * for sign.
 */
const DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

function validAmount(value: string): boolean {
  return inRange(value, 0, Infinity) && (value.split(".")[1]?.length ?? 0) <= 2;
}

function inRange(value: string, min: number, max: number): boolean {
  if (!DECIMAL.test(value)) return false;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max;
}

/**
 * The form does NOT call the API and does NOT close itself on confirm — the screen closes it on a
 * successful write, so a rejected write leaves the entered values in place.
 */
@customElement("dashboard-purchase-form")
export class PurchaseForm extends LitElement {
  static override styles = [
    baseStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }
      .purchase-field {
        display: block;
        margin-bottom: var(--wt-space-4);
      }
      .lines-title {
        margin: var(--wt-space-4) 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text);
      }
      .lines-title.invalid {
        color: var(--wt-color-danger);
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--wt-space-2);
        margin-bottom: var(--wt-space-3);
        padding-bottom: var(--wt-space-3);
        border-bottom: 1px solid var(--wt-color-border);
      }
      .line-field {
        flex: 1;
      }
      .line > wt-button {
        display: inline-flex;
        align-items: center;
        height: var(--wt-field-height);
      }
      /* A money field's amount box never shrinks below its amount and sign, and the VAT type never
         below the name it shows, so a narrow line wraps them rather than overlapping or cutting. */
      wt-price-input.line-field:not([unit]) {
        min-width: min-content;
      }
      wt-combobox.line-field {
        min-width: max-content;
      }
      .lines-feedback {
        margin-block: 0 var(--wt-space-3);
      }
      .number-warning {
        color: var(--wt-color-text);
        margin: 0 0 var(--wt-space-3);
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;

  @property({ attribute: false }) opener: HTMLElement | null = null;
  @property({ attribute: false }) invoice: PurchaseInvoice | null = null;

  @property({ attribute: false }) invoices: readonly PurchaseInvoice[] = [];

  @property({ type: Boolean }) busy = false;

  @property({ attribute: false }) fieldErrors: PurchaseFormErrors = {};

  @state() private supplierTaxId = "";
  @state() private supplierName = "";
  @state() private supplierInvoiceNumber = "";
  @state() private issuedOn = "";
  @state() private receivedOn = "";
  @state() private total = "";
  @state() private regime: PurchaseRegime = "general";
  @state() private deductibleProportion = "100.00";
  @state() private note = "";
  @state() private lines: LineDraft[] = [blankLine()];
  readonly #feedback = new FormFeedback(this);

  #identity: string | null | undefined;
  #opening = {};
  #submitted?: PurchaseDraft;
  #scope?: DraftScope<PurchaseDraft>;
  #baseline?: PurchaseDraft;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#disposeDraft();
    this.#opening = {};
    super.disconnectedCallback();
  }

  #disposeDraft(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  #value(): PurchaseDraft {
    return {
      supplierTaxId: this.supplierTaxId,
      supplierName: this.supplierName,
      supplierInvoiceNumber: this.supplierInvoiceNumber,
      issuedOn: this.issuedOn,
      receivedOn: this.receivedOn,
      total: this.total,
      regime: this.regime,
      deductibleProportion: this.deductibleProportion,
      note: this.note,
      lines: this.lines,
    };
  }

  writeCompletion(): () => boolean {
    const opening = this.#opening;
    const scope = this.#scope;
    const submitted = this.#submitted;
    return () => {
      if (!this.isConnected || !this.open || opening !== this.#opening) return false;
      if (submitted) {
        this.#baseline = snapshot(submitted);
        scope?.commit(submitted);
        if (scope?.isDirty()) return false;
      }
      this.#disposeDraft();
      this.shadowRoot!.querySelector("wt-dialog")!.closeAfter("saved");
      this.open = false;
      return true;
    };
  }

  override willUpdate(changed: PropertyValues): void {
    const identity = this.invoice?.id ?? null;
    const reopened = identity !== this.#identity || (changed.has("open") && this.open);
    if (changed.has("fieldErrors") || reopened) this.#feedback.newRefusal();
    if (reopened) {
      this.#disposeDraft();
      this.#identity = identity;
      this.#opening = {};
      this.#submitted = undefined;
      this.#baseline = undefined;
      const inv = this.invoice;
      this.supplierTaxId = inv?.supplierTaxId ?? "";
      this.supplierName = inv?.supplierName ?? "";
      this.supplierInvoiceNumber = inv?.supplierInvoiceNumber ?? "";
      this.issuedOn = inv?.issuedOn ?? "";
      this.receivedOn = inv?.receivedOn ?? "";
      this.total = inv?.total ?? "";
      this.regime = inv?.regime ?? "general";
      this.deductibleProportion = inv?.deductibleProportion ?? "100.00";
      this.note = inv?.note ?? "";
      this.lines = inv
        ? inv.lines.map((l) => ({ rate: l.rate, base: l.base, tax: l.tax, kind: l.kind }))
        : [blankLine()];
      this.#feedback.reset();
    }
    if (!this.open) this.#disposeDraft();
    else if (this.isConnected && !this.#scope) {
      this.#baseline ??= snapshot(this.#value());
      const { coordinator, scope } = draftScopeFor<PurchaseDraft>(this, {
        id: this,
        current: () => this.#value(),
        snapshot,
        equal: (a, b) => sameValue(comparable(a), comparable(b)),
        restore: (value) => {
          this.supplierTaxId = value.supplierTaxId;
          this.supplierName = value.supplierName;
          this.supplierInvoiceNumber = value.supplierInvoiceNumber;
          this.issuedOn = value.issuedOn;
          this.receivedOn = value.receivedOn;
          this.total = value.total;
          this.regime = value.regime;
          this.deductibleProportion = value.deductibleProportion;
          this.note = value.note;
          this.lines = value.lines;
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.#baseline);
    }
  }

  protected override updated(changed: PropertyValues): void {
    if (changed.has("fieldErrors") && this.#fieldKeys(this.fieldErrors).length > 0)
      void focusFirstInvalid(this.shadowRoot!);
  }

  #dismiss(...keys: string[]): void {
    this.#feedback.dismiss(...keys);
  }

  #onFieldChange(event: CustomEvent<{ value: string }>, field: HeaderField): void {
    event.stopPropagation();
    if (this.busy) return;
    this[field] = event.detail.value;
    if (field === "total" || field === "deductibleProportion")
      this.#feedback.editNumber(HEADER_KEYS[field]);
    const pair = ["supplier-tax-id", "supplier-invoice-number"];
    this.#dismiss(
      ...(pair.includes(HEADER_KEYS[field]) && pair.every((key) => this.fieldErrors[key])
        ? pair
        : [HEADER_KEYS[field]]),
    );
    this.#scope?.changed();
  }

  #onRegimeChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (this.busy) return;
    this.regime = event.detail.value as PurchaseRegime;
    this.#scope?.changed();
  }

  #onLineFieldChange(
    event: CustomEvent<{ value: string }>,
    index: number,
    field: "rate" | "base" | "tax",
  ): void {
    event.stopPropagation();
    if (this.busy) return;
    this.lines = this.lines.map((line, i) =>
      i === index ? { ...line, [field]: event.detail.value } : line,
    );
    this.#feedback.editNumber(`line-${field}-${index}`);
    this.#scope?.changed();
  }

  #onLineKindChange(event: CustomEvent<{ value: string }>, index: number): void {
    event.stopPropagation();
    if (this.busy) return;
    const kind = event.detail.value as PurchaseVatKind;
    this.lines = this.lines.map((line, i) => (i === index ? { ...line, kind } : line));
    this.#scope?.changed();
  }

  #addLine(): void {
    if (this.busy) return;
    this.lines = [...this.lines, blankLine()];
    this.#dismiss("lines");
    this.#scope?.changed();
  }

  #removeLine(index: number): void {
    if (this.busy) return;
    for (const field of ["rate", "base", "tax"]) {
      this.#feedback.forgetNumber(`line-${field}-${index}`);
      for (let i = index + 1; i < this.lines.length; i++)
        this.#feedback.moveNumber(`line-${field}-${i}`, `line-${field}-${i - 1}`);
    }
    this.lines = this.lines.filter((_, i) => i !== index);
    this.#scope?.changed();
  }

  /** Every invalid field's message, keyed by the field's `data-test`; `lines` is the breakdown. */
  #validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const [field, value] of [
      ["supplier-tax-id", this.supplierTaxId],
      ["supplier-name", this.supplierName],
      ["supplier-invoice-number", this.supplierInvoiceNumber],
      ["issued-on", this.issuedOn],
      ["received-on", this.receivedOn],
    ] as const)
      if (!value.trim()) errors[field] = EMPTY_REQUIRED;
    const amount = (value: string) =>
      value.trim() ? t("purchase.amount_invalid") : EMPTY_REQUIRED;
    const percentage = (value: string) =>
      value.trim() ? t("purchase.percentage_invalid") : EMPTY_REQUIRED;
    if (!validAmount(this.total)) errors.total = amount(this.total);
    if (!inRange(this.deductibleProportion, 0, 100))
      errors["deductible-proportion"] = percentage(this.deductibleProportion);
    if (this.lines.length === 0) errors.lines = EMPTY_REQUIRED;
    this.lines.forEach((line, index) => {
      if (!inRange(line.rate, 0, 100)) errors[`line-rate-${index}`] = percentage(line.rate);
      if (!validAmount(line.base)) errors[`line-base-${index}`] = amount(line.base);
      if (!validAmount(line.tax)) errors[`line-tax-${index}`] = amount(line.tax);
    });
    return errors;
  }

  /** The keys of `errors` held by a field; every other key belongs to the bottom message. */
  #fieldKeys(errors: PurchaseFormErrors): string[] {
    return Object.keys(errors).filter((key) => key !== "_form" && errors[key]);
  }

  #errors(invalid: PurchaseFormErrors): PurchaseFormErrors {
    const refused = this.#feedback.remaining(this.fieldErrors);
    return { ...refused, ...invalid };
  }

  #confirm(event: Event): void {
    event.stopPropagation();
    if (this.busy || saveActionState(this.#scope).unchanged) return;
    this.#feedback.press(...Object.keys(this.fieldErrors));
    if (Object.keys(this.#validate()).length > 0) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }

    this.#submitted = snapshot(this.#value());
    const header = {
      supplierTaxId: this.supplierTaxId,
      supplierName: this.supplierName,
      supplierInvoiceNumber: this.supplierInvoiceNumber,
      issuedOn: this.issuedOn,
      receivedOn: this.receivedOn,
      total: this.total,
      regime: this.regime,
      deductibleProportion: this.deductibleProportion,
      note: this.note.trim() === "" ? null : this.note,
    };
    const lines: PurchaseInvoiceLineInput[] = this.lines.map((l) => ({
      rate: l.rate,
      base: l.base,
      tax: l.tax,
      kind: l.kind,
    }));

    if (this.invoice) {
      this.dispatchEvent(
        new CustomEvent<UpdatePurchaseDetail>("update-purchase", {
          detail: { id: this.invoice.id, patch: { header, lines } },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }
    this.dispatchEvent(
      new CustomEvent<PurchaseInvoiceInput>("create-purchase", {
        detail: { header, lines },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Deliberately does not `stopPropagation`: the composed `wt-close` must bubble on to the screen
   * (the owner of the open state). */
  #onClose(): void {
    this.#disposeDraft();
    this.open = false;
  }

  #renderLine(line: LineDraft, index: number, errors: Record<string, string>) {
    return html`<div class="line" data-test=${`line-${index}`}>
      <wt-price-input
        class="line-field"
        ?disabled=${this.busy}
        name=${`line-${index}-rate`}
        fixed-unit
        unit="%"
        decimal-locale=${currentLocale()}
        data-test=${`line-rate-${index}`}
        label=${t("purchase.line_rate")}
        required
        error=${errors[`line-rate-${index}`] ?? ""}
        .value=${line.rate}
        @focusout=${() => this.#feedback.leaveNumber(`line-rate-${index}`)}
        @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onLineFieldChange(e, index, "rate")}
      ></wt-price-input>
      <wt-price-input
        class="line-field"
        ?disabled=${this.busy}
        fixed-unit
        locale=${currentLocale()}
        name=${`line-${index}-base`}
        data-test=${`line-base-${index}`}
        label=${t("purchase.line_base")}
        required
        error=${errors[`line-base-${index}`] ?? ""}
        .value=${line.base}
        @focusout=${() => this.#feedback.leaveNumber(`line-base-${index}`)}
        @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onLineFieldChange(e, index, "base")}
      ></wt-price-input>
      <wt-price-input
        class="line-field"
        ?disabled=${this.busy}
        fixed-unit
        locale=${currentLocale()}
        name=${`line-${index}-tax`}
        data-test=${`line-tax-${index}`}
        label=${t("purchase.line_tax")}
        required
        error=${errors[`line-tax-${index}`] ?? ""}
        .value=${line.tax}
        @focusout=${() => this.#feedback.leaveNumber(`line-tax-${index}`)}
        @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onLineFieldChange(e, index, "tax")}
      ></wt-price-input>
      <wt-combobox
        class="line-field"
        ?disabled=${this.busy}
        name=${`line-${index}-kind`}
        data-test=${`line-kind-${index}`}
        label=${t("purchase.line_kind")}
        search="auto"
        searchPlaceholder=${t("categories.combobox_search")}
        noResultsLabel=${t("categories.combobox_no_results")}
        .options=${VAT_KINDS.map((k) => ({ value: k, label: vatKindName(k) }))}
        .value=${line.kind}
        @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onLineKindChange(e, index)}
      ></wt-combobox>
      <wt-button
        size="sm"
        variant="danger"
        data-test=${`remove-line-${index}`}
        ?disabled=${this.busy}
        aria-label=${`${t("purchase.remove_line")} ${index + 1}`}
        @click=${() => this.#removeLine(index)}
        >${t("purchase.remove_line")}</wt-button
      >
    </div>`;
  }

  #reusedYears(): string[] {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.issuedOn)) return [];
    const year = this.issuedOn.slice(0, 4);
    return [
      ...new Set(
        this.invoices
          .filter(
            (invoice) =>
              invoice.id !== this.invoice?.id &&
              invoice.supplierTaxId === this.supplierTaxId &&
              invoice.supplierInvoiceNumber === this.supplierInvoiceNumber &&
              invoice.issuedOn.slice(0, 4) !== year,
          )
          .map((invoice) => invoice.issuedOn.slice(0, 4)),
      ),
    ].sort();
  }

  override render() {
    const validation = this.#feedback.validation(this.#validate());
    const s = saveActionState(this.#scope);
    const errors = this.#errors(validation);
    const bottom = this.#feedback.message(errors, new Set(this.#fieldKeys(errors)));
    return html`
      <wt-dialog
        @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]"))}
        heading=${this.invoice ? t("purchase.edit") : t("purchase.new")}
        .open=${this.open}
        .opener=${this.opener}
        .dismissible=${!this.busy}
        .beforeClose=${this.#leave ? this.#beforeClose : undefined}
        @wt-close=${() => this.#onClose()}
      >
        <wt-input
          class="purchase-field"
          ?disabled=${this.busy}
          name="supplier-tax-id"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          data-test="supplier-tax-id"
          required
          error=${errors["supplier-tax-id"] ?? ""}
          label=${t("purchase.supplier_tax_id")}
          .value=${this.supplierTaxId}
          @wt-change=${(e: CustomEvent<{ value: string }>) =>
            this.#onFieldChange(e, "supplierTaxId")}
        ></wt-input>
        <wt-input
          class="purchase-field"
          ?disabled=${this.busy}
          name="supplier-name"
          data-test="supplier-name"
          required
          error=${errors["supplier-name"] ?? ""}
          label=${t("purchase.supplier_name")}
          .value=${this.supplierName}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "supplierName")}
        ></wt-input>
        <wt-input
          class="purchase-field"
          ?disabled=${this.busy}
          name="supplier-invoice-number"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          data-test="supplier-invoice-number"
          required
          error=${errors["supplier-invoice-number"] ?? ""}
          label=${t("purchase.supplier_invoice_number")}
          .value=${this.supplierInvoiceNumber}
          @wt-change=${(e: CustomEvent<{ value: string }>) =>
            this.#onFieldChange(e, "supplierInvoiceNumber")}
        ></wt-input>
        ${this.#reusedYears().map((year) => html`<p class="number-warning" role="status" data-test="number-year-warning">${t("purchase.number_used_in_year").replace("{year}", year)}</p>`)}
        <wt-input
          class="purchase-field"
          ?disabled=${this.busy}
          type="date"
          .badInputMessage=${t("attendance_export.invalid_date")}
          name="issued-on"
          data-test="issued-on"
          required
          error=${errors["issued-on"] ?? ""}
          label=${t("purchase.issued_on")}
          .value=${this.issuedOn}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "issuedOn")}
        ></wt-input>
        <wt-input
          class="purchase-field"
          ?disabled=${this.busy}
          type="date"
          .badInputMessage=${t("attendance_export.invalid_date")}
          name="received-on"
          data-test="received-on"
          required
          error=${errors["received-on"] ?? ""}
          label=${t("purchase.received_on")}
          .value=${this.receivedOn}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "receivedOn")}
        ></wt-input>
        <wt-price-input
          class="purchase-field"
          ?disabled=${this.busy}
          fixed-unit
          locale=${currentLocale()}
          name="total"
          data-test="total"
          required
          error=${errors["total"] ?? ""}
          label=${t("purchase.total")}
          .value=${this.total}
          @focusout=${() => this.#feedback.leaveNumber("total")}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "total")}
        ></wt-price-input>
        <wt-combobox
          class="purchase-field"
          ?disabled=${this.busy}
          name="regime"
          data-test="regime"
          label=${t("purchase.regime")}
          search="auto"
          searchPlaceholder=${t("categories.combobox_search")}
          noResultsLabel=${t("categories.combobox_no_results")}
          .options=${REGIMES.map((r) => ({ value: r, label: regimeName(r) }))}
          .value=${this.regime}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onRegimeChange(e)}
        ></wt-combobox>
        <wt-price-input
          class="purchase-field"
          ?disabled=${this.busy}
          name="deductible-proportion"
          fixed-unit
          unit="%"
          decimal-locale=${currentLocale()}
          data-test="deductible-proportion"
          required
          error=${errors["deductible-proportion"] ?? ""}
          label=${t("purchase.deductible_proportion")}
          .value=${this.deductibleProportion}
          @focusout=${() => this.#feedback.leaveNumber("deductible-proportion")}
          @wt-change=${(e: CustomEvent<{ value: string }>) =>
            this.#onFieldChange(e, "deductibleProportion")}
        ></wt-price-input>
        <wt-input
          class="purchase-field"
          ?disabled=${this.busy}
          name="note"
          data-test="note"
          error=${errors["note"] ?? ""}
          label=${t("purchase.note")}
          .value=${this.note}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "note")}
        ></wt-input>

        <h3 class=${errors.lines ? "lines-title invalid" : "lines-title"}>
          ${t("purchase.lines")}${requiredMarker(true)}
        </h3>
        ${
          errors.lines && errors.lines !== EMPTY_REQUIRED
            ? html`<p class="error lines-feedback" data-test="lines-error">${errors.lines}</p>`
            : nothing
        }
        ${this.lines.map((line, i) => this.#renderLine(line, i, errors))}
        <wt-button
          size="sm"
          variant="secondary"
          data-test="add-line"
          aria-invalid=${errors.lines ? "true" : nothing}
          aria-description=${this.lines.length === 0 ? codeMessage("purchase.lines_required") : nothing}
          ?disabled=${this.busy}
          @click=${() => this.#addLine()}
          >${t("purchase.add_line")}</wt-button
        >

        <wt-form-actions slot="footer" .error=${bottom}>
          <wt-button
            slot="cancel"
            variant="secondary"
            data-test="cancel"
            ?disabled=${this.busy}
            @click=${() => void this.shadowRoot!.querySelector("wt-dialog")!.requestClose("cancel")}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            variant=${s.variant}
            data-test="confirm"
            ?disabled=${s.unchanged || this.busy || Object.keys(validation).length > 0}
            @click=${(e: Event) => this.#confirm(e)}
            >${t("action.save")}</wt-button
          >
        </wt-form-actions>
      </wt-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-purchase-form": PurchaseForm;
  }
}
