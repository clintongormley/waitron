import type { TableState } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { fill } from "../i18n/t.js";
import { tableSentence } from "../state/floor-today.js";
import type { Refused } from "./till-floor-layout-edits.js";

export function floorRefusalText(
  tables: readonly TableState[],
  refused: Refused,
  withBookingTime = false,
): string {
  const code = refused.code ?? "server.internal";
  return namedRefusal(tables, code, refused, withBookingTime) ?? codeMessage(code);
}

/** The refusal's sentence naming its tables, or undefined when it names none or the floor read no
 * longer has one of them. */
function namedRefusal(
  tables: readonly TableState[],
  code: string,
  refused: Refused,
  withBookingTime: boolean,
): string | undefined {
  const tableOf = (id: unknown) => tables.find((each) => each.id === id);
  switch (code) {
    case "table.needs_moving": {
      const table = tableOf(refused.tableId);
      return table === undefined ? undefined : tableSentence(table, "floor.needs_moving_first");
    }
    case "table.booked": {
      const table = tableOf(refused.tableId);
      if (table === undefined) return undefined;
      return withBookingTime && typeof refused.time === "string"
        ? fill(tableSentence(table, "floor.booked_at"), {
            time: refused.time,
          })
        : tableSentence(table, "floor.booked_first");
    }
    case "table.open_delivery_order": {
      const table = tableOf(refused.tableId);
      return table === undefined ? undefined : tableSentence(table, "floor.open_delivery_first");
    }

    default:
      return undefined;
  }
}
