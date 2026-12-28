import { type TemplateResult, css, html, nothing } from "lit";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import "../components/wt-choice-tile.js";
import { dotPartStyles } from "../dot-parts.js";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";

interface WayRow {
  id: string;
  name: string;
  detail?: TemplateResult | string;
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

export function refundChoices<T extends RefundOffer>(
  offers: readonly T[],
  payments: readonly { id: string; cardLast4?: string | null }[],
  options: {
    locale: string;
    chosen: string;
    invalid?: boolean;
    requiredLabel?: string;
    afterCash?: TemplateResult;
    requested?: string | null;
    busy?: boolean;
    choose: (offer: T) => void;
    detail?: (offer: T) => TemplateResult | string;
    reason: (code: string) => string;
  },
) {
  const rows = offers.map((offer) => {
    const payment = payments.find((p) => p.id === offer.paymentId);
    return {
      id: offer.method === "card" ? offer.paymentId! : offer.method,
      name: refundMethodName(options.locale, offer.method, payment?.cardLast4),
      detail: options.detail?.(offer),
      most: refundMaximum(offer.maximum, options.requested),
      reason: offer.available ? undefined : options.reason(offer.reason?.code ?? ""),
      choose: () => options.choose(offer),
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
  const field = (row: WayRow) => row.field ?? (row.id === "cash" ? afterCash : nothing);
  if (rows.length === 1 && !rows[0]!.reason)
    return html`<p data-way=${rows[0]!.id}>${rows[0]!.name}</p>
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
            >${row.detail ? html`<span slot="detail">${row.detail}</span>` : nothing}</wt-choice-tile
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
