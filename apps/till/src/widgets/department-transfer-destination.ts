import { html, nothing } from "lit";
import { staffPresentationName } from "@waitron/shared";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { dishQuantityText } from "./dish-format.js";
import type { OrderStateCounts } from "../api/orders-api.js";
import type { DepartmentTransferDetail } from "../api/department-transfers-api.js";
import { transferOrderName } from "../screens/counter-transfer-menu.js";
import { inNumberOrder } from "@waitron/ui";
import type { ComboboxOption } from "@waitron/ui/src/components/wt-combobox.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { ServiceZoneSummary } from "../api/menu-api.js";
import { countText, fill, t } from "../i18n/t.js";
import { needsMovingToday, shownName } from "../state/floor-today.js";
import { tableTargetHint } from "./table-targets.js";

function withoutTable(zone: ServiceZoneSummary) {
  return fill(t("department_transfer.zone_no_table"), { zone: zone.name });
}

export function acceptanceMessage(
  tab: DepartmentTransferDetail["tab"],
  zone: ServiceZoneSummary,
  table?: TableState,
) {
  const noTable = !table && zone.serviceMode === "table_tab";
  return fill(t(noTable ? "department_transfer.now_in" : "department_transfer.now_at"), {
    order: transferOrderName({ orderNumber: tab.orderNumber, tabLabel: tab.label })!,
    place: table ? shownName(table) : noTable ? withoutTable(zone) : zone.name,
  });
}

export function transferDestinations(
  zones: readonly ServiceZoneSummary[],
  floor: readonly Pick<FloorZone, "id" | "closed">[],
  tables: readonly TableState[],
  paid: boolean,
  tablesOnly: boolean,
) {
  const options: ComboboxOption[] = [];
  if (!tablesOnly) {
    for (const zone of zones) {
      if (zone.serviceMode !== "table_tab")
        options.push({ value: `zone:${zone.id}`, label: zone.name });
    }
  }
  const order = new Map(floor.map((zone, index) => [zone.id, index]));
  const areas = zones
    .filter((zone) => zone.serviceMode === "table_tab")
    .sort((a, b) => (order.get(a.id) ?? floor.length) - (order.get(b.id) ?? floor.length));
  for (const zone of areas) {
    const group = floor.some((row) => row.id === zone.id && row.closed)
      ? `${zone.name} · ${t("floor.closed")}`
      : zone.name;
    for (const table of tables
      .filter((row) => row.zoneId === zone.id)
      .sort((a, b) => inNumberOrder(shownName(a), shownName(b)))) {
      options.push({
        value: table.id,
        group,
        label: shownName(table),
        trailing: tableTargetHint(table),
        disabled: needsMovingToday(table),
      });
    }
    if (!paid && !tablesOnly)
      options.push({
        value: `zone:${zone.id}`,
        group,
        label: withoutTable(zone),
      });
  }
  return options;
}

export function transferSubtitle({ tab, request }: DepartmentTransferDetail) {
  const order = transferOrderName(
    request.summary ?? { orderNumber: tab.orderNumber, tabLabel: tab.label },
  )!;
  return html`<h3 data-current-tab>
    ${fill(t(tab.status === "settled" ? "paid.counter_paid_order" : "department_transfer.unpaid_order"), { order })}
  </h3>`;
}

export function transferDishes(detail: DepartmentTransferDetail, counts?: OrderStateCounts) {
  const progress =
    counts &&
    [
      counts.held && countText(counts.held, "order_counts.held", "order_counts.held_one"),
      counts.ready && countText(counts.ready, "order_counts.ready", "order_counts.ready_one"),
    ]
      .filter(Boolean)
      .join(" · ");
  return html` <wt-disclosure
      .heading=${countText(counts?.ordered ?? detail.lines.length, "order_counts.items", "order_counts.items_one")}
    >
      <ul data-current-lines>
        ${detail.lines.map((line) => html`<li><div class="description">${dishQuantityText(staffPresentationName(line), line.quantity, line)}${line.note === null ? nothing : html`<p>${line.note}</p>`}</div></li>`)}
      </ul>
      <h3>${t("department_transfer.work")}</h3>
      <ul data-current-work>
        ${detail.outstandingWork.map(
          (work) =>
            html`<li>
              <div class="description">
                ${(() => {
                  const line = detail.lines.find((line) => line.id === work.lineId);
                  return line === undefined
                    ? t("department_transfer.unrecorded_item")
                    : staffPresentationName(line);
                })()}
                · ${work.stationName ?? t("department_transfer.unrecorded_station")} ·
                ${work.firedAt === null ? t(work.requestedAt !== null ? "pass.waiting_for_pass" : "pass.column.held") : t(`station.state.${work.state}`)}${work.note === null ? nothing : html`<p>${work.note}</p>`}
              </div>
            </li>`,
        )}
      </ul>
      ${detail.outstandingWork.length === 0 ? emptyReadMessage(t("department_transfer.no_work")) : nothing}
    </wt-disclosure>
    ${progress ? html`<small>${progress}</small>` : nothing}`;
}
