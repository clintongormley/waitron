import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { DirectiveResult } from "lit/directive.js";
import { live } from "lit/directives/live.js";
import { ref } from "lit/directives/ref.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import type { ComboboxOption } from "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "./equipment-scanner.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import { equipmentOption, savedChoiceOption } from "./equipment-labels.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { failedReadPanel, fieldLoading, firstReadNoticeStyles } from "./first-read-notice.js";
import { carriedText, currentLocale, t } from "../i18n/t.js";
import type { DeviceEquipment, EquipmentItem, EquipmentRole } from "../api/device-session-api.js";
import type { EquipmentCode } from "../state/equipment-nfc.js";
import {
  type PayPrinter,
  payPrinterOf,
  payReaderOf,
  printerChoices,
  readerChoices,
} from "../state/pay-equipment.js";

/** What the row and the device sheet say under the receipt printer field when the receipt cannot
 * print now; the payment still goes ahead (design default 19). */
export function printerWarning(printer: PayPrinter): string | null {
  if (printer.kind === "switched_off")
    return t("pay_equipment.printer_switched_off").replace("{item}", () => printer.name);
  return printer.kind === "unset" ? t("pay_equipment.printer_none") : null;
}

export interface PayEquipmentPick {
  role: EquipmentRole;
  id: string;
  takeOver: boolean;
}

/** What a sticker's tap or scan did, shown inside an open pay sheet. */
export interface PayNotice {
  lateDecline?: true;
  message: string;
  tone: "info" | "refusal";
  /** Outside Pay this refusal belongs to the page, not the equipment toast. */
  scanUnavailable?: true;
  stays?: true;
}

export function payLine(message: TemplateResult, slot?: string) {
  return slot === "footer"
    ? html`<wt-form-actions slot="footer" .error=${message}></wt-form-actions>`
    : formMessage(message, slot);
}

export function payRefusal(notice: PayNotice | null, slot?: string) {
  return notice?.tone === "refusal"
    ? payLine(html`<span data-pay-notice>${notice.message}</span>`, slot)
    : nothing;
}

export function payNotice(notice: PayNotice | null): TemplateResult | typeof nothing {
  return notice?.tone === "info"
    ? html`<p class="pay-notice" role="status" data-pay-notice>
        <wt-icon name="check" aria-hidden="true"></wt-icon>${notice.message}
      </p>`
    : nothing;
}

export function readerButtonLabel(reader: string, amount: string): string {
  return t("bill_pay.take_on_reader")
    .replace("{amount}", () => amount)
    .replace("{reader}", () => reader);
}

export const paymentSlipStyles = css`
  .payment-slip-answer {
    color: var(--wt-color-text-muted);
  }
`;

export const payNoticeStyles = css`
  ${formMessageStyles}
  .pay-notice {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin: 0;
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-tab-ready-tint);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }
  .pay-notice wt-icon {
    flex: none;
    color: var(--wt-color-success);
  }
`;

/** A pay sheet's view: what scrolls in its body, and the buttons kept in view at its foot. */
export interface SheetView {
  body: TemplateResult | typeof nothing;
  actions: TemplateResult | typeof nothing;
}

/**
 * The camera a pay sheet shows in place of its body after the row's QR: either kind of sticker is
 * read, and `pay-equipment-sticker` carries it to the app, which sends it as an NFC tap.
 */
export function payScanView(
  host: HTMLElement,
  back: () => void,
  notice: PayNotice | null,
  scanned = back,
): SheetView {
  const body = html`<p data-pay-scan-heading><b>${t("equipment.scan_qr")}</b></p>
    <till-equipment-scanner
      kind="any"
      @equipment-scanned=${(event: CustomEvent<EquipmentCode>) => {
        event.stopPropagation();
        scanned();
        host.dispatchEvent(
          new CustomEvent<EquipmentCode>("pay-equipment-sticker", {
            detail: { kind: event.detail.kind, id: event.detail.id },
            bubbles: true,
            composed: true,
          }),
        );
      }}
    ></till-equipment-scanner>
    ${payNotice(notice)}`;
  return {
    body,
    actions: html`<wt-form-actions slot="footer">
      <wt-button variant="secondary" data-pay-scan-back @click=${back}>
        ${t("pay_equipment.scan_back")}
      </wt-button>
    </wt-form-actions>`,
  };
}

type EquipmentRowSource = Pick<
  TillBillPayDialog,
  | "equipment"
  | "retryEquipment"
  | "equipmentSaving"
  | "equipmentErrors"
  | "readerReason"
  | "readerHint"
  | "canScan"
  | "nfcPermission"
  | "busy"
  | "confirmationLocked"
  | "fixedReader"
>;

export function payEquipmentRow(
  source: EquipmentRowSource,
  cardRequired: boolean,
  open: boolean,
  toggle: (open: boolean) => void,
  startScan: () => void,
): TemplateResult {
  return html`<till-pay-equipment
    .equipment=${source.equipment}
    .retryEquipment=${source.retryEquipment}
    .cardRequired=${cardRequired}
    .open=${open}
    .saving=${source.equipmentSaving}
    .fieldErrors=${source.equipmentErrors}
    .readerReason=${source.readerReason}
    .readerHint=${source.readerHint}
    .canScan=${source.canScan}
    .askNfc=${source.nfcPermission === "prompt"}
    .disabled=${source.busy || source.confirmationLocked}
    .fixedReader=${source.fixedReader}
    @pay-equipment-toggle=${(event: CustomEvent<{ open: boolean }>) => toggle(event.detail.open)}
    @pay-equipment-qr=${startScan}
  ></till-pay-equipment>`;
}

/**
 * The pay sheet's folded "reader and printer" row: closed, a line naming both with Cambiar; opened,
 * the two drop-downs. It only shows and asks; the parent owns `open` and sends every change.
 */
@customElement("till-pay-equipment")
export class TillPayEquipment extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }

      .row {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
      }

      .line {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .text {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }

      [data-pay-equipment-summary]:has(.field-loading) {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }

      [data-pay-equipment-summary] .field-loading {
        flex: 1;
        min-inline-size: 0;
        min-block-size: 1lh;
      }

      [data-pay-equipment-summary] wt-placeholder {
        min-block-size: 0;
        block-size: 1lh;
      }

      .heading {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      :host([open]) .heading {
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }

      .buttons {
        display: flex;
        flex: none;
        gap: var(--wt-space-2);
      }

      .note {
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .warning {
        margin: var(--wt-space-1) 0 0;
        padding-inline-start: var(--wt-space-2);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
        font-size: var(--wt-font-size-sm);
        overflow-wrap: anywhere;
      }

      .reason {
        margin: 0 0 var(--wt-space-3);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-warning);
        border-radius: var(--wt-radius-md);
        overflow-wrap: anywhere;
      }

      .reason p {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
      }

      .reason .hint {
        margin-top: var(--wt-space-1);
        font-weight: var(--wt-font-weight-normal);
      }

      .question {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        padding-top: var(--wt-space-3);
        border-top: 1px solid var(--wt-color-border);
      }

      .question-title {
        font-weight: var(--wt-font-weight-bold);
      }

      .question p {
        margin: 0;
        overflow-wrap: anywhere;
      }

      .question-buttons {
        display: flex;
        gap: var(--wt-space-2);
        justify-content: flex-end;
      }
    `,
  ];

  @property({ attribute: false }) retryEquipment?: () => Promise<boolean>;
  @property({ attribute: false }) equipment: DeviceEquipment | null = null;
  /** A card is the payment method, so the reader is required. */
  @property({ type: Boolean }) cardRequired = false;
  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) saving: { role: EquipmentRole; id: string } | null = null;
  @property({ attribute: false }) fieldErrors: Partial<Record<EquipmentRole, string>> = {};
  /** Why this device no longer has the reader it had, shown above the row. */
  @property({ attribute: false }) readerReason: string | null = null;
  /** What to do about it, under the reason, inside its box. */
  @property({ attribute: false }) readerHint: string | null = null;
  @property({ type: Boolean }) canScan = false;
  @property({ type: Boolean }) askNfc = false;
  @property({ type: Boolean }) disabled = false;
  /** A practice payment label: shown, never chosen. */
  @property({ attribute: false }) fixedReader: { id?: string; name: string } | null = null;
  @state() private asking: { role: EquipmentRole; item: EquipmentItem } | null = null;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && !this.open) this.asking = null;
  }

  #emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }));
  }

  readonly #read = new FirstListRead(this, () => this.equipment === null && !this.retryEquipment, {
    locale: currentLocale,
  });

  #summary(): TemplateResult {
    if (this.equipment === null)
      return html`${this.fixedReader === null ? nothing : html`<b>${this.fixedReader.name}</b>`}${fieldLoading(this.#read.view)}`;
    const reader = payReaderOf(this.equipment);
    const readerName = this.fixedReader?.name ?? (reader.kind === "ready" ? reader.name : null);
    const printer = payPrinterOf(this.equipment);
    let ticket: TemplateResult;
    if (printer.kind === "ready") {
      const [before, after = ""] = t("pay_equipment.ticket_at").split("{printer}");
      ticket = html`${before}<b>${printer.name}</b>${after}`;
    } else {
      ticket = html`${t(
        printer.kind === "none_listed" ? "pay_equipment.no_ticket" : "pay_equipment.no_printer",
      )}`;
    }
    return html`${readerName === null ? t("pay_equipment.no_reader") : html`<b>${readerName}</b>`} ·
    ${ticket}`;
  }

  #buttons(): TemplateResult {
    return html`<div class="buttons">
      ${
        this.askNfc
          ? html`<wt-button
              data-pay-nfc
              variant="secondary"
              size="sm"
              aria-label=${t("equipment.nfc_allow")}
              ?disabled=${this.disabled}
              @click=${() => this.#emit("pay-equipment-nfc", {})}
              >NFC</wt-button
            >`
          : nothing
      }
      ${
        this.canScan
          ? html`<wt-button
              data-pay-qr
              variant="secondary"
              size="sm"
              aria-label=${t("equipment.scan_qr")}
              ?disabled=${this.disabled}
              @click=${() => this.#emit("pay-equipment-qr", {})}
              >${t("pay_equipment.qr")}</wt-button
            >`
          : nothing
      }
      ${
        this.open
          ? nothing
          : html`<wt-button
              data-pay-equipment-change
              variant="secondary"
              size="sm"
              ?disabled=${this.disabled}
              @click=${() => this.#emit("pay-equipment-toggle", { open: true })}
              >${t("pay_equipment.change")}</wt-button
            >`
      }
    </div>`;
  }

  #onPick(role: EquipmentRole, shown: string, choices: EquipmentItem[], value: string): void {
    if (this.asking?.role === role) this.asking = null;
    if (value === "" || value === shown) return;
    const picked = choices.find((choice) => choice.id === value);
    if (picked?.heldBy && !picked.busy) {
      this.asking = { role, item: picked };
      return;
    }
    this.#emit<PayEquipmentPick>("pay-equipment-pick", { role, id: value, takeOver: false });
  }

  #field(
    role: EquipmentRole,
    ready: { id: string; name: string } | null,
    choices: EquipmentItem[],
    warning: string | null = null,
  ): TemplateResult {
    const reader = role === "card_terminal";
    const saving = this.saving?.role === role ? this.saving : null;
    const current = ready?.id ?? "";
    const value = saving?.id ?? current;
    const options: ComboboxOption[] = choices.map((choice) => ({
      ...equipmentOption(role, choice),
      ...(choice.busy ? { disabled: true } : {}),
    }));
    if (ready !== null && !choices.some((choice) => choice.id === ready.id))
      options.unshift(
        savedChoiceOption(
          this.equipment?.roles.find((each) => each.role === role),
          ready,
        ),
      );
    const hint = saving === null ? "" : t("pay_equipment.saving");
    const error = this.fieldErrors[role] ?? "";
    // wt-combobox draws its hint for screen readers only; the note under the field is what is seen.
    return html`<div class="field">
      <wt-combobox
        name=${reader ? "cardReaderId" : "receiptPrinterId"}
        search="never"
        ?preserve-order=${!reader /* Printers arrive default first, then by name; readers sort by label. */}
        label=${t(reader ? "equipment.card_terminal" : "equipment.receipt")}
        placeholder=${t(reader ? "pay_equipment.reader_placeholder" : "pay_equipment.printer_placeholder")}
        ?required=${reader && this.cardRequired}
        ?disabled=${this.disabled}
        .options=${options}
        .value=${live(value)}
        .hint=${hint}
        .error=${error}
        .invalid=${error !== ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.#onPick(role, value, choices, event.detail.value);
          this.requestUpdate();
        }}
      ></wt-combobox
      >${
        hint === ""
          ? nothing
          : html`<p class="note" aria-hidden="true" data-pay-note=${role}>${hint}</p>`
      }${
        warning === null
          ? nothing
          : html`<p class="warning" role="status" data-pay-printer-warning>${warning}</p>`
      }
    </div>`;
  }

  #readerField(equipment: DeviceEquipment): TemplateResult {
    const fixed = this.fixedReader;
    if (fixed !== null)
      return html`<wt-combobox
        name="cardReaderId"
        .showEmptyOption=${true}
        search="never"
        label=${t("equipment.card_terminal")}
        disabled
        .options=${[{ value: fixed.id ?? "", label: fixed.name }]}
        .value=${fixed.id ?? ""}
      ></wt-combobox>`;
    const reader = payReaderOf(equipment);
    return this.#field(
      "card_terminal",
      reader.kind === "ready" ? reader : null,
      readerChoices(equipment),
    );
  }

  #printerField(equipment: DeviceEquipment): TemplateResult {
    const printer = payPrinterOf(equipment);
    return this.#field(
      "receipt",
      printer.kind === "ready" ? printer : null,
      printerChoices(equipment),
      printerWarning(printer),
    );
  }

  #question(): TemplateResult | typeof nothing {
    const asking = this.asking;
    if (asking === null) return nothing;
    return html`<div class="question" role="group" aria-labelledby="take-title">
      <p id="take-title" class="question-title" data-pay-take-title>${t("equipment.take_title")}</p>
      <p data-pay-take-question>
        ${carriedText(
          asking.item.name,
          asking.item.heldBy!,
          "equipment.take_question",
          "equipment.take_question_person",
        )}
      </p>
      <div class="question-buttons">
        <wt-button
          data-pay-take-back
          variant="secondary"
          ?disabled=${this.disabled}
          @click=${() => (this.asking = null)}
          >${t("pay_equipment.take_back")}</wt-button
        >
        <wt-button
          data-pay-take
          variant="primary"
          ?disabled=${this.disabled}
          @click=${() => {
            this.asking = null;
            this.#emit<PayEquipmentPick>("pay-equipment-pick", {
              role: asking.role,
              id: asking.item.id,
              takeOver: true,
            });
          }}
          >${t("equipment.take")}</wt-button
        >
      </div>
    </div>`;
  }

  override render() {
    return html`${
      this.readerReason === null
        ? nothing
        : html`<div class="reason" role="status" data-pay-reader-reason>
            <p data-pay-reader-line>${this.readerReason}</p>
            ${
              this.readerHint === null
                ? nothing
                : html`<p class="hint" data-pay-reader-hint>${this.readerHint}</p>`
            }
          </div>`
    }${this.#row()}`;
  }

  #row(): TemplateResult {
    const equipment = this.equipment;
    const heading = html`<span class="heading" data-pay-equipment-heading
      >${t("pay_equipment.heading")}</span
    >`;
    const retry = equipment === null ? this.retryEquipment : undefined;
    if (!this.open && !retry)
      return html`<div class="row" data-pay-equipment>
        <div class="line">
          <div class="text">
            ${heading}
            <div data-pay-equipment-summary>${this.#summary()}</div>
          </div>
          ${this.#buttons()}
        </div>
      </div>`;
    return html`<div class="row" data-pay-equipment>
      <div class="line">
        <div class="text">${heading}</div>
        ${this.#buttons()}
      </div>
      ${
        retry
          ? failedReadPanel(t("device.chooser.failed"), retry)
          : equipment === null
            ? html`<div data-pay-equipment-summary>${fieldLoading(this.#read.view)}</div>`
            : html`${this.#readerField(equipment)} ${this.#printerField(equipment)}`
      }
      ${this.#question()}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-pay-equipment": TillPayEquipment;
  }
}

export interface PaymentSlipAction {
  /** `reader`: the box queued nothing because the payment's card reader is set to print its own slip. */
  state?: "sending" | "queued" | "reader" | "failed";
  print: () => void;
}

/** For what takes the slip button's place, called in the render that removes the button: it focuses
 * that element if the button had focus, which its removal dropped to the page. */
function focusAfterSlip(): DirectiveResult {
  let active: Element | null = document.activeElement;
  let held = false;
  for (; active !== null; active = active.shadowRoot?.activeElement ?? null)
    held ||= active.matches("[data-print-payment-slip]");
  // Lit sets the ref while the element is still outside the page, before the button goes.
  return ref((el) => {
    if (held && el instanceof HTMLElement)
      queueMicrotask(() => {
        if (document.activeElement === document.body) el.focus();
      });
  });
}

/** What takes the slip button's place once the box answers: plain text, so it cannot print twice. */
export function paymentSlipAnswer(state: "queued" | "reader") {
  return html`<p
    class="payment-slip-answer"
    role="status"
    tabindex="-1"
    ?data-payment-slip-queued=${state === "queued"}
    ?data-payment-slip-reader=${state === "reader"}
    ${focusAfterSlip()}
  >
    ${t(state === "queued" ? "payment_slip.queued" : "payment_slip.reader_prints")}
  </p>`;
}

/** While it sends, `loading` ignores presses yet keeps the button focusable, where native disabled
 * would drop focus to the page. */
export function paymentSlipButton(action: PaymentSlipAction | undefined) {
  if (action === undefined) return nothing;
  if (action.state === "queued" || action.state === "reader")
    return paymentSlipAnswer(action.state);
  return html` ${action.state === "failed" ? formMessage(t("payment_slip.capture_failed")) : nothing}
    <wt-button
      data-print-payment-slip
      variant="secondary"
      .loading=${action.state === "sending"}
      @click=${action.print}
      >${t("payment_slip.request")}</wt-button
    >`;
}
