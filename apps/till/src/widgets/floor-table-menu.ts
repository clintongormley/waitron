import { css, html, nothing, type TemplateResult } from "lit";
import { floorMapFillStyles } from "@waitron/ui";
import { decimal, formatMoney } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { FloorPartyAction } from "../state/floor-job-actions.js";
import { withHourArticle } from "./attendance-history.js";
import { trackDialog } from "./track-dialog.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { clockTime, countText, currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { mapLook } from "../state/floor-look.js";
import { needsMovingToday } from "../state/floor-today.js";
import { seatsFor } from "../state/floor-map.js";
import { owing } from "../state/bill-state.js";
import { tableStillToPay, unsentAdds, withLeftUnsent } from "../state/foot-amounts.js";
import { tableWarningBand, tableWarningBandStyles } from "./table-status.js";

export function seatedAt(openedAt: string) {
  const local = new Date(openedAt);
  return fill(withHourArticle("floor.menu_seated_at", openedAt, -local.getTimezoneOffset()), {
    time: clockTime(local),
  });
}

export interface FloorMenuPrimary {
  label: StringKey;
  run(): void;
}

export type PendingFloorDraftSave = (partyId: string) => Promise<boolean> | undefined;

export interface FloorDetailsOptions {
  table: TableState;
  heading: string;
  savedName: string | null;
  now: number;
  primary: FloorMenuPrimary | undefined;
  actions: boolean;
  canAnswerWarnings: boolean;
  answeringWarnings: ReadonlySet<string>;
  tables: readonly TableState[];
  offersJoinWith: boolean;
  api: TillApi | undefined;
  personId: string;
  pendingDraftSave: PendingFloorDraftSave | undefined;
  billBusy: boolean;
  choose: (action: FloorPartyAction, partyId: string) => void;
  requestBill: (party: TableParty, requested: boolean) => void;
  moveDelivery?: (table: TableState) => void;
  todayAction: (event: Event) => void;
  close: () => void;
}

export function floorDetailsSheet(options: FloorDetailsOptions): TemplateResult {
  return html`<till-table-details-sheet
    ${trackDialog()}
    .table=${options.table}
    .primary=${options.primary}
    .heading=${options.heading}
    .savedName=${options.savedName}
    .now=${options.now}
    .actions=${options.actions}
    .canAnswerWarnings=${options.canAnswerWarnings}
    .answeringWarnings=${options.answeringWarnings}
    .tables=${options.tables}
    .offersJoinWith=${options.offersJoinWith}
    .api=${options.api}
    .personId=${options.personId}
    .pendingDraftSave=${options.pendingDraftSave}
    .billBusy=${options.billBusy}
    .choosePartyAction=${options.choose}
    .requestPartyBill=${options.requestBill}
    .moveDelivery=${options.moveDelivery}
    @today-action=${options.todayAction}
    @details-close=${(event: Event) => {
      event.stopPropagation();
      options.close();
    }}
  ></till-table-details-sheet>`;
}

export function floorMenuHeading(table: TableState, heading: string): string {
  const name = table.party?.name;
  return name && name !== heading ? `${heading} · ${name}` : heading;
}

export async function readFloorTableOwes(
  api: TillApi,
  party: TableParty,
  saveWasPending: boolean,
  signal: AbortSignal,
) {
  const bills = await api.getPartyBills(party.id, { signal });
  const unpaid = bills.filter((bill) => owing(bill) && !bill.leftUnpaid);
  const bill = unpaid[0];
  if (
    unpaid.length !== 1 ||
    bill?.status !== "open" ||
    signal.aborted ||
    (!saveWasPending && !party.unsentDrafts.some(({ billId }) => billId === bill.workingOrderId))
  )
    return tableStillToPay(bills, undefined, "0");
  const quote = await api.getDraftPreview(party.id, bill.workingOrderId, { signal });
  if (quote.billId !== bill.workingOrderId || quote.billRevision !== bill.revision)
    return undefined;
  const adds = unsentAdds(bill, decimal(bill.total), [], quote.total);
  return tableStillToPay(withLeftUnsent(bills, bill.workingOrderId, adds), undefined, "0");
}

function summary(table: TableState, outstanding: string | null | undefined): string {
  const { party, today } = table;
  if (party !== null) {
    return [
      party.guestCount === null
        ? null
        : countText(party.guestCount, "table.menu_guests", "table.menu_guest"),
      outstanding === null ? null : formatMoney(outstanding ?? party.outstanding, currentLocale()),
      countText(party.billCount, "floor.menu_bills", "floor.menu_bill"),
      party.openedAt === undefined ? null : seatedAt(party.openedAt),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  const seats = seatsFor(table);
  const shape = today?.placement?.shape;
  const state =
    table.condition === "needs_clearing"
      ? "floor.needs_clearing"
      : needsMovingToday(table)
        ? "floor.needs_moving"
        : "floor.free";
  return [
    t(state),
    seats === null ? null : countText(seats, "floor.seats", "floor.seats_one"),
    shape === undefined ? null : t(shape === "round" ? "floor.menu_round" : "floor.menu_rect"),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function floorTableHeader(
  table: TableState,
  heading: string,
  now: number,
  jobs: TemplateResult | typeof nothing,
  outstanding?: string | null,
  canAnswerWarnings = false,
  answeringWarnings: ReadonlySet<string> = new Set(),
): TemplateResult {
  return html`<header class="table-menu-header">
      <span class="table-menu-swatch" data-fill=${mapLook([table], now).fill} aria-hidden="true"
        >${table.shortName}</span
      >
      <div>
        <h2>${heading}</h2>
        <p data-table-summary>${summary(table, outstanding)}</p>
        ${jobs === nothing ? nothing : html`<div class="table-menu-jobs">${jobs}</div>`}
      </div>
    </header>
    ${table.party === null ? nothing : tableWarningBand([table], now, canAnswerWarnings, answeringWarnings)}`;
}

export function floorTableMenuPrimary(primary: FloorMenuPrimary | undefined, close: () => void) {
  return primary === undefined
    ? nothing
    : html`<wt-button
        class="table-menu-primary"
        ?data-mark-cleared=${primary.label === "floor.mark_cleared"}
        variant="primary"
        @click=${() => {
          close();
          primary.run();
        }}
        >${t(primary.label)}</wt-button
      >`;
}

export const floorTableMenuStyles = css`
  ${floorMapFillStyles}
  ${tableWarningBandStyles}

  .floor-table-menu::part(trigger) {
    display: none;
  }
  .floor-table-menu[data-occupied] {
    --wt-menu-sheet-panel-breakpoint: Infinity;
  }
  :is(.table-menu-header, .table-menu-primary, .floor-table-menu .table-warning-bands) {
    margin-inline: var(--wt-space-4);
  }
  .table-menu-header {
    display: flex;
    align-items: start;
    gap: var(--wt-space-3);
    padding-block: var(--wt-space-1) var(--wt-space-2);
  }
  .table-menu-header h2,
  .table-menu-header p {
    margin: 0;
  }
  .table-menu-header h2 {
    font-size: var(--wt-font-size-lg);
    overflow-wrap: anywhere;
  }
  .table-menu-header p {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
  }
  .table-menu-swatch {
    display: grid;
    place-items: center;
    min-inline-size: calc(var(--wt-tap-min) + var(--wt-space-2));
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
    border-radius: var(--wt-radius-md);
    font-size: var(--wt-font-size-xl);
    font-weight: var(--wt-font-weight-bold);
  }
  .table-menu-primary {
    display: block;
    inline-size: auto;
    margin-block-end: var(--wt-space-2);
  }
  .table-menu-primary::part(button) {
    inline-size: 100%;
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
    font-size: var(--wt-font-size-till-action);
    font-weight: var(--wt-font-weight-bold);
  }
  .table-warning-bands {
    margin-block-end: var(--wt-space-2);
  }
  .floor-table-menu > :has(+ .table-menu-finish) > :last-child:is([data-row-choice], wt-menu-row) {
    --wt-sheet-row-divider-width: 0px;
  }
  :is(.floor-table-menu, .party-menu) [data-finish-table] {
    display: block;
    inline-size: auto;
    margin: var(--wt-space-2) var(--wt-space-4) 0;
  }
  :is(.floor-table-menu, .party-menu) [data-finish-table]::part(button) {
    inline-size: 100%;
    min-block-size: var(--wt-menu-row-height);
    font-size: var(--wt-font-size-till-action);
  }
  .table-menu-jobs {
    margin-block-start: var(--wt-space-1);
  }
  .floor-table-menu :is([data-today-action], [data-move-delivery]):focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .floor-table-menu :is([data-today-action], [data-move-delivery]) {
    display: block;
    inline-size: 100%;
    background: transparent;
    border: 0;
    color: inherit;
    cursor: pointer;
    padding: 0;
    text-align: start;
  }
`;
