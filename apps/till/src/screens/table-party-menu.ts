import { css, html, nothing, type TemplateResult } from "lit";
import type { WtRowActions } from "@waitron/ui";
import type { PartyAllergyRead } from "@waitron/module";
import "@waitron/ui/src/components/wt-menu-row.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { partyTitle } from "../widgets/table-targets.js";
import { clockTime, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  detailsHeading,
  groupName,
  joinMembersById,
  mergeMembersOf,
  tightName,
} from "../state/floor-today.js";
import { floorTableMenuStyles } from "../widgets/floor-table-menu.js";

import {
  allergySummary,
  billRequestRow,
  finishTableButton,
  partyActionRow,
  tableActionIcon,
  tablePartyActionStyles,
} from "../widgets/table-party-actions.js";

export type TablePartyAction =
  "allergy" | "kitchen-note" | "guests" | "name" | "move" | "join" | "split-table";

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
  const joinedName = table?.today?.joinId == null ? null : groupName(mergeMembersOf(tables, table));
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
  return table === undefined ? fallback : tightName(table, joinMembersById(tables));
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
  const seated =
    party?.openedAt === undefined
      ? undefined
      : fill(t("floor.menu_seated_at"), { time: clockTime(Date.parse(party.openedAt)) });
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
      : html`<button
          type="button"
          data-row-choice
          data-action="kitchen-note"
          ?disabled=${options.kitchenNoteBusy}
          @click=${(event: Event) => options.choose(event, "kitchen-note")}
        >
          <wt-menu-row label=${t("kitchen_note.menu_title")}>
            ${tableActionIcon("kitchen_note.menu_title")}
            <span class="kitchen-note-value">
              <span>${options.kitchenNote}</span>
              <wt-icon name="chevron-right" size="lg"></wt-icon>
            </span>
          </wt-menu-row>
        </button>`;
  return html`<wt-row-actions
    slot=${options.nested ? nothing : "action"}
    class="party-menu table-action-sheet"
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
                <wt-icon slot="leading" name="menu-account" size="lg" aria-hidden="true"></wt-icon>
              </wt-menu-row>
            </button>
            <header class="table-order-menu-heading">
              <button
                type="button"
                data-row-choice
                data-back-to-bill-menu
                data-keep-open
                aria-label=${t("action.back")}
                @click=${(event: Event) => (event.currentTarget as HTMLElement).closest<WtRowActions>("wt-row-actions")?.hide({ restoreFocus: true })}
              >
                <wt-icon name="chevron-left" size="lg"></wt-icon>
              </button>
              <div>
                <h2>${heading}</h2>
                ${seated ? html`<p data-table-summary>${seated}</p>` : nothing}
              </div>
            </header>`
        : nothing
    }
    <div data-table-menu-table>
      ${
        party === null
          ? note
          : html` ${row("allergy", "allergy.title", allergySummary(allergy))} ${note}
            ${row("guests", "table.action_guests", party.guestCount)}
            ${row("name", "table.action_name", party.name)}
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
    background: var(--wt-color-surface-lifted);
  }
  [data-open-table-menu] wt-menu-row::part(label) {
    flex: 0 1 auto;
    font-weight: var(--wt-font-weight-bold);
  }
  [data-open-table-menu] wt-menu-row::part(trailing) {
    flex: 1;
    justify-content: space-between;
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
  [data-back-to-bill-menu] wt-icon {
    color: var(--wt-color-primary-text);
  }
  [data-back-to-bill-menu] {
    inline-size: var(--wt-tap-min);
    border-block-end-width: 0;
  }
  [data-table-menu-table] > [data-row-choice]:last-child {
    border-block-end-color: transparent;
  }
  .kitchen-note-value {
    display: flex;
    align-items: center;
    gap: var(--wt-menu-row-value-gap);
    min-inline-size: 0;
    max-inline-size: 50%;
    color: var(--wt-color-text-muted);
    font-size: calc((var(--wt-font-size-md) + var(--wt-menu-row-label-size)) / 2);
  }
  .kitchen-note-value span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .kitchen-note-value wt-icon {
    flex: none;
  }
  ${tablePartyActionStyles}
`;

export const tablePartyMenuStyles = [floorTableMenuStyles, partyMenuStyles];
