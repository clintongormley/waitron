import { css, html, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { formatMoney } from "@waitron/shared";
import type { BillRow } from "../api/find-bill-types.js";
import type { OpenInvoiceCorrection } from "../api/invoice-correction-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { venueDay } from "./find-bill-row.js";
import {
  menuSheetGroupStyles,
  menuSheetGroupHeadingStyles,
} from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";

export const findBillSheetStyles = css`
  .chip::part(trigger) {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-height: var(--wt-tap-min);
    padding-inline: var(--wt-space-3);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-surface);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  .chip [slot="trigger"] {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
  }
  .chip [slot="trigger"] wt-icon {
    width: var(--wt-space-4);
    height: var(--wt-space-4);
  }
  .strip {
    display: block;
  }
  .strip::part(trigger) {
    display: flex;
    align-items: center;
    width: 100%;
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
  }
  [data-strip-title] {
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  [data-strip-detail] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  [data-section-heading] {
    ${menuSheetGroupHeadingStyles}
    position: sticky;
    top: 0;
    background: var(--wt-color-menu-sheet-ground);
  }
  .strip [role="group"] [data-sheet-group] {
    ${menuSheetGroupStyles}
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

export function findBillChip<Key extends string>(options: {
  name: string;
  label: string;
  heading: string;
  chosen: Key;
  choices: readonly { key: Key; label: string }[];
  choose: (key: Key) => void;
  chipText?: string;
}) {
  const shown = options.choices.find((choice) => choice.key === options.chosen);
  return html`<wt-row-actions
    class="chip"
    data-sheet=${options.name}
    bottom-sheet
    sheet-variant="menu"
    label=${options.label}
    sheet-heading=${options.heading}
  >
    <span slot="trigger"
      >${options.chipText ?? shown?.label}<wt-icon name="chevron-down" aria-hidden="true"></wt-icon
    ></span>
    <div role="menu" data-sheet-group aria-label=${options.heading}>
      ${options.choices.map(
        (choice, index) =>
          html`<button
            type="button"
            role="menuitemradio"
            data-row-choice
            data-choice=${choice.key}
            aria-checked=${choice.key === options.chosen ? "true" : "false"}
            @click=${() => options.choose(choice.key)}
          >
            <wt-menu-row
              label=${choice.label}
              .check=${choice.key === options.chosen}
              ?divider=${index < options.choices.length - 1}
            ></wt-menu-row>
          </button>`,
      )}
    </div>
  </wt-row-actions>`;
}

export function findBillStrip(options: {
  name: string;
  title: string;
  detail: string;
  /** A sheet whose rows carry their own section headings is named without a visible heading. */
  heading?: string;
  sheetLabel?: string;
  rows: TemplateResult;
}) {
  return html`<wt-row-actions
    class="strip"
    data-sheet=${options.name}
    bottom-sheet
    sheet-variant="menu"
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
  divider: boolean,
  disabled: boolean,
  open: () => void,
  data: { correction?: string; bill?: string },
) {
  return html`<button
    type="button"
    role="menuitem"
    data-row-choice
    data-correction=${ifDefined(data.correction)}
    data-bill=${ifDefined(data.bill)}
    ?disabled=${disabled}
    @click=${open}
  >
    <wt-menu-row label=${row.label} value=${row.value} chevron ?divider=${divider}></wt-menu-row>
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
  venueDay(at, timeZone) === venueDay(new Date(), timeZone);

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
  const place = join(names) || `#${row.orderNumber}`;
  if (row.overpaid !== undefined) {
    const value = fill(t("table.bill_overpaid"), { amount: formatMoney(row.overpaid, locale) });
    return { strip: join([place, value]), label: join([place, t("bill_pay.refund")]), value };
  }
  if (row.partyId === null) {
    const value = formatMoney(row.total, locale);
    const state = t(`find_page.${row.state}` as StringKey);
    const number = `#${row.orderNumber}`;
    return {
      strip: join([number, row.tables.length ? "" : t("station.counter"), ...names, value, state]),
      label: join([number, ...names, state]),
      value,
    };
  }
  const value = formatMoney(row.stillOwed, locale);
  const departed = row.departedAt === null ? null : new Date(row.departedAt);
  const left =
    departed === null
      ? ""
      : isVenueToday(departed, timeZone)
        ? t("find_bill.left")
        : fill(t("find_bill.left_on"), {
            date: departed.toLocaleDateString(locale, { timeZone }),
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
  const at = new Date(correction.openedAt);
  const when = at.toLocaleString(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(isVenueToday(at, timeZone) ? {} : { day: "2-digit", month: "2-digit", year: "numeric" }),
  });
  return {
    label: fill(t(waiting ? "find_page.refund_row_waiting" : "find_page.refund_row_left"), {
      invoice: correction.invoiceNumber,
      when,
      reason: correction.reason,
    }),
    value: formatMoney(waiting ? correction.pending : correction.left, locale),
  };
}
