import { refundMethodName } from "./bill-money/way-lines.js";
import { firstReadNotice } from "./first-read-notice.js";
import { readStateCopy } from "./i18n/read-state-strings.js";
import { guard } from "lit/directives/guard.js";
import { until } from "lit/directives/until.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { formatAbsoluteDate, formatMoney } from "@waitron/shared";
import { billMoneyWords, fill } from "./i18n/bill-money-strings.js";
import { bookingWords as words } from "./i18n/booking-payment-strings.js";

/** What a booking's payment line reads of the payment. */
export interface BookingPaymentFacts {
  note?: string;
  place:
    | "card"
    | "outside_waitron"
    | { id: string; name: string; opening: "waiting" | "failed" | "unknown" | "done" };
  kind: "ticket" | "full";
  invoiceNumber: string;
  total: string;
  issuedOn: string;
  cardReturns?: { amount: string; on: string }[];
  pendingRefund?: { amount: string };
  refundFailed?: boolean;
  cardLast4?: string;
  originalCard?: { last4: string | null };
  correctionDue?: { amount: string; on: string }[];
  outcomeAmount?: string;
  outcome:
    | { kind: "kept"; on: string; place?: never }
    | {
        kind: "given_back";
        note?: string;
        on: string;
        place:
          | "card"
          | "outside_waitron"
          | { name: string; opening: "waiting" | "failed" | "unknown" | "done" };
      }
    | null;
  /** The unqualified `refunded` amount is cash only. */
  usedOn: {
    table: string | null;
    refunded?: string;
    refundedCard?: string;
    refundedOutside?: string;
  } | null;
}

/** For a shadow root that draws {@link paymentLine} or {@link paymentLines} itself. */
export const paymentLineStyles = css`
  [part="booking-payment-note"],
  wt-data-table::part(booking-payment-note) {
    overflow-wrap: anywhere;
    text-wrap: wrap;
  }
  [part="booking-payment-note"],
  wt-data-table::part(booking-payment-note),
  [part="booking-payment-line"] {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  [part="booking-drawer-failed"],
  wt-data-table::part(booking-drawer-failed) {
    display: block;
    color: var(--wt-color-warning);
    font-size: var(--wt-font-size-sm);
  }
  [part="booking-refund-failed"],
  wt-data-table::part(booking-refund-failed) {
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-danger);
  }
  [part="booking-refund-pending"],
  wt-data-table::part(booking-refund-pending) {
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-warning);
  }
  [part="booking-payment-word"] {
    text-wrap: nowrap;
  }
`;

export const advanceLabel = (locale: string) => words(locale)["payment.purpose_advance"];

const paymentWord = (value: string | TemplateResult | undefined) =>
  html`<span part="booking-payment-word">${value}</span>`;

export function pendingCardLine(
  amount: string,
  createdAt: string,
  locale: string,
  timeZone: string,
) {
  return html`<span part="booking-payment-line"
    >${words(locale)["payment.purpose_advance"]}: ${paymentWord(formatMoney(amount, locale))} ·
    ${billMoneyWords(locale)["tender.card"].toLocaleLowerCase(locale)} ·
    ${paymentWord(formatAbsoluteDate(createdAt, locale, timeZone))}</span
  >`;
}

export type TableBooking = { time: string; guestName: string; partySize: number };

export const alsoBookedStyles = css`
  [part="also-booked"] {
    margin-top: calc(var(--wt-space-1) - var(--wt-space-4));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  [part="also-booked"] span {
    display: inline-block;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
`;

export function alsoBooked(
  [date, table, id, day]: [string, string, string | undefined, (readonly unknown[])?],
  locale: string,
  read: () => Promise<TableBooking[]>,
  guests: (row: { partySize: number }) => string,
  failed: string,
) {
  if (!date || !table) return nothing;
  const lines = (rows: TableBooking[]) =>
    rows.length
      ? html`<div part="also-booked">
          ${words(locale)["booking.also"]}
          ${rows.map((row, i) => html`${i ? " · " : ""}<span>${row.time} ${row.guestName}, ${guests(row).toLocaleLowerCase(locale)}</span>`)}
        </div>`
      : nothing;
  const load = (): Promise<unknown> =>
    read().then(lines, () => {
      let replace!: (result: Promise<unknown>) => void;
      const next = new Promise((resolve) => {
        replace = resolve;
      });
      const retry = () => {
        const result = load();
        replace(result);
        return result;
      };
      return html`${until(next, firstReadNotice({ failed }, readStateCopy(locale), retry, true))}`;
    });
  return guard([date, table, id, day, locale], () => until(load(), nothing));
}

/** Each number, amount and date is kept whole, so the line breaks only between them. `href` makes
 * the document's number a link. */
export function paymentLine(
  payment: BookingPaymentFacts,
  locale: string,
  href?: string,
): TemplateResult {
  const said = words(locale);
  const last4 = payment.cardLast4 ?? payment.originalCard?.last4;
  const printer = typeof payment.place === "object" ? payment.place.name : "";
  const parts: Record<string, string | TemplateResult> = {
    purpose: said["payment.purpose_advance"],
    kind: said[payment.kind === "full" ? "payment.full_invoice" : "payment.receipt"],
    number: href
      ? html`<a href=${href} part="table-text-link">${payment.invoiceNumber}</a>`
      : payment.invoiceNumber,
    amount: formatMoney(payment.total, locale),
    place:
      payment.place === "card"
        ? refundMethodName(locale, "card", last4).toLocaleLowerCase(locale)
        : payment.place === "outside_waitron"
          ? said["payment.place_outside"]
          : billMoneyWords(locale)
              ["give_back.drawer"].replace(/^./, (c) => c.toLocaleLowerCase(locale))
              .replace("{printer}", () => printer),
    date: formatAbsoluteDate(payment.issuedOn, locale),
  };
  const pieces = said["payment.line"].split(/(\{\w+\})/);
  return html`${pieces.map((piece) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    if (name === undefined) return piece;
    if (name === "purpose" || (name === "place" && typeof payment.place === "object"))
      return parts[name];
    return paymentWord(parts[name]);
  })}`;
}

/** What became of the payment, or null while it still waits. */
export function paymentState(
  payment: BookingPaymentFacts,
  locale: string,
): string | TemplateResult | null {
  const said = words(locale);
  if (payment.usedOn !== null) {
    const { table, refunded, refundedCard, refundedOutside } = payment.usedOn;
    let used =
      table === null
        ? said["payment.state_on_bill"]
        : said["payment.state_on_table_bill"].replace("{table}", () => table);
    for (const [key, back] of [
      ["payment.state_refunded_cash", refunded],
      ["payment.state_refunded_card", refundedCard],
      ["payment.state_refunded_outside", refundedOutside],
    ] as const)
      if (back !== undefined) used = fill(said[key], { used, amount: formatMoney(back, locale) });
    return used;
  }
  const { outcome } = payment;
  if (outcome === null) return null;
  if (outcome.kind === "kept") return said["payment.state_kept"];
  return refundLine(outcome.place, outcome.on, locale);
}

function refundLine(
  place: NonNullable<BookingPaymentFacts["outcome"]>["place"],
  on: string,
  locale: string,
) {
  const said = words(locale);
  const date = formatAbsoluteDate(on, locale);
  const pattern =
    place === "card"
      ? said["payment.state_card"]
      : place === "outside_waitron"
        ? said["payment.state_outside"]
        : said["payment.state_drawer"];
  const [before, after] = pattern.split("{date}");
  const printer = typeof place === "object" ? place.name : "";
  return html`${before!.replace("{printer}", () => printer)}<span part="booking-payment-word"
      >${date}</span
    >${after}`;
}

export function paymentStates(payment: BookingPaymentFacts, locale: string) {
  const returns = (payment.cardReturns ?? []).map(({ amount, on }) => {
    const state = refundLine("card", on, locale);
    return amount === payment.total ? state : html`${state} · ${formatMoney(amount, locale)}`;
  });
  if (payment.pendingRefund)
    returns.push(
      html`<span part="booking-refund-pending"
        >${words(locale)["payment.no_answer"]}${payment.pendingRefund.amount === payment.total ? nothing : " · " + formatMoney(payment.pendingRefund.amount, locale)}</span
      >`,
    );
  else if (payment.refundFailed)
    returns.push(
      html`<span part="booking-refund-failed">${words(locale)["payment.refund_failed"]}</span>`,
    );
  const state = paymentState(payment, locale);
  if (state === null) return returns;
  return [
    ...returns,
    payment.outcomeAmount ? html`${state} · ${formatMoney(payment.outcomeAmount, locale)}` : state,
  ];
}

export function waitingForDrawer(payment: BookingPaymentFacts) {
  return [payment.place, payment.outcome?.place].some(
    (place) => typeof place === "object" && place.opening === "waiting",
  );
}

export function drawerWarning(
  place: NonNullable<BookingPaymentFacts["outcome"]>["place"],
  locale: string,
) {
  return typeof place === "object" && place.opening === "failed"
    ? html`<span part="booking-drawer-failed"
        >${billMoneyWords(locale)["bill_pay.drawer_failed"]}</span
      >`
    : nothing;
}

export const paymentNoteLabel = (locale: string) => words(locale)["payment.note"];

export function paymentNoteText(note: string | undefined, locale: string) {
  return note ? `${paymentNoteLabel(locale)}: ${note}` : "";
}

export function paymentNote(note: string | undefined, locale: string) {
  return note
    ? html`<span part="booking-payment-note">${paymentNoteText(note, locale)}</span>`
    : nothing;
}

/** The payments, each with what became of it under it: parts, which whoever draws them styles. */
export function paymentLines<T extends BookingPaymentFacts>(
  payments: readonly T[],
  locale: string,
  href?: (payment: T) => string | undefined,
  showNotes = false,
): TemplateResult[] {
  return payments.map((payment) => {
    const states = paymentStates(payment, locale);
    return html`<span part="booking-payment-line"
        >${paymentLine(payment, locale, href?.(payment))}</span
      >${showNotes ? paymentNote(payment.note, locale) : nothing}${drawerWarning(payment.place, locale)}${states.map((state) => html`<span part="booking-payment-line">${state}</span>`)}${showNotes && payment.outcome?.kind === "given_back" ? paymentNote(payment.outcome.note, locale) : nothing}${drawerWarning(payment.outcome?.place, locale)}`;
  });
}
