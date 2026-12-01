import { css, html, nothing, type TemplateResult } from "lit";
import type { PartyAllergyRead } from "@waitron/module";
import "@waitron/ui/src/components/wt-menu-row.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { countText, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { detailsHeading, groupName, mergeMembersOf, savedNameUnder } from "../state/floor-today.js";
import "../widgets/table-status.js";
import type { TillTableStatus } from "../widgets/table-status.js";
import {
  floorMenuHeading,
  floorTableHeader,
  floorTableMenuStyles,
} from "../widgets/floor-table-menu.js";
import { tableMenuDetails, tableMenuDetailsStyles } from "../widgets/table-details-sheet.js";

import {
  allergySummary,
  billRequestRow,
  finishTableButton,
  partyActionRow,
  tablePartyActionStyles,
} from "../widgets/table-party-actions.js";

export type TablePartyAction =
  "allergy" | "kitchen-note" | "guests" | "name" | "move" | "join" | "split-table";

export function orderMenuTable(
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
    : (party?.displayName ?? t("table.actions_title"));
}

export class TableMenuPin {
  #opener: TillTableStatus | null = null;

  constructor(private readonly root: () => ShadowRoot) {}

  readonly #open = (event: Event): void => {
    event.stopPropagation();
    const menu =
      this.root().querySelector<HTMLElementTagNameMap["wt-row-actions"]>("[data-party-menu]");
    if (menu === null || menu.hasAttribute("data-open")) return;
    this.#opener = event.currentTarget as TillTableStatus;
    menu.show();
  };

  clear(): void {
    this.#opener = null;
  }

  closed(menu: HTMLElement): void {
    const opener = this.#opener;
    this.clear();
    if (this.root().activeElement === menu) opener?.focus();
  }

  render(tables: TableState[], party: TableParty | null, compact = false): TemplateResult {
    return html`<till-table-status
      slot=${compact ? "action" : nothing}
      ?compact=${compact}
      .tables=${tables}
      .party=${party}
      @table-menu-open=${this.#open}
    ></till-table-status>`;
  }
}

interface TablePartyMenuOptions {
  heading: string;
  inert: boolean;
  status: TemplateResult | typeof nothing;
  backLabel: string;
  back(): void;
  party: TableParty | null;
  table?: TableState | undefined;
  outstanding?: string | null | undefined;
  allergy: PartyAllergyRead | null;
  kitchenNote: string | null | undefined;
  kitchenNoteBusy: boolean;
  requested: boolean;
  commandBusy: boolean;
  choose(event: Event, action: TablePartyAction): void;
  place(): void;
  pin: TableMenuPin;
  requestBill(requested: boolean): void;
  finish(): void;
}

export function tablePartyMenu(options: TablePartyMenuOptions) {
  const { heading, table, party, allergy, requested, commandBusy } = options;
  const menuHeading = table === undefined ? heading : floorMenuHeading(table, heading);
  const now = Date.now();
  const header =
    table === undefined
      ? nothing
      : floorTableHeader(
          table,
          menuHeading,
          now,
          tableMenuDetails(table, {
            now,
            savedName: savedNameUnder(table, heading),
            showBillRequestChip: false,
          }),
          options.outstanding,
        );
  const subtitle = [
    party?.guestCount == null
      ? null
      : countText(party.guestCount, "table.menu_guests", "table.menu_guest"),
    party?.name === heading ? null : party?.name,
  ]
    .filter(Boolean)
    .join(" · ");
  const hasSplit = party !== null && party.tableIds.length > 1;
  const requestBill = (element: HTMLElement, checked: boolean) => {
    if (commandBusy) return;
    element.closest("wt-row-actions")?.hide({ restoreFocus: true });
    options.pin.clear();
    options.requestBill(checked);
  };
  const finish = () => {
    options.pin.clear();
    options.finish();
  };
  const row = (action: TablePartyAction, key: StringKey, value: string | number | null = null) =>
    partyActionRow(action, key, value, options.choose, party !== null || action !== "join");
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
          <wt-menu-row label=${t("kitchen_note.table_title")} divider>
            <span class="kitchen-note-value">
              <span>${options.kitchenNote}</span>
              <wt-icon name="chevron-right" size="lg"></wt-icon>
            </span>
          </wt-menu-row>
        </button>`;
  return html`<wt-top-bar
    data-order-top-bar
    ?inert=${options.inert}
    .backLabel=${options.backLabel}
    .subtitle=${subtitle}
    @wt-back=${options.back}
  >
    <wt-row-actions
      slot="title"
      class="party-menu table-action-sheet"
      data-party-menu
      data-move-split
      bottom-sheet
      sheet-variant="menu"
      panel
      label=${heading}
      sheet-heading=${header === nothing ? heading : nothing}
      sheet-label=${menuHeading}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        const menu = event.currentTarget as HTMLElement;
        menu.toggleAttribute("data-open", event.detail.open);
        if (!event.detail.open) {
          options.pin.closed(menu);
          return;
        }
        options.place();
        const control = menu.querySelector("wt-switch");
        if (control !== null) control.checked = requested;
      }}
    >
      <span slot="trigger">
        <span class="party-menu-name">${heading}</span>
        <wt-icon name="chevron-down"></wt-icon>
      </span>
      ${header}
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
        ${hasSplit ? row("split-table", "table.action_split_table") : nothing}
      </div>
      ${party === null ? nothing : finishTableButton(finish)}
    </wt-row-actions>
    ${options.status}
  </wt-top-bar>`;
}

const partyMenuStyles = css`
  .party-menu {
    --wt-menu-sheet-heading-padding-top: calc(var(--wt-space-1) - var(--wt-field-line-width));
    display: block;
    max-inline-size: 100%;
  }
  .party-menu::part(trigger) {
    display: flex;
    align-items: center;
    max-inline-size: 100%;
    min-inline-size: 0;
    min-block-size: var(--wt-tap-min);
    font-size: calc((var(--wt-menu-row-label-size) + var(--wt-font-size-lg)) / 2);
    font-weight: var(--wt-font-weight-bold);
    padding: 0;
  }
  .party-menu::part(trigger):focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .party-menu [slot="trigger"] {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-inline-size: 0;
    padding: var(--wt-space-1);
    border-radius: var(--wt-radius-md);
  }
  .party-menu-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .party-menu:is([data-open], :hover) [slot="trigger"] {
    background: var(--wt-color-surface-lifted);
  }
  .party-menu [slot="trigger"] wt-icon {
    flex: none;
    width: var(--wt-space-4);
    height: var(--wt-space-4);
    transform: scaleY(0.75);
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
  .party-menu [data-finish-table] {
    margin: var(--wt-space-2) var(--wt-space-4) 0;
    width: auto;
  }
  .party-menu [data-finish-table]::part(button) {
    min-height: var(--wt-menu-row-height);
    font-size: var(--wt-menu-row-label-size);
  }
`;

export const tablePartyMenuStyles = [
  floorTableMenuStyles,
  ...tableMenuDetailsStyles,
  partyMenuStyles,
];
