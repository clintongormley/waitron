import { css, html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { PartyAllergyRead } from "@waitron/module";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-switch.js";
import type { TableParty } from "../api/floor-api.js";
import { allergenLabel } from "../i18n/allergen-names.js";
import { countText, currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { orderSheetInsetStyles } from "./table-action-panel-placement.js";

export type TablePartyAction =
  "allergy" | "kitchen-note" | "guests" | "name" | "move" | "join" | "split-table";

interface TablePartyMenuOptions {
  heading: string;
  inert: boolean;
  status: TemplateResult | typeof nothing;
  backLabel: string;
  back(): void;
  party: TableParty | null;
  allergy: PartyAllergyRead | null;
  kitchenNote: string | null | undefined;
  kitchenNoteBusy: boolean;
  requested: boolean;
  commandBusy: boolean;
  choose(event: Event, action: TablePartyAction): void;
  place(): void;
  requestBill(requested: boolean): void;
  finish(): void;
}

export function tablePartyMenu(options: TablePartyMenuOptions) {
  const { heading, party, allergy, requested, commandBusy } = options;
  const snapshot = allergy?.snapshot;
  const allergySummary =
    snapshot?.answer === "allergies"
      ? [
          ...new Set(
            snapshot.guests.flatMap((guest) =>
              Object.entries(guest.allergens).map(([code, entry]) =>
                allergenLabel(code, entry, currentLocale()),
              ),
            ),
          ),
        ].join(", ") || t("allergy.banner")
      : snapshot?.answer === "none"
        ? t("allergy.none")
        : "";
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
    options.requestBill(checked);
  };
  const row = (action: TablePartyAction, key: StringKey, value: string | number | null = null) =>
    html`<button
      type="button"
      data-row-choice
      data-action=${action}
      @click=${(event: Event) => options.choose(event, action)}
    >
      <wt-menu-row
        label=${t(key)}
        .value=${value ?? ""}
        chevron
        ?divider=${party !== null || action !== "join"}
      ></wt-menu-row>
    </button>`;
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
      sheet-heading=${heading}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        const menu = event.currentTarget as HTMLElement;
        menu.toggleAttribute("data-open", event.detail.open);
        if (!event.detail.open) return;
        options.place();
        const control = menu.querySelector("wt-switch");
        if (control !== null) control.checked = requested;
      }}
    >
      <span slot="trigger">
        <span class="party-menu-name">${heading}</span>
        <wt-icon name="chevron-down"></wt-icon>
      </span>
      <div data-table-menu-table>
        ${
          party === null
            ? note
            : html` ${row("allergy", "allergy.title", allergySummary)} ${note}
                ${row("guests", "table.action_guests", party.guestCount)}
                ${row("name", "table.action_name", party.name)}
                <wt-menu-row
                  class="bill-request-row"
                  ?data-actionable=${!commandBusy}
                  label=${t("signal.bill_requested")}
                  divider
                  @click=${(event: MouseEvent) => {
                    if (event.target === event.currentTarget)
                      requestBill(event.currentTarget as HTMLElement, !requested);
                  }}
                >
                  <wt-switch
                    data-bill-request
                    hide-label
                    label=${t("signal.bill_requested")}
                    .checked=${live(requested)}
                    .disabled=${commandBusy}
                    @wt-change=${(event: CustomEvent<{ checked: boolean }>) =>
                      requestBill(event.currentTarget as HTMLElement, event.detail.checked)}
                  ></wt-switch>
                </wt-menu-row>`
        }
        ${row("move", "table.action_move_to_table")} ${row("join", "table.action_join")}
        ${hasSplit ? row("split-table", "table.action_split_table") : nothing}
      </div>
      ${
        party === null
          ? nothing
          : html`<wt-button icon="" variant="secondary" data-finish-table @click=${options.finish}
              >${t("table.finish")}</wt-button
            >`
      }
    </wt-row-actions>
    ${options.status}
  </wt-top-bar>`;
}

export const tablePartyMenuStyles = css`
  .party-menu {
    --wt-menu-sheet-heading-padding-top: calc(var(--wt-space-1) - var(--wt-field-line-width));
    display: block;
    max-inline-size: 100%;
  }
  ${orderSheetInsetStyles}
  .party-menu::part(trigger) {
    display: flex;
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
    padding: var(--wt-space-1) var(--wt-space-2);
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
  .bill-request-row[data-actionable] {
    cursor: pointer;
  }
  .bill-request-row[data-actionable]:is(:hover, :active) {
    background: var(--wt-color-field-fill);
  }
  .party-menu [data-finish-table] {
    margin: var(--wt-space-2) var(--wt-space-4) 0;
    width: auto;
  }
  .party-menu [data-finish-table]::part(button) {
    min-height: var(--wt-menu-row-height);
    font-size: var(--wt-menu-row-label-size);
  }
`;
