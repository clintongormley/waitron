import { css, html, nothing, type TemplateResult } from "lit";
import type { WtRowActions } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type { FloorPartyAction } from "../state/floor-job-actions.js";
import { withHourArticle } from "./attendance-history.js";
import { trackDialog } from "./track-dialog.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { clockTime, countText, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { awaitingClearing } from "../state/table-precedence.js";
import { needsMovingToday, tableSentence } from "../state/floor-today.js";
import { seatsFor } from "../state/floor-map.js";
import { tableWarningBand, tableWarningBandStyles } from "./table-status.js";

export function seatedAt(openedAt: string) {
  const local = new Date(openedAt);
  return fill(withHourArticle("floor.menu_seated_at", openedAt, -local.getTimezoneOffset()), {
    time: clockTime(local),
  });
}

export interface FloorMenuPrimary {
  clearing?: TableState;
  label: StringKey;
  run(): void;
}

export interface FloorDetailsOptions {
  group: readonly TableState[];
  moveBooking?: (() => void) | undefined;
  reviewOrder?: (() => void) | undefined;
  allowOrders?: (() => void) | undefined;
  table: TableState;
  heading: string;
  savedName: string | null;
  now: number;
  primary: FloorMenuPrimary | undefined;
  actions: boolean;
  canAnswerWarnings: boolean;
  answeringWarnings: ReadonlySet<string>;
  offline: boolean;
  tables: readonly TableState[];
  offersJoinWith: boolean;
  api: TillApi | undefined;
  personId: string;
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
    .group=${options.group}
    .table=${options.table}
    .moveBooking=${options.moveBooking}
    .reviewOrder=${options.reviewOrder}
    .allowOrders=${options.allowOrders}
    .primary=${options.primary}
    .heading=${options.heading}
    .savedName=${options.savedName}
    .now=${options.now}
    .actions=${options.actions}
    .canAnswerWarnings=${options.canAnswerWarnings}
    .answeringWarnings=${options.answeringWarnings}
    .offline=${options.offline}
    .tables=${options.tables}
    .offersJoinWith=${options.offersJoinWith}
    .api=${options.api}
    .personId=${options.personId}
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

export function tableMenuSubheading(heading: string, detail?: string, back = true): TemplateResult {
  return html`<header class="table-order-menu-heading">
    ${
      back
        ? html`<button
            type="button"
            data-row-choice
            data-back-to-bill-menu
            data-keep-open
            aria-label=${t("action.back")}
            @click=${(event: Event) => (event.currentTarget as HTMLElement).closest<WtRowActions>("wt-row-actions")?.hide({ restoreFocus: true })}
          >
            <wt-icon name="chevron-left" size="lg"></wt-icon>
          </button>`
        : nothing
    }
    <div>
      <h2>${heading}</h2>
      ${detail ? html`<p data-table-summary>${detail}</p>` : nothing}
    </div>
  </header>`;
}

function summary(
  table: TableState,
  group: readonly TableState[],
  clearing?: TableState,
): string | undefined {
  const { party, today } = table;
  if (party !== null) {
    const time = party.openedAt === undefined ? undefined : seatedAt(party.openedAt);
    return group.some(awaitingClearing)
      ? [time, t("floor.needs_clearing")].filter(Boolean).join(" · ")
      : time;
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
    clearing ? tableSentence(clearing, "floor.clear_title") : t(state),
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
  group: readonly TableState[],
  clearing: TableState | undefined,
  canAnswerWarnings = false,
  answeringWarnings: ReadonlySet<string> = new Set(),
  offline = false,
): TemplateResult {
  return html`<div class="table-menu-header">
      ${tableMenuSubheading(heading, summary(table, group, clearing), false)}
      ${jobs === nothing ? nothing : html`<div class="table-menu-jobs">${jobs}</div>`}
    </div>
    ${group.some((member) => member.party !== null || member.signals.some((s) => s.kind === "calling")) ? tableWarningBand(group, now, canAnswerWarnings, answeringWarnings, offline) : nothing}`;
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
  .table-order-menu-heading {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .table-order-menu-heading :is(h2, p) {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .table-order-menu-heading h2 {
    font-size: var(--wt-font-size-lg);
  }
  .table-order-menu-heading p {
    color: var(--wt-color-text-muted);
  }
  .floor-table-menu[data-occupied] .table-menu-header {
    margin-inline: var(--wt-menu-row-padding-start);
  }
  .table-menu-header {
    padding-block: var(--wt-space-1) var(--wt-space-2);
  }
  .floor-table-menu:not([data-occupied]) .table-menu-header p {
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
  }
  .floor-table-menu > [data-row-choice]:has(+ .table-menu-primary) {
    --wt-sheet-row-divider-width: 0px;
    margin-block-end: var(--wt-space-2);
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
  .floor-table-menu
    :is([data-today-action], [data-move-delivery], [data-row-choice]):focus-visible {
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
