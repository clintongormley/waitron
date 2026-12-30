import type { DepartmentTransferDetail } from "../api/department-transfers-api.js";
import { transferOrderName } from "../screens/counter-transfer-menu.js";
import { inNumberOrder } from "@waitron/ui";
import type { ComboboxOption } from "@waitron/ui/src/components/wt-combobox.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { ServiceZoneSummary } from "../api/menu-api.js";
import { fill, t } from "../i18n/t.js";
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
