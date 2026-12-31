import { type TemplateResult, css, html, nothing } from "lit";
import { moneyPlus } from "./balance.js";
import type { DisplayPayment, HistoryPayment } from "./history.js";
import { compareDecimal, decimal, formatMoney, formatRecentMinute } from "@waitron/shared";
import "../components/wt-choice-tile.js";
import { dotPartStyles } from "../dot-parts.js";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";

interface WayRow {
  id: string;
  name: string;
  detail?: TemplateResult | string;
  refunds?: string[];
  most?: string;
  field?: TemplateResult;
  reason?: string;
  choose: () => void;
}

export interface RefundWayRow extends WayRow {
  most: string;
}

export function refundMaximum(maximum: string, requested?: string | null) {
  return requested && compareDecimal(decimal(requested), decimal(maximum)) < 0
    ? requested
    : maximum;
}

export function refundMethodName(
  locale: string,
  method: RefundOffer["method"],
  last4?: string | null,
) {
  const words = billMoneyWords(locale);
  if (method !== "card") return words[`tender.${method}`];
  return last4 ? fill(words["bill_refund.card_digits"], { last4 }) : words["tender.card"];
}

export interface RefundOffer {
  method: "cash" | "card" | "outside_waitron";
  paymentId?: string;
  shares?: { paymentId: string; amount: string }[];
  maximum: string;
  available: boolean;
  reason?: { code: string } | null;
}

/** Whether a refund of this payment goes to its card unless the request says otherwise. A booking's
 * payment has an entry only when a card reader took it. */
export const paidByCard = ({ method, entry }: Pick<HistoryPayment, "method" | "entry">) =>
  method === "card" || (method === "booking_advance" && entry === "reader");

/** The card of a booking's `payment`, where a refund of it opens. */
export const bookingCard = <T extends RefundOffer>(
  offers: readonly T[],
  payment?: { id: string; method: HistoryPayment["method"] },
) =>
  payment?.method === "booking_advance"
    ? offers.find((o) => o.method === "card" && o.available && o.paymentId === payment.id)
    : undefined;

type RefundedPayment = Pick<DisplayPayment, "method" | "cardLast4" | "refunds"> & { id: string };

export function refundLines(
  payments: readonly RefundedPayment[],
  locale: string,
  timeZone?: string,
  choice?: RefundOffer["method"],
) {
  const words = billMoneyWords(locale);
  return payments
    .flatMap((payment) =>
      payment.refunds
        .filter((r) => r.state === "completed" && !r.forBill)
        .map((refund) => ({ payment, refund, at: refund.completedAt ?? refund.createdAt })),
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map(({ payment, refund, at }) => {
      const method = refund.method ?? payment.method;
      const key =
        method === "outside_waitron"
          ? "give_back.refunded_outside"
          : method === "cash" && (payment.method !== "cash" || choice === "outside_waitron")
            ? "give_back.refunded_cash"
            : method === "card" && choice && choice !== "card"
              ? payment.cardLast4
                ? "give_back.refunded_card"
                : "give_back.refunded_card_any"
              : "give_back.refunded_any";
      const what = fill(words[key], {
        amount: formatMoney(moneyPlus(refund.appliedAmount, refund.tipAmount), locale),
        card: payment.cardLast4 ?? "",
      });
      return (
        what + "\u00a0· " + formatRecentMinute(at, locale, { timeZone }).replaceAll(" ", "\u00a0")
      );
    });
}

export function refundChoices<T extends RefundOffer>(
  offers: readonly T[],
  payments: readonly { id: string; cardLast4?: string | null }[],
  options: {
    locale: string;
    chosen: string;
    history?: { payments: readonly RefundedPayment[]; timeZone?: string };
    invalid?: boolean;
    requiredLabel?: string;
    afterCash?: TemplateResult;
    afterOutside?: TemplateResult;
    requested?: string | null;
    busy?: boolean;
    choose: (offer: T) => void;
    detail?: (offer: T) => TemplateResult | string;
    reason: (code: string) => string;
  },
) {
  const fallback =
    offers.find((o) => o.method === "cash") ??
    offers.find((o) => o.method === "outside_waitron") ??
    offers[0];
  const rows = offers.map((offer) => {
    const payment = payments.find((p) => p.id === offer.paymentId);
    return {
      id: offer.method === "card" ? offer.paymentId! : offer.method,
      name: refundMethodName(options.locale, offer.method, payment?.cardLast4),
      detail: options.detail?.(offer),
      refunds:
        options.history &&
        refundLines(
          options.history.payments.filter(
            (p) =>
              (offers.find((o) => o.method === "card" && o.paymentId === p.id) ?? fallback) ===
              offer,
          ),
          options.locale,
          options.history.timeZone,
          offer.method,
        ),
      most: refundMaximum(offer.maximum, options.requested),
      reason: offer.available ? undefined : options.reason(offer.reason?.code ?? ""),
      choose: () => options.choose(offer),
      field: offer.method === "outside_waitron" ? options.afterOutside : undefined,
    };
  });
  return wayLines(rows, options.chosen, options.locale, options);
}

export function wayLines(
  rows: readonly WayRow[],
  chosen: string,
  locale: string,
  {
    label = billMoneyWords(locale)["give_back.how"],
    busy = false,
    invalid = false,
    requiredLabel = invalid ? billMoneyWords(locale)["give_back.choose_place"] : undefined,
    afterCash,
  }: {
    label?: string;
    invalid?: boolean;
    requiredLabel?: string;
    busy?: boolean;
    afterCash?: TemplateResult;
  } = {},
) {
  const lines = (row: WayRow) =>
    row.refunds?.map((line) => html`<span data-refunded>${line}</span>`);
  const field = (row: WayRow) => row.field ?? (row.id === "cash" ? afterCash : nothing);
  if (rows.length === 1 && !rows[0]!.reason)
    return html`<p data-way=${rows[0]!.id}>${rows[0]!.name}${lines(rows[0]!)}</p>
      ${rows[0]!.detail ? html`<p data-way-detail>${rows[0]!.detail}</p>` : nothing}
      ${field(rows[0]!)}`;
  return html`<fieldset
    class="choice"
    data-how
    ?data-fields=${!!afterCash || rows.some((row) => row.field || !row.most)}
    aria-label=${label}
    aria-invalid=${invalid ? "true" : nothing}
    aria-description=${requiredLabel || nothing}
  >
    ${rows.map(
      (row) =>
        html`<wt-choice-tile
            aria-invalid=${invalid && !busy && !row.reason ? "true" : nothing}
            check-position="hidden"
            data-way=${row.id}
            .label=${row.name}
            .hint=${row.most ? fill(billMoneyWords(locale)["give_back.method_limit"], { amount: formatMoney(row.most, locale) }) : ""}
            .selected=${row.id === chosen}
            ?disabled=${busy || !!row.reason}
            @click=${() => {
              if (!busy && !row.reason) row.choose();
            }}
            >${row.detail || row.refunds?.length ? html`<span slot="detail">${row.detail}${lines(row)}</span>` : nothing}</wt-choice-tile
          >
          ${field(row)}
          ${row.reason ? html`<p class="reason" data-way-reason=${row.id}>${row.reason}</p>` : nothing}`,
    )}
  </fieldset>`;
}

/** For rows whose detail says whose money it is. Put it after {@link wayLinesStyles}. */
export const refundWayStyles = css`
  ${dotPartStyles}
  [data-way-detail] {
    margin: 0;
    font-size: var(--wt-font-size-md);
  }
  [data-refunded] {
    display: block;
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text);
    overflow-wrap: anywhere;
  }
  :is([data-how], p[data-way])[data-scroll-refunds]:is(:has([data-refunded]), [data-tip] *) {
    max-block-size: var(--refund-room);
    overflow-y: auto;
    grid-auto-rows: max-content;
  }

  [data-scroll-refunds] wt-choice-tile::part(button) {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  [data-how] wt-choice-tile::part(detail) {
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
  }
`;

export const wayLinesStyles = css`
  p[data-way],
  [data-way-reason] {
    overflow-wrap: anywhere;
    margin: 0;
  }
  p[data-way] + wt-input {
    margin-block-start: var(--wt-space-2);
  }
  [data-way-reason] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  fieldset[data-how] {
    margin: 0;
    padding: 0;
    border: none;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  [data-how] wt-choice-tile {
    display: block;
    margin-block-end: var(--wt-space-2);
  }

  fieldset[data-fields] {
    gap: var(--wt-space-2);
  }

  [data-fields] wt-choice-tile {
    margin-block-end: 0;
  }

  [data-how] wt-choice-tile::part(button) {
    padding-block: calc(var(--wt-space-2) - var(--wt-choice-border-width));
  }

  [data-how][aria-invalid="true"] wt-choice-tile::part(button) {
    border-color: var(--wt-color-danger);
  }

  [data-how] wt-choice-tile::part(hint) {
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }
`;
