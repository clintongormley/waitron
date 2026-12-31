import { css, html, noChange, nothing } from "lit";
import { registerIcons } from "@waitron/ui";
import { live } from "lit/directives/live.js";
import type { PartyAllergyRead } from "@waitron/module";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-switch.js";
import { allergenLabel } from "@waitron/shared";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, t } from "../i18n/t.js";

registerIcons({
  "menu-qr":
    "M1.5 1.5h5v5h-5ZM2.7 2.7v2.6h2.6V2.7ZM9.5 1.5h5v5h-5ZM10.7 2.7v2.6h2.6V2.7ZM1.5 9.5h5v5h-5ZM2.7 10.7v2.6h2.6v-2.6ZM9.5 9.5h1.6v1.6H9.5ZM12.9 9.5h1.6v1.6h-1.6ZM11.2 11.2h1.6v1.6h-1.6ZM9.5 12.9h1.6v1.6H9.5ZM12.9 12.9h1.6v1.6h-1.6Z",
  "table-tag":
    "M1.4 1.9h6.2l7.2 7.3-6.1 6.1L1.4 8ZM2.6 3.1v4.4l6.1 6.1 4.4-4.4L7.1 3.1ZM5 4.1a.94.94 0 1 1 0 1.88.94.94 0 1 1 0-1.88Z",
  "table-join": "M1 4h6v3.4h2V4h6v8H9V8.6H7V12H1ZM2.2 5.2v5.6h3.6V5.2ZM10.2 5.2v5.6h3.6V5.2Z",
  "table-finish":
    "M8 1.4a6.6 6.6 0 1 1 0 13.2 6.6 6.6 0 1 1 0-13.2ZM8 2.6a5.4 5.4 0 1 0 0 10.8 5.4 5.4 0 1 0 0-10.8ZM4.9 8.3l.85-.85 1.55 1.56 2.92-3.5.92.77-3.76 4.51Z",
});

const actionIcons: Partial<Record<StringKey, string>> = {
  "allergy.title": "allergies",
  "bill.print": "menu-print",
  "close_without_paying.title": "menu-logout",
  "deferred_close.title": "card-clock",
  "department_transfer.move": "menu-open",
  "held.move_to_table": "menu-move",
  "invoice.full": "page",
  "kitchen_note.menu_title": "pencil",
  "signal.bill_requested": "menu-bill",
  "split.action": "menu-undo",
  "table.action_close_bill": "close",
  "floor.destination_bill_search": "menu-bill",
  "floor.destination_bill": "menu-bill",
  "floor.destination_table": "menu-guests",
  "floor.destination_name": "menu-rename",
  "table.allow_orders": "menu-undo",
  "table.action_guests": "menu-guests",
  "table.action_join": "table-join",
  "table.action_merge_bills": "table-join",
  "table.action_move_bill": "menu-move",
  "table.move_station_heading": "menu-move",
  "table.action_move_dishes": "menu-open",
  "table.action_move_to_table": "menu-open",
  "found_booking.title": "calendar",
  "table.action_name": "table-tag",
  "counter.cancel_collection": "menu-undo",
  "counter.cancel_order": "menu-cancel",
  "counter.start_now": "menu-fire",
  "counter.name_order": "menu-rename",
  "table.action_name_bill": "table-tag",
  "table.action_split_table": "menu-split",
  "table.bill_receipt": "menu-bill",
  "table.discount_bill": "menu-discount",
  "table.discount_bill_dialog": "menu-discount",
  "table.discount_set_menu": "menu-discount",
  "table.new_bill_menu": "menu-add",
  "table.show_bill_code": "menu-qr",
};

export function tableActionIcon(key: StringKey) {
  const icon = actionIcons[key];
  return icon === undefined
    ? nothing
    : html`<wt-icon slot="leading" name=${icon} size="lg" aria-hidden="true"></wt-icon>`;
}

export function allergySummary(allergy: PartyAllergyRead | null): string {
  const snapshot = allergy?.snapshot;
  return snapshot?.answer === "allergies"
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
      : t("allergy.unknown");
}

export function partyActionRow<Action extends string>(
  action: Action,
  key: StringKey,
  value: string | number | null,
  choose: (event: Event, action: Action) => void,
  disabled = false,
) {
  return html`<button
    type="button"
    data-row-choice
    data-action=${action}
    ?data-has-value=${value !== null && value !== ""}
    ?disabled=${disabled}
    @click=${(event: Event) => choose(event, action)}
  >
    <wt-menu-row label=${t(key)} .value=${value ?? ""} chevron>${tableActionIcon(key)}</wt-menu-row>
  </button>`;
}

export function kitchenNoteActionRow(
  note: string | null,
  choose: (event: Event, action: "kitchen-note") => void,
  disabled: boolean,
) {
  return html`<button
    type="button"
    data-row-choice
    data-action="kitchen-note"
    ?disabled=${disabled}
    @click=${(event: Event) => choose(event, "kitchen-note")}
  >
    <wt-menu-row label=${t("kitchen_note.menu_title")}>
      ${tableActionIcon("kitchen_note.menu_title")}
      <span class="kitchen-note-value">
        <span>${note}</span>
        <wt-icon name="chevron-right" size="lg" aria-hidden="true"></wt-icon>
      </span>
    </wt-menu-row>
  </button>`;
}

export function billRequestRow(
  requested: boolean,
  commandBusy: boolean,
  change: (element: HTMLElement, requested: boolean) => void,
  keepPendingValue = false,
) {
  return html`<wt-menu-row
    class="bill-request-row"
    ?data-actionable=${!commandBusy}
    label=${t("signal.bill_requested")}
    @click=${(event: MouseEvent) => {
      if (commandBusy || event.target !== event.currentTarget) return;
      const row = event.currentTarget as HTMLElement;
      if (keepPendingValue) row.querySelector("wt-switch")!.checked = !requested;
      change(row, !requested);
    }}
  >
    ${tableActionIcon("signal.bill_requested")}
    <wt-switch
      data-bill-request
      size="menu"
      hide-label
      label=${t("signal.bill_requested")}
      .checked=${keepPendingValue && commandBusy ? noChange : live(requested)}
      .disabled=${commandBusy}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) =>
        change(event.currentTarget as HTMLElement, event.detail.checked)}
    ></wt-switch>
  </wt-menu-row>`;
}

export function finishTableButton(finish: () => void, disabled = false) {
  return html`<wt-button
    icon="table-finish"
    variant="secondary"
    data-finish-table
    ?disabled=${disabled}
    @click=${finish}
    >${t("table.finish")}</wt-button
  >`;
}

export const tablePartyActionStyles = css`
  .bill-menu,
  .party-menu,
  .floor-table-menu,
  .bill-switcher-menu,
  [data-draft-move-to] {
    --wt-menu-row-label-size: max(var(--wt-menu-row-default-label-size), var(--wt-font-size-md));
  }

  wt-menu-row > wt-icon[slot="leading"] {
    inline-size: var(--wt-font-size-xl);
    block-size: var(--wt-font-size-xl);
  }

  [data-row-choice][data-has-value] wt-menu-row::part(trailing) {
    flex: 0 1 auto;
    justify-content: end;
    max-inline-size: 50%;
    min-inline-size: 0;
    overflow-wrap: anywhere;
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
  .bill-request-row {
    --wt-menu-row-padding-end: calc(2 * var(--wt-space-5));
  }
  .bill-request-row[data-actionable] {
    cursor: pointer;
  }
  .bill-request-row[data-actionable]:is(:hover, :active) {
    background: var(--wt-color-field-fill);
  }
`;
