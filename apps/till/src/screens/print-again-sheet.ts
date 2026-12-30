import { installedContentLanguagePresentation } from "@waitron/country-packs";
import {
  css,
  html,
  nothing,
  unsafeCSS,
  type ReactiveControllerHost,
  type TemplateResult,
} from "lit";
import { live } from "lit/directives/live.js";
import { languageDisplayName } from "@waitron/shared";
import type { WtRowActions } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LANDSCAPE_PHONE } from "../widgets/chooser-styles.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { InvoiceDeliveryStatus, InvoiceOfferedPrinter } from "../api/invoice-delivery-api.js";
import { byDefaultThenName } from "../state/printer-order.js";
import { groupedPrinterOptions } from "../state/invoice-printer-options.js";
import { receiptPrinterNote } from "./receipt-printer-note.js";
import { deliversAsFullInvoice } from "./ticket-delivery.js";

/** `whole`: a full invoice printed by its delivery route rather than a receipt copy's; `own`: the
 * device's own receipt printer. */
export interface PrintAgainPrinter {
  id: string;
  name: string;
  whole: boolean;
  a4?: true;
  own?: true;
}

/** No `printerId` when the device lists none: the box then prints on the device's own. */
export interface PrintAgainChoice {
  printerId?: string;
  whole: boolean;
  language?: string;
}

/** Sends one print; answers the refusal's words, or undefined once it was sent. */
export type PrintAgain = (choice: PrintAgainChoice) => Promise<string | undefined>;

/** The receipt printers this device may print on now, its own first, when a receipt can print;
 * then the printers a full invoice may be printed on whole. A printer switched off, or a portable
 * one another device holds, is left out. */
export function printAgainPrinters(
  receipt: RoleEquipment | undefined,
  copies: boolean,
  whole: readonly InvoiceOfferedPrinter[],
): PrintAgainPrinter[] {
  const own = receipt?.resolved?.available ? receipt.resolved : undefined;
  const usable = (receipt?.choices ?? []).filter((item) => item.available && !item.heldBy);
  const listed =
    own === undefined || usable.some((item) => item.id === own.id) ? usable : [own, ...usable];
  const receipts = copies
    ? byDefaultThenName(listed, (item) => item.id === own?.id).map(({ id, name }) => ({
        id,
        name,
        whole: false,
        ...(id === own?.id ? { own: true as const } : {}),
      }))
    : [];
  return [
    ...receipts,
    ...whole
      .filter((printer) => !receipts.some((each) => each.id === printer.id))
      .map(({ id, name, kind }) => ({
        id,
        name,
        whole: true,
        ...(kind === "a4" ? { a4: true as const } : {}),
      })),
  ];
}

/** Prints a found receipt from Print again's sheet. `original`: a first original not listed as not
 * delivered, which a bill prints by its own route. All other receipts go by the copies' route. */
export type FoundReceiptPrint = (
  choice: PrintAgainChoice,
  original: boolean,
) => Promise<string | undefined>;

/** Print again on a found receipt. `offered` is what a receipt print would be, as the receipt
 * screen decides it; null when none can, leaving a full invoice's own printers. A stuck
 * original can move whatever it says. */
export function foundPrintAgainView(
  ticket: {
    invoicePrintersEnabled: boolean;
    canPrintReceipt: boolean;
    receiptCopiesOnly: boolean;
    receiptEquipment?: RoleEquipment;
    deviceReceiptRole?: RoleEquipment;
    deliveries?: InvoiceDeliveryStatus | null;
    copyLanguages: string[];
    result: Pick<TillSaleResult, "invoiceType" | "locale">;
    invoiceLocale: string;
    deliveryBusy: boolean;
    originalReceiptBusy: boolean;
    invoicePrinterLoading: boolean;
    invoicePrinterReadFailed: boolean;
    printAgain?: FoundReceiptPrint;
  },
  offered: "original" | "duplicate" | null,
  opened: () => void,
): PrintAgainView {
  const choosesPrinter = ticket.invoicePrintersEnabled && ticket.canPrintReceipt;
  const role = ticket.receiptEquipment ?? ticket.deviceReceiptRole;
  const stuck = ticket.deliveries?.stuckPrinterId;
  // A listing stays the current attempt while its original waits to print, or to be tried again.
  const listedWaits =
    choosesPrinter &&
    !ticket.receiptCopiesOnly &&
    ticket.deliveries?.current?.medium === "receipt" &&
    ticket.deliveries.history.some(({ status }) => status === "queued");
  const designation = stuck !== undefined ? "original" : listedWaits ? null : offered;
  // One listed as not delivered goes by the copies' route, which prints its original on any printer.
  const first = offered === "original" && !ticket.deliveries?.undelivered;
  // A bill's original receipt goes by a route that takes no printer: only the device's own prints it.
  const billOriginal = first && !ticket.receiptCopiesOnly;
  const receipt = billOriginal && role ? { ...role, choices: [] } : role;
  const full = choosesPrinter && deliversAsFullInvoice(ticket.result);
  const whole = (full && ticket.deliveries?.actions.print?.printers) || [];
  const printers = printAgainPrinters(receipt, designation !== null, whole).filter(
    ({ id }) => id !== stuck,
  );
  const receiptOffered = printers.some((printer) => !printer.whole);
  const delivery = ticket.deliveries?.current?.status;
  const receiptWaiting = stuck
    ? !receiptOffered && !ticket.invoicePrinterLoading && !ticket.invoicePrinterReadFailed
    : designation === null &&
      !deliversAsFullInvoice(ticket.result) &&
      (delivery === "queued" || delivery === "sending" || listedWaits);
  return {
    hint: (printers[0] ?? (stuck || receiptWaiting ? undefined : role?.resolved))?.name ?? "",
    printers,
    languages: designation === "duplicate" ? ticket.copyLanguages : [],
    defaultLanguage: ticket.result.locale ?? ticket.invoiceLocale,
    busy:
      ticket.deliveryBusy ||
      ticket.originalReceiptBusy ||
      (choosesPrinter && printers.length === 0),
    note: receiptWaiting
      ? html`<p>${t("paid.receipt_active")}</p>`
      : choosesPrinter &&
          designation !== null &&
          (ticket.invoicePrinterReadFailed || !receiptOffered)
        ? receiptPrinterNote(
            {
              result: ticket.result,
              receiptEquipment: role,
              loading: ticket.invoicePrinterLoading,
              readFailed: ticket.invoicePrinterReadFailed,
              blocked: false,
              listOpen: false,
              read: opened,
            },
            designation,
          )
        : nothing,
    print: async (choice) => ticket.printAgain?.(choice, first),
    opened,
  };
}

/** What the receipt screen gives Print again's sheet each time it draws. */
export interface PrintAgainView {
  /** The printer named on the row: the one the sheet opens on; when it lists none, the device's own
   * receipt printer, or empty while the receipt's original waits. */
  hint: string;
  printers: PrintAgainPrinter[];
  /** The languages a copy may print in; Language shows only with more than one. */
  languages: string[];
  defaultLanguage: string;
  /** Why the sheet cannot print a receipt, or that the receipt printers could not be read. */
  note: TemplateResult | typeof nothing;
  busy: boolean;
  print: PrintAgain;
  opened: () => void;
}

export const printAgainSheetStyles = css`
  /* Above the panel breakpoint the sheet is a panel lined up with this row; it takes the row's width. */
  .print-again {
    display: block;
    container-type: inline-size;
    --wt-menu-sheet-panel-width: 100cqi;
  }

  .print-again > wt-choice-tile {
    display: block;
  }

  .print-again-content {
    display: flex;
    flex-direction: column;
    color: var(--wt-color-text);
  }

  .print-again-content h2 {
    margin: 0;
    padding: var(--wt-space-1) var(--wt-space-4) var(--wt-space-2);
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    line-height: 1.35;
  }

  .print-again-content wt-combobox {
    margin: calc(var(--wt-space-1) + var(--wt-space-1) / 2) var(--wt-space-4);
  }

  .print-again-content wt-combobox + wt-combobox {
    margin-block-start: 0;
  }

  .print-again-content wt-combobox::part(value) {
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    font-weight: var(--wt-font-weight-bold);
  }

  .print-again-content wt-combobox::part(chevron) {
    width: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    height: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    color: var(--wt-color-text);
  }

  .print-again-content .note {
    margin: var(--wt-space-2) var(--wt-space-4) calc(var(--wt-space-2) + 1px);
  }

  .print-again-content .note p {
    margin: 0;
  }

  /* A bottom sheet's rows end at least clear of the window's safe area; the row's own padding
     makes up the rest of the space under Print. */
  .print-again::part(rows) {
    padding-block-end: max(
      var(--wt-space-4),
      calc(env(safe-area-inset-bottom) - var(--wt-space-2))
    );
  }

  /* The panel's line, over its top and at its foot, comes out of the space beside it: two fields and
     Print only just fit on a sideways phone. */
  .print-again[data-sheet-panel]::part(rows) {
    padding-block-end: calc(
      var(--wt-space-4) + env(safe-area-inset-bottom) - var(--wt-field-line-width)
    );
  }

  .print-again[data-sheet-panel] .print-again-content {
    margin-block-start: calc(-1 * var(--wt-field-line-width));
  }

  /* Print sits var(--wt-space-3) under the fields: the row's own top padding and line make up the
     rest. */
  .print-again-content wt-form-actions {
    margin-block-start: calc(var(--wt-space-3) - var(--wt-space-2) - 1px);
    padding-inline: var(--wt-space-4);
  }

  /* A sideways phone's panel may end at the window's foot: the fields above scroll behind the row
     when they do not fit. */
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    /* Whole pixels: scrolled to its end, rows a fraction of a pixel taller than they scroll leave
       the row counted as held, so it keeps its line. */
    .print-again-content h2 {
      line-height: round(down, var(--wt-font-size-lg) * 1.35, 1px);
    }
  }
`;

/** Print again's row on the receipt screen and the sheet it opens, drawn in its host's shadow root
 * with {@link printAgainSheetStyles}. The printer chosen is for this print only; the device keeps
 * its own. */
export class PrintAgainSheet {
  #printerId = "";
  #language = "";
  #refusal = "";
  #sending = false;
  #open = false;
  /** Counts openings and closings: an answer is shown only in the opening that sent it. */
  #opening = 0;
  #view?: PrintAgainView;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {}

  #set(change: () => void): void {
    change();
    this.host.requestUpdate();
  }

  #opened(open: boolean): void {
    const view = this.#view!;
    this.#set(() => {
      this.#open = open;
      this.#opening++;
      if (!open) return;
      this.#printerId = view.printers[0]?.id ?? "";
      this.#language = view.languages.includes(view.defaultLanguage)
        ? view.defaultLanguage
        : (view.languages[0] ?? "");
      this.#refusal = "";
    });
    if (open) view.opened();
  }

  async #print(): Promise<void> {
    const view = this.#view!;
    const printer = view.printers.find((each) => each.id === this.#printerId);
    const whole = printer?.whole ?? false;
    const asksLanguage = !whole && view.languages.length > 1;
    const opening = this.#opening;
    this.#set(() => {
      this.#sending = true;
      this.#refusal = "";
    });
    try {
      const refusal = await view.print({
        ...(printer === undefined ? {} : { printerId: printer.id }),
        whole,
        ...(asksLanguage ? { language: this.#language } : {}),
      });
      if (opening !== this.#opening) return;
      if (refusal === undefined)
        this.host.shadowRoot
          ?.querySelector<WtRowActions>("wt-row-actions.print-again")
          ?.hide({ restoreFocus: true });
      else this.#set(() => (this.#refusal = refusal));
    } finally {
      this.#set(() => (this.#sending = false));
    }
  }

  /** Whether the sheet as last drawn lists a receipt printer. */
  get printsReceipt(): boolean {
    return this.#view?.printers.some((printer) => !printer.a4) === true;
  }

  #languageLabel(language: string): string {
    return languageDisplayName(
      language,
      currentLocale(),
      true,
      installedContentLanguagePresentation(),
    );
  }

  render(view: PrintAgainView) {
    this.#view = view;
    if (!view.printers.some((each) => each.id === this.#printerId))
      this.#printerId = view.printers[0]?.id ?? "";
    const printer = view.printers.find((each) => each.id === this.#printerId);
    return html`<wt-row-actions
      align="start"
      class="print-again"
      panel
      bottom-sheet
      opens-over
      focus-sheet
      sheet-label=${t("receipt_screen.print_again")}
      ?data-open=${this.#open}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) =>
        this.#opened(event.detail.open)}
    >
      <wt-choice-tile
        slot="opener"
        size="row"
        check-position="none"
        chevron
        data-test="reprint"
        aria-expanded=${String(this.#open)}
        .label=${t("receipt_screen.print_again")}
        .hint=${view.hint}
        ><wt-icon slot="leading" name="printer"></wt-icon
      ></wt-choice-tile>
      <div class="print-again-content" data-keep-open>
        <h2 data-print-again-title>${t("receipt_screen.print_again")}</h2>
        ${
          view.printers.length === 0
            ? nothing
            : html`<wt-combobox
                name="printerId"
                variant="boxed"
                label-above
                search="never"
                ?preserve-order=${true /* Grouped as a full invoice's printers. */}
                .label=${t("invoice.printer")}
                .value=${live(this.#printerId)}
                .options=${groupedPrinterOptions(
                  view.printers.map((each) => ({
                    ...each,
                    kind: each.a4 ? ("a4" as const) : ("receipt" as const),
                    own: each.own ? ("receipt" as const) : null,
                  })),
                  (each) => each.id,
                )}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  this.#set(() => (this.#printerId = event.detail.value));
                }}
              ></wt-combobox>`
        }
        ${
          printer?.whole || view.languages.length < 2
            ? nothing
            : html`<wt-combobox
                name="language"
                variant="boxed"
                label-above
                search="never"
                ?preserve-order=${true}
                .label=${t("receipt_screen.language")}
                .value=${live(this.#language)}
                .options=${view.languages.map((language) => ({
                  value: language,
                  label: this.#languageLabel(language),
                }))}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  this.#set(() => (this.#language = event.detail.value));
                }}
              ></wt-combobox>`
        }
        ${view.note === nothing ? nothing : html`<div class="note">${view.note}</div>`}
        <wt-form-actions stacked .error=${this.#refusal}>
          <wt-button
            variant="primary"
            icon="printer"
            data-print-again
            ?loading=${this.#sending}
            ?disabled=${view.busy || this.#sending}
            @click=${() => void this.#print()}
            >${
              printer === undefined
                ? t("receipt_screen.print_again")
                : fill(t("invoice.print_on"), { printer: printer.name })
            }</wt-button
          >
        </wt-form-actions>
      </div>
    </wt-row-actions>`;
  }
}
