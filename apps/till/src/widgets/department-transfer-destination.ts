import { READ_LIMIT_MS } from "../api/till-request.js";
import type { TillApi } from "../api/client.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { withinLimit } from "../state/write-answer.js";
import { html, nothing } from "lit";
import { staffPresentationName } from "@waitron/shared";
import { awaitingClearing } from "../state/table-precedence.js";
import { dishQuantityText } from "./dish-format.js";
import type { OrderStateCounts } from "../api/orders-api.js";
import type { DepartmentTransferDetail } from "../api/department-transfers-api.js";
import { transferOrderName } from "../screens/counter-transfer-menu.js";
import { inNumberOrder } from "@waitron/ui";
import type { ComboboxOption } from "@waitron/ui/src/components/wt-combobox.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { ServiceZoneSummary } from "../api/menu-api.js";
import { countText, fill, t } from "../i18n/t.js";
import { withJoinedBookings } from "../state/floor-look.js";
import { needsMovingToday, shownName } from "../state/floor-today.js";
import { tableTargetHint } from "./table-targets.js";

export async function bounded<T>(send: (signal: AbortSignal) => Promise<T>, stop?: AbortSignal) {
  const result = await withinLimit(send, stop ? READ_LIMIT_MS : TABLE_REQUEST_LIMIT_MS, stop);
  if (result === undefined) throw new DOMException("Transfer timed out", "AbortError");
  return result;
}

export function transferChoices(api: TillApi, sending: boolean, stop: AbortSignal) {
  return sending
    ? bounded((signal) => api.listDepartmentTransferDestinations({ signal }), stop)
    : bounded((signal) => api.getTablesState({ signal }), stop);
}

export function readTransfer(api: TillApi, id: string, stop: AbortSignal) {
  return bounded((signal) => api.getDepartmentTransfer(id, { signal }), stop);
}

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

export function transferOutcome(error: unknown, id: string) {
  const answer = error as Record<string, unknown> | null;
  if (answer?.code === "department_transfer.not_pending" && answer.requestId === id) return answer;
}

export function endedMessage(
  detail: DepartmentTransferDetail,
  error: unknown,
  department?: string,
  table?: TableState,
) {
  const answer = transferOutcome(error, detail.request.id);
  if (!answer) return;
  const { outcome, tableLabel } = answer;
  const { orderNumber, label: tabLabel } = detail.tab;
  const order = transferOrderName({ orderNumber, tabLabel })!;
  if (outcome === "withdrawn" && department)
    return fill(t("department_transfer.over_withdrawn"), { order, department });
  if (outcome === "declined") return fill(t("department_transfer.over_declined"), { order });
  if (outcome !== "accepted") return;
  if (typeof tableLabel !== "string")
    return fill(t("department_transfer.over_accepted"), { order });
  return table && shownName(table) === tableLabel
    ? fill(t("department_transfer.now_at"), { order, place: tableLabel })
    : fill(t("department_transfer.over_accepted_table"), { order, table: tableLabel });
}

export function transferDestinations(
  zones: readonly ServiceZoneSummary[],
  floor: readonly Pick<FloorZone, "id" | "closed">[],
  tables: readonly TableState[],
  paid: boolean,
  tablesOnly: boolean,
) {
  const options: ComboboxOption[] = [];
  const closed = (id: string) => floor.some((row) => row.id === id && row.closed);
  if (!tablesOnly) {
    for (const zone of zones) {
      if (zone.serviceMode !== "table_tab")
        options.push({
          value: `zone:${zone.id}`,
          label: zone.name,
          ...(closed(zone.id) ? { trailing: t("floor.closed") } : {}),
        });
    }
  }
  const listed = withJoinedBookings(tables);
  const order = new Map(floor.map((zone, index) => [zone.id, index]));
  const areas = zones
    .filter((zone) => zone.serviceMode === "table_tab")
    .sort((a, b) => (order.get(a.id) ?? floor.length) - (order.get(b.id) ?? floor.length));
  for (const zone of areas) {
    const group = closed(zone.id) ? `${zone.name} · ${t("floor.closed")}` : zone.name;
    for (const table of listed
      .filter((row) => row.zoneId === zone.id)
      .sort((a, b) => inNumberOrder(shownName(a), shownName(b)))) {
      options.push({
        value: table.id,
        group,
        label: shownName(table),
        trailing:
          table.party && awaitingClearing(table)
            ? [
                table.party.name === null
                  ? t("floor.status_seated")
                  : fill(t("table.held_by"), { party: table.party.name }),
                t("floor.needs_clearing"),
              ].join(" · ")
            : tableTargetHint(table),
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
  const station = (work: DepartmentTransferDetail["outstandingWork"][number]) =>
    html`<div data-station>
      ${work.stationName ?? t("department_transfer.unrecorded_station")} ·
      ${work.firedAt === null ? t(work.requestedAt !== null ? "pass.waiting_for_pass" : "pass.column.held") : t(`station.state.${work.state}`)}
    </div>`;
  return html`<wt-disclosure
    .heading=${countText(counts?.ordered ?? detail.lines.length, "order_counts.items", "order_counts.items_one")}
    .summary=${progress || ""}
  >
    <ul data-current-lines>
      ${detail.lines.map((line) => {
        const work = detail.outstandingWork.filter((row) => row.lineId === line.id);
        const notes = new Set([line.note, ...work.map((row) => row.note)]);
        return html`<li>
          <div class="description">
            ${dishQuantityText(staffPresentationName(line), line.quantity, line)}
            ${[...notes].map((note) => (note ? html`<p>${note}</p>` : nothing))}
          </div>
          <div>${work.map(station)}</div>
        </li>`;
      })}
      ${detail.outstandingWork
        .filter((work) => !detail.lines.some((line) => line.id === work.lineId))
        .map(
          (work) =>
            html`<li>
              <div class="description">
                ${t("department_transfer.unrecorded_item")}${work.note ? html`<p>${work.note}</p>` : nothing}
              </div>
              ${station(work)}
            </li>`,
        )}
    </ul>
  </wt-disclosure>`;
}
