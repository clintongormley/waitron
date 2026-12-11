import { css, html, noChange, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { PartyAllergyRead } from "@waitron/module";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-switch.js";
import { allergenLabel } from "@waitron/shared";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, t } from "../i18n/t.js";

const actionIcons: Partial<Record<StringKey, string>> = {
  "allergy.title": "info",
  "bill.print": "menu-print",
  "cancel_credit.action": "menu-credit",
  "departure.record": "menu-unpaid",
  "invoice.full": "page",
  "kitchen_note.menu_title": "pencil",
  "signal.bill_requested": "floor-bill",
  "split.action": "menu-undo",
  "table.action_close_bill": "close",
  "table.action_guests": "menu-account",
  "table.action_join": "menu-merge",
  "table.action_merge_bills": "menu-merge",
  "table.action_move_bill": "menu-move",
  "table.action_move_dishes": "menu-move",
  "table.action_move_to_table": "menu-move",
  "table.action_name": "menu-rename",
  "table.action_name_bill": "menu-rename",
  "table.action_split_table": "menu-split",
  "table.bill_receipt": "menu-bill",
  "table.discount_bill_dialog": "menu-discount",
  "table.new_bill_menu": "menu-add",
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
      : "";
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
    ?disabled=${disabled}
    @click=${(event: Event) => choose(event, action)}
  >
    <wt-menu-row label=${t(key)} .value=${value ?? ""} chevron>${tableActionIcon(key)}</wt-menu-row>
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
    icon="menu-finish"
    variant="secondary"
    data-finish-table
    ?disabled=${disabled}
    @click=${finish}
    >${t("table.finish")}</wt-button
  >`;
}

export const tablePartyActionStyles = css`
  /* The value takes nearly all the room the label leaves, and never less than a third of the row,
     so the label wraps only when it does not fit beside that third. */
  [data-row-choice] wt-menu-row::part(trailing) {
    flex: 1000 1 0;
    justify-content: end;
    min-inline-size: calc(100% / 3);
    overflow-wrap: anywhere;
  }
  .bill-request-row[data-actionable] {
    cursor: pointer;
  }
  .bill-request-row[data-actionable]:is(:hover, :active) {
    background: var(--wt-color-field-fill);
  }
`;
