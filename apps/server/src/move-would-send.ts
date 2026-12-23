import type { Transaction } from "@waitron/db";
import { VENUE_SERVICE } from "./modules.js";

export async function moveWouldSend(
  tx: Transaction,
  billId: string,
  toZoneId: string,
  previousMode?: string,
): Promise<boolean> {
  const sourceMode =
    previousMode ?? (await VENUE_SERVICE.findOrderContext(tx, billId))?.serviceMode ?? "prepay";
  const target = await VENUE_SERVICE.resolveZoneContext(tx, toZoneId);
  return (
    sourceMode !== "table_tab" &&
    target.serviceMode === "table_tab" &&
    target.tablePayFirst !== true
  );
}
