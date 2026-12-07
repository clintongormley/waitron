import { html, nothing, type TemplateResult } from "lit";
import type { PlacedDish } from "@waitron/shared";
import { formMessage } from "@waitron/ui";
import type { PartyBill, TableState } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import { billLabel, billLabelInText } from "../state/bill-state.js";
import type { PickRow, Picks } from "../state/portion-selection.js";
import { tableTarget } from "../widgets/table-targets.js";
import { tableActionStep } from "./table-action-panel.js";

export function billTargetPicker(
  targets: readonly PartyBill[],
  kept: string | undefined,
  busy: boolean,
  money: (amount: string) => string,
  onPick: (bill: PartyBill, event: Event) => void,
): TemplateResult {
  const body =
    targets.length === 0
      ? html`<p class="empty">${t("table.no_other_bills")}</p>`
      : html`<div class="action-options">
          ${targets.map(
            (bill) =>
              html`<wt-choice-tile
                check-position="none"
                data-target=${bill.workingOrderId}
                .label=${billLabel(bill)}
                .hint=${money(bill.total)}
                @click=${(event: Event) => onPick(bill, event)}
              ></wt-choice-tile>`,
          )}
        </div>`;
  return tableActionStep(
    "target",
    {
      title: t("table.action_merge_bills"),
      subtitle: kept ?? "",
      label:
        kept === undefined
          ? t("table.actions_title")
          : fill(t("table.merge_into"), {
              bill: currentLocale() === "es-ES" ? billLabelInText(kept) : kept,
            }),
      showLabel: targets.length > 0,
    },
    body,
    busy,
  );
}

interface TableTargetPicker {
  targets: readonly TableState[];
  moveBill: boolean;
  moveDishes: boolean;
  partyId: string | undefined;
  busy: boolean;
  refusal: string;
  label: string;
  title: string;
  subtitle: string;
  closed: (zoneId: string | null) => boolean;
  counterClosed: () => boolean;
  tableName: (table: TableState) => string;
  onCounter: () => void;
  onPick: (table: TableState) => void;
}

export function tableTargetPicker({
  targets,
  moveBill,
  moveDishes,
  partyId,
  busy,
  refusal,
  label,
  title,
  subtitle,
  closed,
  counterClosed,
  tableName,
  onCounter,
  onPick,
}: TableTargetPicker): TemplateResult {
  const body = html`${
    targets.length === 0 && !moveBill
      ? html`<p class="empty">${t("table.no_other_tables")}</p>`
      : html`<div class="action-options">
          ${
            moveBill
              ? html`<wt-choice-tile
                  check-position="none"
                  data-target="counter"
                  .label=${t("table.to_counter")}
                  .hint=${counterClosed() ? t("floor.closed") : ""}
                  @click=${onCounter}
                ></wt-choice-tile>`
              : nothing
          }
          ${targets.map((table) => {
            const guests = table.party?.guestCount;
            const occupiedHint =
              guests == null
                ? t("floor.status_seated")
                : countText(guests, "table.menu_guests", "table.menu_guest");
            return tableTarget(
              table,
              partyId,
              onPick,
              true,
              closed(table.zoneId),
              moveBill || moveDishes ? tableName(table) : undefined,
              moveDishes ? occupiedHint : undefined,
            );
          })}
        </div>`
  }`;
  return tableActionStep(
    "target",
    {
      title,
      subtitle,
      label,
      showLabel: moveBill || moveDishes,
    },
    body,
    busy,
    refusal === ""
      ? nothing
      : html`<div class="table-action-message" ?data-move-bill-refusal=${moveBill}>
          ${formMessage(refusal)}
        </div>`,
  );
}

interface MoveDishesStep {
  rows: readonly PickRow[];
  picks: Picks;
  chosen: string | null | { toTableId: string } | undefined;
  canMove: boolean;
  bills: readonly PartyBill[];
  count: string;
  to: string;
  heading: Parameters<typeof tableActionStep>[1];
  busy: boolean;
  nameOf: (line: TabLine) => string;
  markOf: (line: TabLine) => string;
  menuOf: (line: TabLine) => string;
  money: (amount: string) => string;
  hasTableTargets: () => boolean;
  tableName: string | undefined;
  onDestination: (to: string | null, event: Event) => void;
  onPicks: (event: CustomEvent<{ picks: string[] }>) => void;
  onTable: (event: Event) => void;
  onConfirm: (event: Event) => void;
}

/** Names the set menu each dish on the bill belongs to; empty for a dish in none. */
export function setMenuNameOf(
  dishes: readonly PlacedDish[],
  lines: readonly TabLine[],
  nameOf: (line: TabLine) => string,
): (line: TabLine) => string {
  return (line) => {
    const menuLineId = dishes.find(({ lineId }) => lineId === line.id)?.setMenuLineId;
    const menu = lines.find(({ id }) => id === menuLineId);
    return menu === undefined ? "" : nameOf(menu);
  };
}

export function moveDishesStep({
  rows,
  picks,
  chosen,
  canMove,
  bills,
  count,
  to,
  heading,
  busy,
  nameOf,
  markOf,
  menuOf,
  money,
  hasTableTargets,
  tableName,
  onDestination,
  onPicks,
  onTable,
  onConfirm,
}: MoveDishesStep): TemplateResult {
  const destination = (key: string, label: string, to: string | null) =>
    html`<wt-choice-tile
      variant="pill"
      data-move-dishes-to=${key}
      .label=${label}
      .selected=${chosen === to}
      ?disabled=${busy}
      @click=${(event: Event) => onDestination(to, event)}
    ></wt-choice-tile>`;
  const body = html`<till-portion-picker
      mode="quantity"
      .rows=${rows}
      .picks=${picks}
      .nameOf=${nameOf}
      .markOf=${markOf}
      .menuOf=${menuOf}
      .money=${money}
      @portion-picks=${onPicks}
    ></till-portion-picker>
    <h2 class="table-action-list-label" id="move-dishes-to-heading" data-move-dishes-to-heading>
      ${t("table.move_dishes_to")}
    </h2>
    <div class="move-dishes-destinations" role="group" aria-labelledby="move-dishes-to-heading">
      ${bills.map((bill) => destination(bill.workingOrderId, billLabel(bill), bill.workingOrderId))}
      ${destination("new", t("table.new_bill_menu"), null)}
      ${
        !hasTableTargets()
          ? nothing
          : html`<wt-choice-tile
              variant="pill"
              data-move-dishes-to="table"
              .label=${tableName === undefined ? t("table.move_dishes_another_table") : tableName}
              .selected=${tableName !== undefined}
              ?disabled=${busy}
              @click=${onTable}
            ></wt-choice-tile>`
      }
    </div>`;
  const footer = html`<wt-foot-button-bar>
    <wt-button
      data-move-dishes-confirm
      variant=${canMove ? "primary" : "secondary"}
      ?disabled=${!canMove || busy}
      @click=${onConfirm}
    >
      <span class="move-dishes-action-label">
        ${
          !canMove
            ? t("table.move_dishes_confirm")
            : fill(t("table.move_dishes_action"), { count, to })
        }
      </span>
    </wt-button>
  </wt-foot-button-bar>`;
  return tableActionStep("move-dishes", heading, body, busy, footer);
}
