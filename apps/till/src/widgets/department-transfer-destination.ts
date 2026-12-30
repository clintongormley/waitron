import { inNumberOrder } from "@waitron/ui";
import type { TableState } from "../api/floor-api.js";
import { needsMovingToday, shownName } from "../state/floor-today.js";
import { tableTargetHint } from "./table-targets.js";

export function transferTables(tables: readonly TableState[], zoneId: string) {
  return tables
    .filter((table) => table.zoneId === zoneId)
    .sort((a, b) => inNumberOrder(shownName(a), shownName(b)))
    .map((table) => ({
      value: table.id,
      label: shownName(table),
      trailing: tableTargetHint(table),
      disabled: needsMovingToday(table),
    }));
}
