import "@waitron/ui/src/components/wt-spinner.js";
import { floorZoneMarkStyles } from "../widgets/floor-bar-styles.js";
import { dotParts, dotPartStyles } from "@waitron/ui/src/dot-parts.js";
import { css, html, nothing, type TemplateResult } from "lit";
import {
  browserTimeZone,
  calendarDateKey,
  compareDecimal,
  decimal,
  foldForSearch,
  formatBusinessDate,
  formatMoney,
  formatRecentDate,
  bookingTableNames,
  formatUpcomingDay,
  textSearch,
} from "@waitron/shared";
import type {
  FoundPayment,
  FoundRow,
  SalePlace,
  TransactionRow,
  UpcomingBooking,
} from "../api/find-bill-types.js";
import { clockTime, countText, currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-lozenge.js";

import { billNumberLabel } from "../state/bill-state.js";
import { PAYMENT_STATES, moneyPlus } from "../state/bill-payment.js";

export function tipTitle(row: TransactionRow) {
  return (
    [
      placeName(row),
      row.billNumber == null ? null : billNumberLabel({ billNumber: row.billNumber }),
    ]
      .filter(Boolean)
      .join(" · ") || "—"
  );
}

export function remainingTip(row: TransactionRow) {
  return (
    row.keptTips?.reduce<string>((total, share) => moneyPlus(total, share.remaining), "0.00") ??
    row.amount
  );
}

const label = (key: string) => t(`find_page.${key}` as StringKey);

function earlierDay(at: Date, timeZone: string) {
  if (isVenueToday(at, timeZone)) return null;
  const day = calendarDateKey(at, timeZone);
  return formatRecentDate(day, currentLocale(), { now: new Date(), timeZone });
}

/** The day of `issuedAt` where it is not today, else its time. */
export function dayOrTime(issuedAt: string, timeZone = browserTimeZone()): string {
  const at = new Date(issuedAt);
  return earlierDay(at, timeZone) ?? clockTime(at, timeZone);
}

export function rowTime(issuedAt: string, timeZone: string) {
  const at = new Date(issuedAt);
  const time = clockTime(at, timeZone);
  const day = earlierDay(at, timeZone);
  return day ? html`${day}<br />${time}` : time;
}

const isVenueToday = (at: Date, timeZone: string) =>
  calendarDateKey(at, timeZone) === calendarDateKey(new Date(), timeZone);

/** Whether the row's date column shows a day above the time; a kept tip or an
 * overpaid bill has no such column. */
export function showsAnotherDay(
  row: import("../api/find-bill-types.js").FoundRow,
  timeZone: string,
): boolean {
  if ("type" in row && (row.type === "tip" || row.type === "overpaid")) return false;
  return !isVenueToday(new Date(row.issuedAt), timeZone);
}

/** Where a sale was: its bill's name or tables, else its order number, else its customer;
 * null when it names nowhere. */
export function placeName(row: SalePlace): string | null {
  if (row.tableName) return row.tableName;
  if (row.orderNumber !== null)
    return [row.zoneName, fill(label("order_number"), { number: String(row.orderNumber) })]
      .filter(Boolean)
      .join(" · ");
  return row.customerName;
}

/** The opened receipt's subtitle: where, when and by whom. */
export function foundLine(row: TransactionRow, timeZone: string): string {
  return receiptSubtitle(placeName(row), row.issuedAt, row.staff?.name, timeZone);
}

export function receiptSubtitle(
  place: string | null | undefined,
  issuedAt: string,
  by: string | null | undefined,
  timeZone?: string,
): string {
  return [place, dayOrTime(issuedAt, timeZone), by].filter(Boolean).join(" · ");
}

function wayIcon(row: TransactionRow): string | null {
  if (row.type === "refund") return "undo";
  const method = row.methods[0]?.method;
  return method === "card" || method === "cash" ? method : null;
}

const withoutUnpaid = new Set<TransactionRow["type"]>([
  "correction",
  "full-correction",
  "cancellation",
  "full-cancellation",
  "receipt-credit",
  "replacement",
  "full-replacement",
]);

function ways(row: TransactionRow): string {
  const paid = row.methods
    .map((way, index) => {
      const prefix = index === 0 ? "" : "joined_";
      return way.method === "card" && way.last4
        ? fill(label(`${prefix}card_digits`), { last4: way.last4 })
        : label(`${prefix}${way.method}`);
    })
    .join(", ");
  const cancelled = row.type === "full-invoice" ? "cancelled_invoice" : "cancelled";
  const nothingOwed = row.amount === "0.00" && !row.cancelled;
  const unpaid =
    withoutUnpaid.has(row.type) || nothingOwed ? null : label(row.cancelled ? cancelled : "unpaid");
  return [paid || unpaid, row.staff?.name].filter(Boolean).join(" · ");
}

/** Whether `customer` holds every word of `name`; the space after it makes the last one whole too. */
function holdsName(customer: string, name: string): boolean {
  return textSearch(`${name} `)?.rank(foldForSearch(customer)) !== undefined;
}

function detail(row: TransactionRow, shownPlace: string): string {
  const invoice =
    row.type === "full-invoice" ||
    row.type === "full-correction" ||
    row.type === "full-cancellation" ||
    row.type === "full-replacement";
  const customer = invoice && row.customerName !== shownPlace ? row.customerName : null;
  const guest = row.guestName;
  const said =
    guest && (shownPlace.split(" · ").includes(guest) || (customer && holdsName(customer, guest)));
  return [said ? null : guest, customer || ways(row)].filter(Boolean).join(" · ");
}

function receiptNumber(number: string) {
  const series = number.lastIndexOf("/") + 1;
  if (series === 0) return html`<span class="whole">${number}</span>`;
  return html`<span class="whole">${number.slice(0, series)}</span><wbr /><span class="whole"
      >${number.slice(series)}</span
    >`;
}

export function findBillRow(
  row: TransactionRow,
  options: { timeZone: string; disabled: boolean; waiting?: boolean; open: () => void },
) {
  const where = row.tables ?? placeName(row) ?? "—";
  const value = row.type === "tip" ? remainingTip(row) : row.amount;
  const amount = formatMoney(value, currentLocale());
  const shown =
    row.amountMatch === "amount" && value === row.amount
      ? html`<span class="hl">${amount}</span>`
      : amount;
  const undecided = row.type === "overpaid";
  if (row.type === "tip" || undecided) {
    const day = formatBusinessDate(
      row.businessDay ?? calendarDateKey(new Date(row.issuedAt), options.timeZone),
      currentLocale(),
    );
    return html`<button
      type="button"
      class="sale tip"
      data-transaction=${row.transactionId}
      ?disabled=${options.disabled}
      @click=${options.open}
    >
      <span class="place" data-place>${tipTitle(row)}</span>
      <wt-lozenge data-tag tone=${undecided ? "danger" : "neutral"}
        >${t(undecided ? "bill_pay.overpaid" : "bill_pay.tip")}</wt-lozenge
      >
      <span class="way" data-way
        ><span class="detail"
          >${day} ·
          ${undecided ? t(row.closedAtDayClose ? "find_page.undecided" : "find_page.undecided_counter") : fill(label("kept_by"), { name: row.staff?.name ?? "—" })}</span
        ></span
      >
      <span class="amount" data-amount>${shown}</span>
    </button>`;
  }
  return documentRow(row, options, where, shown, detail(row, where), wayIcon(row));
}

export function paymentRow(
  row: FoundPayment,
  timeZone: string,
  disabled: boolean,
  mixed: boolean,
  emit: (name: string, detail: unknown) => void,
) {
  const p = row.payment;
  const money = (amount: string) => formatMoney(amount, currentLocale());
  const place =
    p.place ||
    (p.orderNumber == null ? "—" : fill(label("order_number"), { number: String(p.orderNumber) }));
  const way =
    p.method === "card" && p.last4
      ? fill(label("card_digits"), { last4: p.last4 })
      : label(p.method);
  const unavailable = !p.bill && !p.saleId;
  const description = dotParts([
    ...(p.state === "received"
      ? []
      : [
          html`<span data-payment-state=${p.state}
            >${p.state === "pending" ? html`<wt-icon name="clock" aria-hidden="true"></wt-icon> ` : nothing}${t(PAYMENT_STATES[p.state])}</span
          >`,
        ]),
    ...(p.abandoned ? [label("cancelled")] : []),
    way,
    ...(Number(p.tip) > 0 ? [t("bill_pay.tip") + " " + money(p.tip)] : []),
    ...(p.name ? [p.name] : []),
  ]);
  const part =
    p.total && compareDecimal(decimal(p.amount), moneyPlus(p.total, p.tip)) < 0
      ? fill(label("of_total"), { total: money(p.total) })
      : null;
  const open = () => {
    if (p.bill)
      return emit(
        "find-bill-open",
        p.bill.copiedCollection ? { row: p.bill, timeZone } : { row: p.bill },
      );
    emit("find-payment-open", {
      payment: p,
      found: receiptSubtitle(place, row.issuedAt, p.name, timeZone),
    });
  };
  return documentRow(
    { ...row, type: mixed ? "payment" : "sale", invoiceNumber: null },
    { timeZone, disabled: disabled || unavailable, unavailable, open, part },
    place,
    money(p.amount),
    description,
    p.method === "card" || p.method === "cash" ? p.method : null,
  );
}

function rowIcon(iconName: string | null) {
  return iconName
    ? html`<wt-icon name=${iconName} size="lg" aria-hidden="true"></wt-icon>`
    : nothing;
}

export function kindBadge(type: string, iconName: string | null, amount?: string) {
  return html`<span class="kind" data-kind
    >${rowIcon(iconName)}<wt-lozenge data-tag wrap tone=${type === "refund" ? "danger" : "neutral"}
      >${label(type)}</wt-lozenge
    >${amount ? html`<span class="whole">${amount}</span>` : nothing}</span
  >`;
}

export function documentRow(
  row: Pick<TransactionRow, "transactionId" | "issuedAt" | "invoiceNumber"> & {
    type: TransactionRow["type"] | "payment";
  },
  options: {
    timeZone: string;
    disabled: boolean;
    open: () => void;
    reason?: string;
    waiting?: boolean;
    part?: string | null;
    unavailable?: boolean;
  },
  where: string,
  shown: unknown,
  description: string | TemplateResult[],
  iconName: string | null,
) {
  return html`<button
    type="button"
    class="sale"
    title=${options.reason ?? nothing}
    data-transaction=${row.transactionId}
    ?data-unavailable=${options.unavailable}
    ?disabled=${options.disabled && !options.waiting}
    aria-busy=${options.waiting || nothing}
    @click=${options.open}
  >
    <span class="time" data-time
      >${options.waiting ? html`<wt-spinner decorative></wt-spinner>` : rowTime(row.issuedAt, options.timeZone)}</span
    >
    <span class="place" data-place>${where}</span>
    <span class="amount" data-amount>${shown}</span>
    ${row.type === "sale" ? nothing : kindBadge(row.type, iconName)}
    <span class="way" data-way>
      ${row.type === "sale" ? rowIcon(iconName) : nothing}
      <span class="detail">${description}</span>
    </span>
    <span class="number" data-number
      >${row.invoiceNumber ? receiptNumber(row.invoiceNumber) : (options.part ?? nothing)}</span
    >
  </button>`;
}

export function bookingGroups(bookings: UpcomingBooking[], rows: FoundRow[], timeZone: string) {
  const coming = bookings.filter((booking) => !booking.past);
  const recent = bookings.filter((booking) => booking.past).reverse();
  if (!recent.length) return { coming, past: rows };
  const past: (UpcomingBooking | FoundRow)[] = [];
  let next = 0;
  for (const row of rows) {
    const day = calendarDateKey(new Date(row.issuedAt), timeZone);
    while (next < recent.length && recent[next]!.bookingDate >= day) past.push(recent[next++]!);
    past.push(row);
  }
  return { coming, past: past.concat(recent.slice(next)) };
}

export function upcomingBookingRow(
  booking: UpcomingBooking,
  options: { timeZone: string; disabled: boolean; open: () => void },
) {
  const line = [
    t("found_booking.title"),
    booking.bookingTime.slice(0, 5),
    countText(booking.partySize, "floor.job_guests", "floor.job_guest"),
  ];
  return html`<button
    type="button"
    class="sale"
    data-booking=${booking.id}
    ?disabled=${options.disabled}
    @click=${options.open}
  >
    <span class="time"
      >${formatUpcomingDay(booking.bookingDate, currentLocale(), { timeZone: options.timeZone })}</span
    >
    <span class="place">${booking.contactName}</span>
    <span class="amount"></span>
    <span class="way"><span class="detail">${line.join(" · ")}</span></span>
    <span class="number">${bookingTableNames(booking.tables)}</span>
  </button>`;
}

export const findBillRowStyles = css`
  [data-transactions][data-other-days] {
    --find-bill-date-size: calc(5 * var(--wt-font-size-md));
  }
  .sale {
    display: grid;
    grid-template-columns:
      var(--find-bill-date-size, calc(var(--wt-space-6) + var(--wt-space-4)))
      minmax(calc(3 * var(--wt-space-6)), 1fr)
      auto;
    column-gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    row-gap: calc(var(--wt-space-1) / 2);
    align-items: center;
    inline-size: 100%;
    min-block-size: var(--wt-tap-min);
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    border: 0;
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    font-size: var(--wt-font-size-md);
    text-align: start;
    cursor: pointer;
  }
  ${floorZoneMarkStyles}
  ${dotPartStyles}
  [data-unavailable] {
    opacity: var(--wt-opacity-disabled);
  }
  .sale:has([data-payment-state]) .amount {
    font-weight: normal;
    color: var(--wt-color-text-muted);
  }
  [data-payment-state] {
    color: var(--wt-color-danger);
  }
  [data-payment-state] wt-icon {
    vertical-align: middle;
  }
  [data-payment-state="pending"] {
    color: var(--wt-color-warning);
  }
  [data-bill] .detail {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  [data-bill] .way:last-child {
    grid-column: 2 / -1;
  }
  .guest {
    font-weight: normal;
    color: var(--wt-color-text-muted);
  }
  [data-mark] {
    color: var(--floor-mark-color, var(--wt-color-warning));
  }
  :is([data-mark="overdue"], [data-mark="forgotten"]) {
    font-weight: var(--wt-font-weight-bold);
  }
  [data-mark]::before {
    content: "";
    display: inline-block;
    inline-size: var(--wt-space-3);
    block-size: var(--wt-space-3);
    border-radius: var(--wt-radius-full);
    margin-inline-end: var(--wt-space-1);
    background: currentColor;
  }
  :is([data-mark="clearing"], [data-mark="moving"])::before {
    background: transparent;
    outline: var(--floor-mark-outline);
  }
  .sale.tip {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .tip .way {
    grid-column: 1;
  }
  .tip wt-lozenge {
    justify-self: end;
  }
  .sale:disabled {
    cursor: not-allowed;
  }
  .sale:not(:disabled):is(:hover, :active) {
    background: var(--wt-color-field-fill);
  }
  .sale:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .time {
    grid-row: 1 / span 2;
    align-self: start;
    padding-block-start: calc(var(--wt-space-1) / 2);
    color: var(--wt-color-text-muted);
    font-variant-numeric: tabular-nums;
  }
  .place,
  .amount {
    font-size: var(--wt-font-size-till-action);
  }
  .place {
    min-inline-size: 0;
    overflow-wrap: anywhere;
    font-weight: var(--wt-font-weight-bold);
  }
  .amount {
    justify-self: end;
    font-variant-numeric: tabular-nums;
    font-weight: var(--wt-font-weight-bold);
    white-space: nowrap;
  }
  .hl {
    padding-inline: calc(var(--wt-space-1) / 2);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-surface-lifted);
    color: var(--wt-color-text);
  }
  /* The kind takes its own line across the number's column too: a phone's middle column is narrower than the longest kinds. */
  .kind {
    grid-column: 2 / -1;
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-inline-size: 0;
  }
  .way {
    grid-column: 2;
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-1);
    min-inline-size: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .kind wt-icon,
  .way wt-icon {
    flex: none;
  }
  .detail {
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  /* Centres the icon on the first line only. */
  .way wt-icon + .detail {
    padding-block-start: calc((var(--wt-font-size-lg) - 1lh) / 2);
  }
  .number {
    grid-column: 3;
    justify-self: end;
    text-align: end;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .whole {
    white-space: nowrap;
  }
`;
