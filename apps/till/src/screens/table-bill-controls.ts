import { type TemplateResult, css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { decimal, formatMoney } from "@waitron/shared";
import type { PartyBill, TableParty, TableState } from "../api/floor-api.js";
import { tablesLabel } from "../widgets/table-targets.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  amountToPay,
  billLabel,
  billNumberLabel,
  shownBills,
  stillOwed,
} from "../state/bill-state.js";
import { dropdownBoxChevron } from "../widgets/dropdown-box-styles.js";
import { unsentDescription } from "../state/unsent-description.js";
import { tableActionIcon } from "../widgets/table-party-actions.js";
import { checkColumnRowStyles } from "./check-column-rows.js";
import type { AdjustTarget } from "../state/adjust-target.js";

function owes(
  bill: PartyBill,
  amount: string | null = amountToPay(stillOwed(bill)),
): string | undefined {
  if (bill.deferred === true) return t("table.bill_deferred");
  if (bill.leftUnpaid && bill.status !== "settled") return t("departure.left_unpaid");
  if (bill.status === "settled") return t("table.bill_paid");
  if (amount === null) return undefined;
  return bill.overpaid === undefined
    ? formatMoney(decimal(amount), currentLocale())
    : fill(t("table.bill_overpaid"), {
        amount: formatMoney(decimal(bill.overpaid), currentLocale()),
      });
}

function isPaid(bill: PartyBill | undefined): boolean {
  return bill?.status === "settled" && bill.deferred !== true;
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
   * amount; other bills show what the box says they owe, as the till does not know their unsent
   * dishes' prices. */
  shownOwes?: string | null;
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
  const owedBy = (bill: PartyBill) =>
    owes(bill, bill.workingOrderId === billId ? options.shownOwes : undefined);
  const tables = tablesLabel(party.tableIds, options.tables) || party.displayName;
  const heading = `${t("table.bills_title")} · ${tables}`;
  const marked = othersUnsent(bills, party, billId, options.personId);
  return html`<wt-row-actions
    slot="title"
    class="bill-switcher table-action-sheet"
    data-bill-switcher
    bottom-sheet
    sheet-heading=${heading}
    label=${`${options.tableName} · ${name}`}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      (event.currentTarget as HTMLElement).toggleAttribute("data-open", event.detail.open);
      if (event.detail.open) options.place();
    }}
  >
    <span slot="trigger" class="bill-switcher-trigger">
      <span class="bill-switcher-table">${options.tableName} ·</span>
      <span class="bill-switcher-name">${name}</span>
      ${dropdownBoxChevron}
    </span>
    <div role="menu" class="bill-switcher-menu" aria-label=${heading}>
      ${bills.map(
        (bill) =>
          html`<button
            type="button"
            role="menuitemradio"
            data-row-choice
            data-switch-bill=${bill.workingOrderId}
            aria-checked=${bill.workingOrderId === billId ? "true" : "false"}
            @click=${() => {
              if (bill.workingOrderId !== billId) options.onSwitch(bill.workingOrderId);
            }}
          >
            <wt-icon data-row-check name="check" size="lg" aria-hidden="true"></wt-icon>
            <wt-menu-row label=${billLabel(bill)} .value=${owedBy(bill)} .check=${isPaid(bill)}>
            </wt-menu-row>
            ${billUnsentDetails(bill, party, marked.includes(bill), options.personId)}
          </button>`,
      )}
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

export function billActionRow(
  key: StringKey,
  choose: (event: Event) => void,
  {
    action,
    hook,
    disabled = false,
    direct = false,
    value = "",
  }: {
    action?: string;
    hook?: "discount" | "invoice" | "receipt" | "cancel-credit" | "reopen";
    disabled?: boolean;
    direct?: boolean;
    value?: string;
  },
): TemplateResult {
  return html`<button
    type="button"
    data-row-choice
    data-action=${action ?? nothing}
    ?data-record-departure=${action === "left-unpaid"}
    ?data-discount-bill=${hook === "discount"}
    ?data-choose-bill-invoice=${hook === "invoice"}
    ?data-bill-receipt=${hook === "receipt"}
    ?data-cancel-credit=${hook === "cancel-credit"}
    ?data-split-after-print=${hook === "reopen"}
    ?disabled=${disabled}
    @click=${choose}
  >
    <wt-menu-row label=${t(key)} .value=${value} ?chevron=${!direct}
      >${tableActionIcon(key)}</wt-menu-row
    >
  </button>`;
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
  payOwes?: string | null,
): TemplateResult {
  const owed = owes(bill, payOwes);
  const number = billNumberLabel(bill);
  return html`<wt-row-actions
    slot="action"
    class="bill-menu table-action-sheet"
    data-table-menu
    bottom-sheet
    panel
    iconSize="lg"
    label=${t("table.bill_actions")}
    sheet-heading=${owed === undefined ? number : `${number} · ${owed}`}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      if (event.target !== event.currentTarget) return;
      (event.currentTarget as HTMLElement).toggleAttribute("data-open", event.detail.open);
      if (event.detail.open) place();
    }}
  >
    ${tableMenu}
    <div data-table-menu-bill>${items}</div>
  </wt-row-actions>`;
}

export const billControlStyles = css`
  ${actionChoiceStyles}
  :is(.bill-switcher, .bill-menu, .party-menu) {
    --wt-menu-sheet-panel-breakpoint: Infinity;
  }
  :is(.bill-switcher, .bill-menu, .party-menu)::part(heading) {
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-lg);
    letter-spacing: normal;
    text-transform: none;
    overflow-wrap: anywhere;
  }
  :is(.bill-switcher, .bill-menu, .party-menu)::part(popup) {
    background-clip: content-box;
  }
  .bill-menu:has(.party-menu[data-open])::part(popup) {
    background-color: transparent;
  }
  .bill-menu:has(.party-menu[data-open])::part(sheet) {
    opacity: 0;
  }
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
    white-space: nowrap;
  }
  .bill-switcher-menu wt-menu-row::part(check) {
    color: var(--wt-color-text-muted);
  }
  .bill-switcher-menu [data-row-check] {
    scale: 1 1.05;
    translate: 0 -1.25%;
  }
  .bill-switcher-menu [data-new-bill]:not([aria-disabled="true"]) {
    color: var(--wt-color-primary-text);
  }
  .bill-switcher-menu [data-new-bill] wt-menu-row,
  .bill-switcher-menu [data-new-bill][aria-disabled="true"] > wt-icon {
    color: inherit;
  }
  .bill-switcher-menu :is(.bill-row-unsent, .bill-unsent-mark) {
    grid-column: 2;
    margin-inline: var(--wt-space-2) var(--wt-space-4);
    padding-block-end: var(--wt-space-1);
  }
  .bill-menu {
    flex: none;
  }
  .bill-menu::part(trigger) {
    box-sizing: border-box;
    width: var(--wt-tap-min);
    height: var(--wt-tap-min);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  .bill-menu [data-table-menu-bill] {
    display: flex;
    flex-direction: column;
  }
  :is(.bill-menu [data-table-menu-bill], .bill-switcher-menu) > [data-row-choice]:last-child {
    border-block-end-color: transparent;
  }
  .bill-menu [data-row-choice]:disabled {
    color: var(--wt-color-text-muted);
    background: transparent;
    cursor: not-allowed;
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
  .bill-switcher-trigger {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-inline-size: 0;
    white-space: nowrap;
  }
  .bill-switcher-name,
  .bill-switcher-trigger > wt-icon {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  .bill-switcher-name {
    overflow: hidden;
    text-overflow: ellipsis;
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
