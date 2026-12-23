import type { Transaction } from "@waitron/db";
import type { ClosedZoneConfirmation } from "@waitron/module";
import { AppError, hasCode } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import "./errors.js";

/**
 * Whether new service may start in the zone now. A closed zone with no confirmation is refused
 * `service_zone.closed` at once; when a confirmation that does not cover it was sent, the refusal
 * is answered instead, so the caller can add its late-dish question to it before throwing.
 */
export async function closedZoneRefusal(
  tx: Transaction,
  zoneId: string,
  at: Date,
  zoneConfirmation: ClosedZoneConfirmation | undefined,
): Promise<AppError<"service_zone.closed"> | undefined> {
  try {
    await VENUE_SERVICE.assertZoneTakesNewOrders(tx, zoneId, at, zoneConfirmation);
    return undefined;
  } catch (error) {
    if (
      zoneConfirmation === undefined ||
      !(error instanceof AppError) ||
      !hasCode(error, "service_zone.closed")
    )
      throw error;
    return error;
  }
}

export async function confirmedClosedMenus(
  tx: Transaction,
  zoneId: string,
  at: Date,
  confirmation?: ClosedZoneConfirmation,
): Promise<readonly string[]> {
  const choice = confirmation?.closedOrder;
  if (
    choice?.zoneId !== zoneId ||
    (await VENUE_SERVICE.closedZoneIdsAt(tx, at, [zoneId])).has(zoneId)
  )
    return [];
  const run = await VENUE_SERVICE.closedOrderMenus(tx, zoneId, at);
  return run?.occurrenceKey === choice.occurrenceKey ? run.menuIds : [];
}
