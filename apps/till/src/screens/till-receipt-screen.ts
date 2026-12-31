import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import {
  compareDecimal,
  decimal,
  formatClockTime,
  formatMoney,
  sumDecimals,
} from "@waitron/shared";
import { formMessage } from "@waitron/ui";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { InvoiceDeliveryStatus, OriginalReceiptPrint } from "../api/invoice-delivery-api.js";
import { deliversAsFullInvoice } from "./ticket-delivery.js";
import { outsideCardSummary } from "../widgets/outside-card.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "../widgets/chooser-styles.js";

/** What a refund could still give back over every way the receipt was paid, tips included; null
 * when nothing is left. The server sets the real limit when the refund is made. */
export function refundLeft(tenders: readonly RefundableTender[]): string | null {
  const left = sumDecimals(
    tenders.flatMap((tender) => [decimal(tender.appliedRemaining), decimal(tender.tipRemaining)]),
  );
  return compareDecimal(decimal(left), decimal("0")) > 0 ? left : null;
}

/** Whether a ticket shows its original's print status: a found simplified receipt keeps it back
 * until Print again is pressed for that receipt, unless its print failed or could not be read. */
export function printStatusShown(
  view: {
    historical: boolean;
    result: TransactionReceipt;
    originalReceiptPrint?: OriginalReceiptPrint;
    originalReceiptReadFailed: boolean;
  },
  printAgainOn: string | undefined,
  failedButSuperseded: boolean,
): boolean {
  return (
    !view.historical ||
    printAgainOn === view.result.invoiceNumber ||
    deliversAsFullInvoice(view.result) ||
    view.originalReceiptReadFailed ||
    (view.originalReceiptPrint?.status === "failed" && !failedButSuperseded)
  );
}

/** Whether the box is known to have printed nothing for a ticket: its original never went to a
 * printer and every delivery was an email. */
export function nothingPrinted(view: {
  originalReceiptPrint?: OriginalReceiptPrint;
  originalReceiptReadFailed: boolean;
  deliveries?: InvoiceDeliveryStatus | null;
  deliveriesReadFailed: boolean;
}): boolean {
  return (
    view.originalReceiptPrint?.status === "not_queued" &&
    !view.originalReceiptReadFailed &&
    !view.deliveriesReadFailed &&
    view.deliveries != null &&
    [view.deliveries.current, ...view.deliveries.history].every(
      (attempt) => attempt === null || attempt.medium === "email",
    )
  );
}

export function deliveryRefusalLine(refusal?: { code?: string }, receipt = false) {
  if (!refusal) return nothing;
  const code = refusal.code;
  const words =
    code === undefined
      ? t(receipt ? "paid.receipt_not_sent" : "invoice.delivery_error")
      : receipt && code === "invoice_delivery.active"
        ? t("paid.receipt_active")
        : receipt && code === "invoice_delivery.email_unavailable"
          ? t("paid.receipt_unavailable")
          : codeMessage(code);
  return formMessage(html`<span data-test="delivery-refused">${words}</span>`);
}

export function renderReceiptScreen(parts: {
  heading: string;
  found: string;
  backLabel: string;
  back: () => void;
  body: TemplateResult;
  foot: TemplateResult;
}) {
  return html`<wt-full-screen-panel class="receipt-screen" .bodyLabel=${parts.heading}>
    <wt-top-bar
      slot="header"
      data-back-to-find-bill
      .heading=${parts.heading}
      .subtitle=${parts.found}
      .subtitleEnd=${/( · [^·]*){1,2}$/.exec(parts.found)?.[0] ?? ""}
      .backLabel=${parts.backLabel}
      @wt-back=${parts.back}
    ></wt-top-bar>
    <div class="receipt-body">${parts.body}</div>
    <wt-foot-button-bar slot="footer"><slot slot="message"></slot>${parts.foot}</wt-foot-button-bar>
  </wt-full-screen-panel>`;
}

function actionRow(test: string, icon: string, label: string, hint: string, press: () => void) {
  return html`<wt-choice-tile
    size="row"
    check-position="none"
    chevron
    data-test=${test}
    ?data-give-back=${test === "give-back"}
    .label=${label}
    .hint=${hint}
    @click=${press}
    ><wt-icon slot="leading" name=${icon}></wt-icon
  ></wt-choice-tile>`;
}

export const reopenRow = (press: () => void) =>
  actionRow("reopen-bill", "undo", t("split.action"), "", press);

export function refundRow(
  tenders: readonly RefundableTender[],
  press: () => void,
  tipOnly = false,
) {
  if (tipOnly) {
    const cardTip = tenders.some(
      (tender) =>
        tender.method === "card" && compareDecimal(decimal(tender.tipRemaining), decimal("0")) > 0,
    );
    if (!cardTip) return nothing;
    const tips = sumDecimals(tenders.map(({ tipRemaining }) => decimal(tipRemaining)));
    const label = fill(t("table.give_back"), { amount: formatMoney(tips, currentLocale()) });
    return actionRow("give-back", "undo", label, t("bill_pay.tip"), press);
  }
  const left = refundLeft(tenders);
  return actionRow(
    "give-back",
    "undo",
    t("give_back.title"),
    left === null
      ? ""
      : fill(t("receipt_screen.refund_up_to"), { amount: formatMoney(left, currentLocale()) }),
    press,
  );
}

/** Another card machine's name and operation number for each payment taken on it. */
export function outsidePaymentFacts(r: TransactionReceipt) {
  return html`<section data-outside-payment-facts>
    ${
      r.payments?.length
        ? r.payments.map((payment, index) =>
            payment.method === "card" && (payment.externalProvider || payment.externalMachine)
              ? html`<div data-outside-payment-fact>
                  <p>
                    ${t("bill_pay.payment")
                      .replace("{n}", String(index + 1))
                      .replace("{method}", t("tender.card"))}
                    ${payment.reference === null ? nothing : html` · ${t("tender.operation_number")} ${payment.reference}`}
                  </p>
                  ${outsideCardSummary(payment)}
                </div>`
              : nothing,
          )
        : outsideCardSummary(r.tender.method === "card" ? r.tender : {})
    }
  </section>`;
}

export function takenOffByNote(r: TransactionReceipt) {
  const takenOffBy = r.takenOffBy;
  return takenOffBy === undefined
    ? nothing
    : html`<p class="taken-off-by" data-taken-off-by>
        ${t("document.taken_off_by").replace("{number}", () => takenOffBy.invoiceNumber)}
      </p>`;
}

/** `line` with each of `numbers` in it drawn unbroken, so a number never wraps at its hyphen. */
function unbrokenNumbers(line: string, numbers: readonly string[]): unknown[] {
  const parts: unknown[] = [];
  let rest = line;
  for (;;) {
    let at = -1;
    let found = "";
    for (const number of numbers) {
      const index = number === "" ? -1 : rest.indexOf(number);
      if (index !== -1 && (at === -1 || index < at)) [at, found] = [index, number];
    }
    if (at === -1) return [...parts, rest];
    parts.push(rest.slice(0, at), html`<span class="unbroken">${found}</span>`);
    rest = rest.slice(at + found.length);
  }
}

/** The document numbers an end line names, what failed, drawn as its one red line, and the
 * controls drawn under that line. */
export interface EndLineParts {
  numbers: readonly string[];
  failure?: string;
  controls?: unknown;
}

export const NO_END_PARTS: EndLineParts = { numbers: [] };

/** Focuses the end line's `control` when it is drawn, else `root`'s end line, else Make it a full
 * invoice's offer, else the top bar's Back. */
export async function focusEndLine(root: ShadowRoot, control?: string): Promise<void> {
  const pressed =
    control === undefined ? null : root.querySelector<HTMLElement>(`[data-end-line-${control}]`);
  if (pressed !== null) return pressed.focus();
  const line = root.querySelector<HTMLElement>("[data-full-invoice-line]");
  if (line !== null) return line.focus({ focusVisible: false } as FocusOptions);
  const offer = root.querySelector("till-receipt-full-invoice");
  await offer?.updateComplete;
  (
    offer?.shadowRoot!.querySelector<HTMLElement>("wt-choice-tile") ??
    root.querySelector("wt-top-bar")?.shadowRoot?.querySelector<HTMLElement>("wt-button")
  )?.focus();
}

export function dayCloseNote(receipt: TransactionReceipt) {
  if (!receipt.closedByBox || receipt.issuedOffsetMinutes === undefined) return nothing;
  const local = Date.parse(receipt.issuedAt) + receipt.issuedOffsetMinutes * 60_000;
  return html`<p class="full-invoice-line">
    ${fill(t("find_bill.closed_by_box"), {
      time: formatClockTime(local, "UTC", currentLocale()),
    })}
  </p>`;
}

/** The end line over a ticket in normal text, then what failed as the form's one red refusal line
 * with the controls under it. */
export function fullInvoiceLineNote(line: string, parts: EndLineParts = NO_END_PARTS) {
  const failure = parts.failure ?? "";
  const facts =
    line === ""
      ? nothing
      : html`<p
          class="full-invoice-line"
          role="status"
          tabindex="-1"
          ?data-full-invoice-line=${failure === ""}
          data-full-invoice-facts
        >
          ${unbrokenNumbers(line, parts.numbers)}
        </p>`;
  if (failure === "") return facts;
  return html`${facts}
    <div class="full-invoice-failed" tabindex="-1" data-full-invoice-line>
      ${formMessage(html`${unbrokenNumbers(failure, parts.numbers)}`)}
    </div>
    ${parts.controls ?? nothing}`;
}

export const receiptScreenStyles = css`
  :host([historical]) {
    block-size: 100%;
  }

  .receipt-screen {
    --receipt-rows-width: min(100%, var(--wt-till-ticket-column-width) + 2 * var(--wt-space-1));
    --receipt-edge: var(--wt-screen-edge, 0px);
  }

  .receipt-screen::part(body) {
    padding-inline: var(--receipt-edge);
  }

  /* The bar caps Back at a third of its width; here the short number gives way instead. */
  .receipt-screen wt-top-bar::part(back) {
    max-inline-size: none;
  }

  wt-foot-button-bar ::slotted(.page-notice) {
    inline-size: var(--receipt-rows-width);
    margin-inline: auto;
    --wt-form-message-margin: 0 0 var(--wt-space-1);
  }

  .receipt-body {
    padding: var(--wt-space-3) var(--wt-space-4);
  }

  .receipt-body .original-delivery:not(:has(> *)) {
    display: none;
  }

  .receipt-body :is(section.invoice-printer, .original-delivery) {
    inline-size: var(--receipt-rows-width);
    max-inline-size: none;
  }

  .receipt-body .ticket {
    margin: 0 auto var(--wt-space-3);
    padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4);
    border-radius: var(--wt-radius-sm);
    font-family: var(--wt-font-family-mono);
    font-size: calc((3 * var(--wt-font-size-sm) + var(--wt-font-size-md)) / 4);
    line-height: 1.5;
  }

  /* A phone's paper and rows run across the window, less the body's and the foot's side padding,
     as frame bf draws them; the ticket column's cap is for wider screens. */
  @media ${unsafeCSS(PHONE_WIDTH)} {
    .receipt-screen {
      --receipt-rows-width: 100%;
      --receipt-edge: 0px;
    }

    .receipt-body :is(.ticket, .full-invoice-line, .full-invoice-failed, .taken-off-by) {
      max-width: none;
    }

    /* The rows sit in the foot, whose side padding is a space-1 narrower than the body's. */
    .receipt-body :is(section.invoice-printer, .original-delivery) {
      inline-size: auto;
      margin-inline: calc(-1 * var(--wt-space-1));
    }
  }

  .receipt-body .ticket .receipt-line {
    margin: 0;
  }

  .receipt-body .ticket hr {
    margin-block: calc(var(--wt-space-1) + var(--wt-space-1) / 2);
    border-block-start-style: dashed;
  }

  /* The foot's white and top line run to the drill's sides; its rows keep --receipt-edge more
     inside it. */
  wt-foot-button-bar {
    --wt-foot-action-height: var(--wt-tap-min);
    --wt-foot-padding-inline: calc(var(--wt-space-3) + var(--receipt-edge));
    --wt-foot-padding-bottom: calc(var(--wt-space-5) + env(safe-area-inset-bottom));
  }

  wt-foot-button-bar > * {
    inline-size: var(--receipt-rows-width);
    margin-inline: auto;
  }

  wt-foot-button-bar > [data-pay] {
    --wt-tap-min: calc(var(--wt-foot-action-height) + var(--wt-space-2));
  }

  /* Stacked under the receipt, the top bar and rows would leave it a sliver of a sideways phone's
     height, so the rows stand in a column beside it. */
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .receipt-screen {
      grid-template-columns: minmax(0, 1fr) min(
          50%,
          var(--wt-till-ticket-column-width) + 2 * var(--wt-space-1) + 2 * var(--wt-space-3)
        );
      grid-template-rows: auto minmax(0, 1fr);
    }

    .receipt-screen > wt-top-bar {
      grid-column: 1 / -1;
    }

    .receipt-screen::part(body) {
      grid-area: 2 / 1;
    }

    /* Beside the receipt the column's start line stays where the body's padding ends. */
    .receipt-screen > wt-foot-button-bar {
      grid-area: 2 / 2;
      margin-inline-start: var(--receipt-edge);
      overflow-y: auto;
      overscroll-behavior: contain;
      border-inline-start: var(--wt-field-line-width) solid var(--wt-color-border);
      background: var(--wt-color-surface);
    }

    wt-foot-button-bar::part(footer) {
      border-block-start: 0;
      padding-inline-start: var(--wt-space-3);
    }
  }
`;
