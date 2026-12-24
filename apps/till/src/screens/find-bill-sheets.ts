import { css, html, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import {
  addDecimal,
  calendarDateKey,
  decimal,
  formatAbsoluteDate,
  formatMoney,
  formatRecentMinute,
} from "@waitron/shared";
import type { BillRow } from "../api/find-bill-types.js";
import type {
  OpenInvoiceCorrection,
  RefundsUnderWay,
  WaitingCardRefund,
} from "../api/invoice-correction-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { placeName } from "./find-bill-row.js";
import { menuSheetSectionHeadingStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";

export const findBillSheetStyles = css`
  .sections {
    display: grid;
    gap: var(--wt-space-2);
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--find-bill-edge)) 0;
  }
  .strip-group {
    position: relative;
    display: grid;
    gap: var(--wt-space-2);
  }
  .strip-error {
    display: grid;
    gap: var(--wt-space-2);
  }
  .strip-error h2 {
    margin: 0;
    font-size: var(--wt-font-size-md);
  }
  .sheet-more {
    padding: var(--wt-space-2) var(--wt-menu-row-padding-start) 0;
  }
  .strip {
    display: block;
  }
  .strip::part(trigger) {
    display: flex;
    align-items: center;
    width: 100%;
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    background: var(--wt-color-surface-lifted);
    text-align: start;
  }
  .strip [slot="trigger"] {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    min-width: 0;
  }
  .strip-lines {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
    line-height: 1.35;
  }
  [data-strip-title] {
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  [data-strip-detail] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    overflow-wrap: anywhere;
  }
  [data-section-heading] {
    ${menuSheetSectionHeadingStyles}
    position: sticky;
    top: 0;
    background: var(--wt-color-surface);
  }
  [data-page-row] {
    justify-content: center;
    min-block-size: var(--wt-menu-row-height);
    padding-inline: var(--wt-space-4);
    color: var(--wt-color-primary-text);
    font-size: calc((var(--wt-font-size-md) + var(--wt-menu-row-label-size)) / 2);
    font-weight: var(--wt-font-weight-bold);
    text-align: center;
  }
  .strip [data-row-choice]:disabled {
    color: var(--wt-color-text-muted);
    background: transparent;
    cursor: not-allowed;
  }
`;

export function findBillStrip(options: {
  name: string;
  title: string;
  detail: string;
  /** A sheet whose rows carry their own section headings is named without a visible heading. */
  heading?: string;
  sheetLabel?: string;
  opensBelow?: boolean;
  rows: TemplateResult;
}) {
  return html`<wt-row-actions
    align="start"
    class="strip"
    data-sheet=${options.name}
    bottom-sheet
    ?opens-below=${options.opensBelow}
    label=${fill(t("find_page.strip_label"), { title: options.title, detail: options.detail })}
    sheet-heading=${ifDefined(options.heading)}
    sheet-label=${ifDefined(options.sheetLabel)}
  >
    <span slot="trigger"
      ><span class="strip-lines"
        ><span data-strip-title>${options.title}</span>
        <span data-strip-detail>${options.detail}</span></span
      ><wt-icon name="chevron-right" size="lg" aria-hidden="true"></wt-icon
    ></span>
    ${options.rows}
  </wt-row-actions>`;
}

export function findBillSheetRow(
  row: { label: string; value: string },
  disabled: boolean,
  open: () => void,
  data: { correction?: string; refund?: string; bill?: string },
) {
  return html`<button
    type="button"
    role="menuitem"
    data-row-choice
    data-correction=${ifDefined(data.correction)}
    data-refund=${ifDefined(data.refund)}
    data-bill=${ifDefined(data.bill)}
    ?disabled=${disabled}
    @click=${open}
  >
    <wt-menu-row label=${row.label} value=${row.value} chevron></wt-menu-row>
  </button>`;
}

/** Show more, or Retry once a later page fails: one element, so focus stays on it across the change. */
export function findBillPageRow(options: { failed: boolean; loading: boolean; read: () => void }) {
  return html`<button
    type="button"
    role="menuitem"
    data-row-choice
    data-keep-open
    data-page-row
    ?data-owed-more=${!options.failed}
    ?data-owed-retry=${options.failed}
    aria-disabled=${options.loading ? "true" : "false"}
    aria-busy=${options.loading ? "true" : "false"}
    @click=${() => {
      if (!options.loading) options.read();
    }}
  >
    ${t(options.failed ? "find_page.retry" : "find_page.show_more")}
  </button>`;
}

const isVenueToday = (at: Date, timeZone: string) =>
  calendarDateKey(at, timeZone) === calendarDateKey(new Date(), timeZone);

/** A bill's strip line puts the amount before the state, so a wrapped line never splits it. */
export function billLines(
  row: BillRow,
  timeZone: string,
): { strip: string; label: string; value: string } {
  const join = (parts: string[]) => parts.filter(Boolean).join(" · ");
  const locale = currentLocale();
  const names = [
    ...new Set([row.tables.join(", "), row.partyName ?? "", row.label ?? ""].filter(Boolean)),
  ];
  if (row.partyId === null) {
    const value = formatMoney(row.total, locale);
    if (row.copiedCollection) {
      const order = join([`#${row.orderNumber}`, row.copiedCollection.name, t("table.online")]);
      const question = t("copied_bill.guest");
      return { label: join([order, question]), value, strip: join([order, value, question]) };
    }
    const state = row.countedPending
      ? t("bill_pay.counted_pending")
      : t(`find_page.${row.state}` as StringKey);
    const number = `#${row.orderNumber}`;
    return {
      strip: join([number, row.tables.length ? "" : t("station.counter"), ...names, value, state]),
      label: join([number, ...names, state]),
      value,
    };
  }
  const value = formatMoney(row.stillOwed, locale);
  const place = join(names) || `#${row.orderNumber}`;
  const departed = row.departedAt === null ? null : new Date(row.departedAt);
  const left =
    departed === null
      ? ""
      : isVenueToday(departed, timeZone)
        ? t("find_bill.left")
        : fill(t("find_bill.left_on"), {
            date: formatAbsoluteDate(departed, locale, timeZone),
          });
  return {
    strip: join([place, fill(t("find_bill.owes"), { amount: value }), left]),
    label: join([place, left]),
    value,
  };
}

export function refundLines(
  correction: OpenInvoiceCorrection,
  timeZone: string,
): { label: string; value: string } {
  const locale = currentLocale();
  const waiting = Number(correction.pending) !== 0;
  const when = formatRecentMinute(correction.openedAt, locale, { timeZone });
  return {
    label: fill(t(waiting ? "find_page.refund_row_waiting" : "find_page.refund_row_left"), {
      invoice: correction.invoiceNumber,
      when,
      reason: correction.reason,
    }),
    value: formatMoney(waiting ? correction.pending : correction.left, locale),
  };
}

export const refundTotal = (refund: WaitingCardRefund) =>
  addDecimal(decimal(refund.appliedAmount), decimal(refund.tipAmount));

export type UnderWay =
  | { kind: "correction"; correction: OpenInvoiceCorrection }
  | { kind: "refund"; refund: WaitingCardRefund };

/** Corrections and waiting card refunds in one list, oldest first. */
export function underWayInTimeOrder({ corrections, waitingRefunds }: RefundsUnderWay): UnderWay[] {
  const timed = [
    ...corrections.map((correction) => ({
      at: Date.parse(correction.openedAt),
      row: { kind: "correction", correction } as const,
    })),
    ...waitingRefunds.map((refund) => ({
      at: Date.parse(refund.createdAt),
      row: { kind: "refund", refund } as const,
    })),
  ];
  return timed.sort((a, b) => a.at - b.at).map(({ row }) => row);
}

/** The strip's line for a refund under way: its sale's place, else its invoice's number. */
export function underWayStripLine(row: UnderWay): string {
  const locale = currentLocale();
  const sale = row.kind === "correction" ? row.correction : row.refund;
  const place = placeName(sale) || sale.invoiceNumber;
  if (row.kind === "refund")
    return fill(t("find_page.refund_waiting"), {
      place,
      amount: formatMoney(refundTotal(row.refund), locale),
    });
  const waiting = Number(row.correction.pending) !== 0;
  return fill(t(waiting ? "find_page.refund_waiting" : "find_page.refund_left"), {
    place,
    amount: formatMoney(waiting ? row.correction.pending : row.correction.left, locale),
  });
}

export function waitingRefundLines(
  refund: WaitingCardRefund,
  timeZone: string,
): { label: string; value: string } {
  const locale = currentLocale();
  return {
    label: fill(t("find_page.refund_row_card_waiting"), {
      invoice: refund.invoiceNumber,
      when: formatRecentMinute(refund.createdAt, locale, { timeZone }),
    }),
    value: formatMoney(refundTotal(refund), locale),
  };
}
