import { cancelledRefundAmount } from "../state/bill-payment.js";
import type { BillBalance } from "../api/payments-api.js";
import type { CurrentOrders } from "../api/kitchen-api.js";
import { toCorrectKey } from "../state/floor-look.js";
import { shownToCorrect } from "../state/table-precedence.js";
import { orderAlert } from "../state/order-alerts.js";
import { alertWords } from "../widgets/order-alert.js";
import { orderBillSheet, orderBillSheetStyles, billActionRow } from "./order-bill-sheet.js";
import { type TemplateResult, css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { compareDecimal, decimal, formatMoney, isZeroDecimal } from "@waitron/shared";
import type { PartyBill, TableParty, TableState } from "../api/floor-api.js";
import { tablesLabel } from "../widgets/table-targets.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  billLabel,
  billNumberLabel,
  owing,
  payOf,
  shownBills,
  wholeOverpaidOf,
} from "../state/bill-state.js";
import { dropdownBoxChevron } from "../widgets/dropdown-box-styles.js";
import { unsentDescription } from "../state/unsent-description.js";
import { checkColumnRowStyles } from "./check-column-rows.js";
import type { AdjustTarget } from "../state/adjust-target.js";

function owes(
  bill: PartyBill,
  amount: string | null = payOf(bill),
  balance: BillBalance | null = null,
  /** What nothing left to pay reads as, instead of a zero amount. */
  zeroWords?: string,
): string | undefined {
  if (bill.deferred === true) return t("table.bill_deferred");
  if (bill.leftUnpaid && bill.status !== "settled") return t("departure.left_unpaid");
  if (paidInFull(bill)) return t("table.bill_paid");
  if (amount === null) return undefined;
  const full = cancelledRefundAmount(balance);
  if (bill.cancelled && full === undefined) return undefined;
  const overpaid = full ?? bill.wholeOverpaid ?? bill.overpaid;
  if (overpaid === undefined && zeroWords && isZeroDecimal(decimal(amount))) return zeroWords;
  return overpaid === undefined
    ? formatMoney(decimal(amount), currentLocale())
    : fill(t("table.bill_overpaid"), {
        amount: formatMoney(decimal(overpaid), currentLocale()),
      });
}

/** What nothing left to pay on a reopened bill reads as, unless it holds dishes with no price yet. */
function reopenedWords(bill: PartyBill, unpriced: boolean): string | undefined {
  return bill.reopened && !unpriced ? t("table.bill_reopened") : undefined;
}

export function titleReopened(bill: PartyBill | undefined): TemplateResult | typeof nothing {
  return bill?.reopened
    ? html`${" "}<span data-title-reopened>· ${t("table.bill_reopened")}</span>`
    : nothing;
}

/** Closed and not deferred, whatever money the bill still holds or owes; `paidInFull` checks the money. */
export function isPaid(bill: PartyBill | undefined): boolean {
  return bill?.status === "settled" && bill.deferred !== true;
}

/** Reopen bill in the bill's menu opens it again as the same bill, cancelling no receipt: paid,
 * or printed and not recorded as left unpaid. */
export function reopensInPlace(bill: PartyBill): boolean {
  return isPaid(bill) || (bill.status === "placed" && bill.leftUnpaid !== true);
}

/** For a bill not cancelled: its receipt was corrected to zero and no payment on account or tip is
 * known to stand, so the box will not reopen it. Until the payments are read, true only for a bill
 * with no payment or a total of 0.00. */
export function correctedToZero(bill: PartyBill, balance: BillBalance | null): boolean {
  const zero = (amount = "0") => isZeroDecimal(decimal(amount));
  if (!bill.correctives?.length || bill.amountDue === undefined || !zero(bill.amountDue))
    return false;
  if (balance !== null && !zero(balance.tips)) return false;
  if (zero(bill.total) || !bill.hasPayments) return true;
  return balance !== null && !balance.payments.some((paid) => paid.hasTicket && !zero(paid.left));
}

function paidInFull(bill: PartyBill | undefined): boolean {
  return (
    isPaid(bill) &&
    bill !== undefined &&
    wholeOverpaidOf(bill) === null &&
    compareDecimal(decimal(bill.outstanding), decimal("0")) <= 0
  );
}

const unsentIcon = html`<wt-icon name="floor-unsent" aria-hidden="true"></wt-icon>`;

/** Slice 11, D2: the shown bills other than the one on screen holding this person's unsent dishes. */
function othersUnsent(
  bills: readonly PartyBill[],
  party: TableParty,
  billId: string | undefined,
  personId: string,
): PartyBill[] {
  return bills.filter(
    (bill) =>
      bill.workingOrderId !== billId &&
      party.unsentDrafts.some(
        (draft) =>
          draft.billId === bill.workingOrderId && draft.ownerId === personId && draft.lineCount > 0,
      ),
  );
}

/** The bill holds saved unsent dishes and carries no price for them. */
function unsentUnpriced(bill: PartyBill, party: TableParty): boolean {
  return (
    bill.unsentAmount === undefined &&
    party.unsentDrafts.some((draft) => draft.billId === bill.workingOrderId && draft.lineCount > 0)
  );
}

function billUnsentDetails(
  bill: PartyBill,
  party: TableParty,
  marked: boolean,
  personId: string,
): TemplateResult {
  const unsent = party.unsentDrafts.filter((draft) => draft.billId === bill.workingOrderId);
  return html`${
    marked
      ? html`<span class="bill-unsent-mark" data-bill-row-unsent-mark
          >${unsentIcon}${t("floor.unsent_mark")}</span
        >`
      : nothing
  }
  ${unsent.map(
    (draft) => html`<span class="bill-row-unsent">${unsentDescription(draft, personId)}</span>`,
  )}`;
}

export interface BillSwitcherOptions {
  balance: BillBalance | null;
  orders?: CurrentOrders | null;
  party: TableParty | null;
  /** The floor, for the full table names in the picker. */
  tables: readonly TableState[];
  bills: readonly PartyBill[];
  /** The bill on screen. */
  billId: string | undefined;
  /** Who is signed in: another bill holding their unsent dishes is marked. */
  personId: string;
  tableName: string;
  /** What Pay shows for the bill on screen, its unsent dishes counted, `null` while Pay shows no
   * amount. */
  shownOwes?: string | null;
  /** Pay shows no amount because waiting cards take all of the bill on screen. */
  shownCardsTakeAll?: boolean;
  /** + New bill is out, so it is drawn quiet and a tap on it does nothing. */
  newBillBusy: boolean;
  place(): void;
  onSwitch(workingOrderId: string): void;
  onNewBill(): void;
}

export function billSwitcher(options: BillSwitcherOptions): TemplateResult | typeof nothing {
  const { party, billId } = options;
  if (party === null) return nothing;
  const bills = shownBills(options.bills);
  if (bills.length < 2) return nothing;
  const shown = bills.find((bill) => bill.workingOrderId === billId);
  const name =
    shown === undefined ? t("table.bills_title") : (shown.billName ?? billNumberLabel(shown));
  const owedBy = (bill: PartyBill) => {
    const onScreen = bill.workingOrderId === billId;
    const unpriced = unsentUnpriced(bill, party);
    const zeroWords = reopenedWords(bill, unpriced);
    const owed = onScreen
      ? owes(bill, options.shownOwes, options.balance, zeroWords)
      : owes(bill, payOf(bill), null, zeroWords);
    const cardsTakeAll = onScreen ? options.shownCardsTakeAll : payOf(bill) === null && !unpriced;
    return owed === undefined && cardsTakeAll && owing(bill) && !bill.cancelled
      ? t("bill_pay.reserved")
      : owed;
  };
  const tables = tablesLabel(party.tableIds, options.tables) || party.displayName;
  const heading = `${t("table.bills_title")} · ${tables}`;
  const now = Date.now();
  const row = options.tables.find((table) => table.party?.id === party.id);
  const toCorrect = row ? shownToCorrect({ ...row, floorPerson: options.personId }, now) : [];
  const marked = othersUnsent(bills, party, billId, options.personId);
  return html`<wt-row-actions
    slot="title"
    class="bill-switcher table-action-sheet"
    data-bill-switcher
    bottom-sheet
    sheet-heading=${heading}
    label=${[options.tableName, name, ...(shown?.reopened ? [t("table.bill_reopened")] : [])].join(" · ")}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      (event.currentTarget as HTMLElement).toggleAttribute("data-open", event.detail.open);
      if (event.detail.open) options.place();
    }}
  >
    <span slot="trigger" class="bill-switcher-trigger">
      <span class="bill-switcher-names">
        <span class="bill-switcher-table">${options.tableName}${shown?.reopened ? "" : " ·"}</span>
        <span class="bill-switcher-name">${shown?.reopened ? "· " : ""}${name}</span>
      </span>
      ${titleReopened(shown)} ${dropdownBoxChevron}
    </span>
    <div role="menu" class="bill-switcher-menu" aria-label=${heading}>
      ${bills.map((bill) => {
        const wait = orderAlert(
          options.orders?.courseLateness?.filter(
            (item) => item.workingOrderId === bill.workingOrderId,
          ),
        );
        const course = options.orders?.retainedCourses.find((item) => item.id === wait?.courseId);
        const correct = toCorrect.find((signal) => signal.billId === bill.workingOrderId);
        const icon = wait
          ? html`<wt-icon
              data-wait=${wait.band}
              name="floor-timer"
              size="lg"
              aria-hidden="true"
            ></wt-icon>`
          : correct &&
            html`<wt-icon
              data-to-correct
              name="floor-bill"
              size="lg"
              aria-hidden="true"
            ></wt-icon>`;
        return html`<button
          type="button"
          role="menuitemradio"
          data-row-choice
          data-switch-bill=${bill.workingOrderId}
          aria-checked=${bill.workingOrderId === billId ? "true" : "false"}
          @click=${() => {
            if (bill.workingOrderId !== billId) options.onSwitch(bill.workingOrderId);
          }}
        >
          ${
            icon && bill.workingOrderId !== billId
              ? icon
              : html`<wt-icon data-row-check name="check" size="lg" aria-hidden="true"></wt-icon>`
          }
          <wt-menu-row label=${billLabel(bill)} .value=${owedBy(bill)} .check=${paidInFull(bill)}>
          </wt-menu-row>
          ${wait ? alertWords(wait, now, course?.name) : nothing}
          ${correct ? html`<span data-to-correct>${t(toCorrectKey(correct))}</span>` : nothing}
          ${bill.workingOrderId === billId ? nothing : billUnsentDetails(bill, party, marked.includes(bill), options.personId)}
        </button>`;
      })}
      <button
        type="button"
        role="menuitem"
        data-row-choice
        data-new-bill
        aria-disabled=${options.newBillBusy ? "true" : nothing}
        @click=${() => {
          if (!options.newBillBusy) options.onNewBill();
        }}
      >
        <wt-icon name="plus" size="lg" aria-hidden="true"></wt-icon>
        <wt-menu-row label=${t("table.new_bill_menu")}></wt-menu-row>
      </button>
    </div>
  </wt-row-actions>`;
}

/** Discount on the bill on screen, named as the bills list names it. */
export function discountBillRow(
  name: string,
  total: string,
  discount: (event: Event, target: AdjustTarget) => void,
): TemplateResult {
  return billActionRow(
    "table.discount_bill_dialog",
    (event) => discount(event, { lineId: null, name, quantity: null, total, unitTotal: null }),
    { hook: "discount" },
  );
}

export function billActions(
  bill: PartyBill,
  tableMenu: TemplateResult,
  items: readonly (TemplateResult | typeof nothing)[],
  place: () => void,
  /** What Pay shows for this bill, its unsent dishes counted, `null` while Pay shows no amount. */
  payOwes: string | null,
  balance: BillBalance | null,
  party: TableParty | null,
): TemplateResult {
  const unpriced = party !== null && unsentUnpriced(bill, party);
  const owed = owes(bill, payOwes, balance, reopenedWords(bill, unpriced));
  const number = billNumberLabel(bill);
  return orderBillSheet({
    heading: owed === undefined ? number : `${number} · ${owed}`,
    before: tableMenu,
    items,
    place,
  });
}

export const billControlStyles = css`
  ${orderBillSheetStyles}
  .bill-switcher {
    display: block;
    min-inline-size: 0;
  }
  .bill-switcher::part(trigger) {
    display: flex;
    max-inline-size: 100%;
    min-block-size: var(--wt-tap-min);
    padding-inline: var(--wt-space-1);
    font-weight: var(--wt-font-weight-bold);
    font-size: var(--wt-font-size-lg);
  }
  .bill-switcher::part(trigger):focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .bill-switcher::part(popup) {
    text-align: start;
    white-space: normal;
    font-weight: var(--wt-font-weight-normal);
  }
  .bill-switcher-menu {
    --wt-bill-row-text-size: max(var(--wt-menu-row-label-size), var(--wt-font-size-md));
  }
  .bill-switcher::part(rows) {
    padding-block-end: max(
      calc(var(--wt-space-4) + var(--wt-space-1)),
      env(safe-area-inset-bottom)
    );
  }
  ${checkColumnRowStyles(css`.bill-switcher-menu [data-row-choice]`)}
  .bill-switcher .bill-switcher-menu [data-row-choice] {
    padding-inline-end: var(--wt-space-1);
  }
  .bill-switcher-menu [data-switch-bill][aria-checked="true"]:not(:hover, :active) {
    background: transparent;
  }
  .bill-switcher-menu [data-row-choice]:focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .bill-switcher-menu > [data-row-choice]:last-child {
    border-block-end-color: transparent;
  }
  .bill-switcher-menu wt-menu-row {
    --wt-menu-row-label-size: var(--wt-bill-row-text-size);
    --wt-font-size-md: var(--wt-bill-row-text-size);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .bill-switcher-menu wt-menu-row::part(trailing) {
    flex: 1000 1 0;
    justify-content: end;
    min-inline-size: calc(100% / 3);
    overflow-wrap: normal;
  }
  .bill-switcher-menu wt-menu-row::part(check) {
    color: var(--wt-color-text-muted);
  }
  .bill-switcher-menu [data-row-choice] > wt-icon {
    inline-size: var(--wt-font-size-xl);
    block-size: var(--wt-font-size-xl);
  }
  .bill-switcher-menu [data-new-bill]:not([aria-disabled="true"]) {
    color: var(--wt-color-primary-text);
  }
  .bill-switcher-menu [data-new-bill] wt-menu-row,
  .bill-switcher-menu [data-new-bill][aria-disabled="true"] > wt-icon {
    color: inherit;
  }
  .bill-switcher-menu [data-row-choice] [data-wait],
  .bill-switcher-menu [data-row-choice] [data-to-correct],
  .bill-switcher-menu [data-course-alert] {
    color: var(--wt-color-warning);
    font-weight: var(--wt-font-weight-bold);
  }
  .bill-switcher-menu [data-row-choice] [data-wait="forgotten"],
  .bill-switcher-menu [data-course-alert="forgotten"] {
    color: var(--wt-color-danger);
  }
  .bill-switcher-menu
    :is(.bill-row-unsent, .bill-unsent-mark, [data-course-alert], span[data-to-correct]) {
    grid-column: 2;
    margin-inline: var(--wt-space-2) var(--wt-space-4);
    padding-block-end: var(--wt-space-1);
  }
  .bill-switcher-menu :is([data-course-alert], span[data-to-correct]) {
    margin-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    margin-block-start: calc(-1 * var(--wt-space-2));
    padding-block-end: var(--wt-space-3);
  }
  .table-menu-heading {
    padding: var(--wt-space-1) var(--wt-space-4);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .bill-row-unsent {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .bill-switcher-trigger,
  .bill-switcher-names,
  .order-table-title:has(> [data-title-reopened]) {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-inline-size: 0;
    white-space: nowrap;
  }
  .bill-switcher-name,
  [data-title-reopened],
  .bill-switcher-trigger > wt-icon {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  .bill-switcher-name,
  .bill-switcher-names:has(~ [data-title-reopened]) > *,
  [data-title-name] {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Wraps out of sight once only about a letter and "…" would fit, before the table's name is cut. */
  .bill-switcher-names:has(~ [data-title-reopened]) {
    flex-flow: wrap;
    justify-content: flex-end;
    block-size: 1lh;
    overflow: hidden;
    > .bill-switcher-name {
      flex: 1 1 calc(2.25 * var(--wt-font-size-lg));
      max-inline-size: max-content;
    }
  }
  .bill-switcher-trigger > wt-icon {
    flex: none;
  }
  .bill-unsent-mark {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
  }
`;
