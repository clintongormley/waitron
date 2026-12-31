import { css, html, nothing, type TemplateResult } from "lit";
import type { PartyAllergyRead } from "@waitron/module";
import "@waitron/ui/src/components/wt-menu-row.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { partyTitle } from "../widgets/table-targets.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  detailsHeading,
  FLOOR_JOIN_SEPARATOR,
  normalGroupName,
  joinMembersById,
  mergeMembersOf,
  tightName,
} from "../state/floor-today.js";
import {
  floorTableMenuStyles,
  seatedAt,
  tableMenuSubheading,
} from "../widgets/floor-table-menu.js";

import {
  allergySummary,
  billRequestRow,
  finishTableButton,
  partyActionRow,
  kitchenNoteActionRow,
  tablePartyActionStyles,
} from "../widgets/table-party-actions.js";

export type TablePartyAction =
  "allergy" | "kitchen-note" | "guests" | "name" | "booking" | "move" | "join" | "split-table";

function orderMenuTable(
  tables: readonly TableState[],
  activeTableId: string | undefined,
  party: TableParty | null,
): TableState | undefined {
  return (
    tables.find((row) => row.id === activeTableId) ??
    tables.find((row) => row.id === party?.tableIds[0])
  );
}

export function orderTableHeading(
  tables: readonly TableState[],
  activeTableId: string | undefined,
  party: TableParty | null,
): string {
  const table = orderMenuTable(tables, activeTableId, party);
  const joinedName =
    table?.today?.joinId == null
      ? null
      : (table.today.joinName ?? normalGroupName(mergeMembersOf(tables, table)));
  return table
    ? detailsHeading(table, joinedName)
    : party === null
      ? t("table.actions_title")
      : partyTitle(party, tables);
}

export function orderShortTableHeading(
  tables: readonly TableState[],
  activeTableId: string | undefined,
  party: TableParty | null,
  fallback: string,
): string {
  const table = orderMenuTable(tables, activeTableId, party);
  return table === undefined
    ? fallback
    : tightName(table, joinMembersById(tables), FLOOR_JOIN_SEPARATOR);
}

interface TablePartyMenuOptions {
  heading: string;
  nested: boolean;
  party: TableParty | null;
  allergy: PartyAllergyRead | null;
  kitchenNote: string | null | undefined;
  kitchenNoteBusy: boolean;
  requested: boolean;
  commandBusy: boolean;
  newBill: TemplateResult | typeof nothing;
  choose(event: Event, action: TablePartyAction): void;
  place(): void;
  requestBill(requested: boolean): void;
  finish(): void;
}

export function tablePartyMenu(options: TablePartyMenuOptions) {
  const { heading, party, allergy, requested, commandBusy } = options;
  const seated = party?.openedAt === undefined ? undefined : seatedAt(party.openedAt);
  const hasSplit = party !== null && party.tableIds.length > 1;
  const requestBill = (element: HTMLElement, checked: boolean) => {
    if (commandBusy) return;
    element.closest("wt-row-actions")?.hide({ restoreFocus: true });
    options.requestBill(checked);
  };
  const row = (action: TablePartyAction, key: StringKey, value: string | number | null = null) =>
    partyActionRow(action, key, value, options.choose);
  const note =
    options.kitchenNote === undefined
      ? nothing
      : kitchenNoteActionRow(options.kitchenNote, options.choose, options.kitchenNoteBusy);
  return html`<wt-row-actions
    align=${options.nested ? "start" : "end"}
    slot=${options.nested ? nothing : "action"}
    class="party-menu table-action-sheet"
    iconSize="lg"
    data-party-menu
    data-move-split
    ?data-keep-open=${options.nested}
    bottom-sheet
    panel
    label=${options.nested ? heading : t("table.actions_title")}
    sheet-heading=${options.nested ? nothing : heading}
    sheet-label=${heading}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      const menu = event.currentTarget as HTMLElement;
      menu.toggleAttribute("data-open", event.detail.open);
      if (!event.detail.open) return;
      options.place();
      const control = menu.querySelector("wt-switch");
      if (control !== null) control.checked = requested;
    }}
  >
    ${
      options.nested
        ? html`<button slot="opener" type="button" data-row-choice data-open-table-menu>
              <wt-menu-row
                label=${heading}
                .value=${seated === undefined ? "" : `· ${seated}`}
                chevron
              >
                <wt-icon slot="leading" name="menu-guests" aria-hidden="true"></wt-icon>
              </wt-menu-row>
            </button>
            ${tableMenuSubheading(heading, seated)}`
        : nothing
    }
    <div data-table-menu-table>
      ${
        party === null
          ? note
          : html` ${row("allergy", "allergy.title", allergySummary(allergy))} ${note}
            ${row("guests", "table.action_guests", party.guestCount)}
            ${row("name", "table.action_name", party.name)}
            ${party.multipleBookings ? nothing : row("booking", "found_booking.title", party.bookingName)}
            ${billRequestRow(requested, commandBusy, requestBill)}`
      }
      ${row("move", "table.action_move_to_table")} ${row("join", "table.action_join")}
      ${hasSplit ? row("split-table", "table.action_split_table") : nothing} ${options.newBill}
    </div>
    ${party === null ? nothing : finishTableButton(options.finish)}
  </wt-row-actions> `;
}

const partyMenuStyles = css`
  .order-table-title {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .party-menu {
    --wt-menu-sheet-heading-padding-top: calc(var(--wt-space-1) - var(--wt-field-line-width));
  }
  .party-menu::part(popup) {
    text-wrap: wrap;
  }
  [data-open-table-menu] {
    background: var(--wt-color-bg);
  }
  [data-open-table-menu] wt-menu-row::part(label) {
    flex: 0 1 auto;
    font-weight: var(--wt-font-weight-bold);
  }
  [data-open-table-menu] wt-menu-row::part(trailing) {
    flex: 1;
  }
  [data-open-table-menu] wt-menu-row::part(chevron) {
    margin-inline-start: auto;
  }
  [data-back-to-bill-menu] wt-icon {
    color: var(--wt-color-primary-text);
  }
  [data-back-to-bill-menu] {
    inline-size: var(--wt-tap-min);
    border-block-end-width: 0;
  }
  [data-table-menu-table] > [data-row-choice]:last-child {
    --wt-sheet-row-divider-width: 0px;
  }
  ${tablePartyActionStyles}
`;

export const tablePartyMenuStyles = [floorTableMenuStyles, partyMenuStyles];
